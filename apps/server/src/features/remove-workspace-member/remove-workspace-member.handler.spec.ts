import { ForbiddenError, NotFoundError } from '../../shared/errors/shared.errors'
import { RemoveWorkspaceMemberFeature } from './remove-workspace-member.feature'
import { RemoveWorkspaceMemberHandler } from './remove-workspace-member.handler'

const build = (
    o: { admin?: boolean; member?: boolean; memberRole?: string } = {},
) => {
    const prisma: any = {
        workspace: {
            findUnique: jest.fn().mockResolvedValue({ ownerId: 'owner' }),
        },
        workspaceMember: {
            findUnique: jest.fn().mockResolvedValue(
                o.member === false
                    ? null
                    : { id: 'm1', role: { name: o.memberRole ?? 'user' } },
            ),
            delete: jest.fn().mockResolvedValue({}),
        },
        dropInBooking: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
        classBooking: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        eventRegistration: {
            // Places held in two events: both go to their waitlists.
            findMany: jest.fn().mockResolvedValue([{ eventId: 'e1' }, { eventId: 'e2' }]),
            updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        },
        rankGradingCandidate: {
            deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        subscriptionFreezeRequest: {
            deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        subscriptionPurchaseRequest: {
            deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        groupMember: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
        groupCoach: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
        directionManager: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
        personalTrainingCoach: {
            deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        attendanceSession: {
            deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        personalTrainingRequest: {
            updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
    }
    prisma.$transaction = jest.fn(async (fn: (t: unknown) => unknown) =>
        fn(prisma),
    )
    const audit = { record: jest.fn() }
    const realtime = {
        invalidate: jest.fn(),
        joinWorkspaceRoom: jest.fn(),
        leaveWorkspaceRoom: jest.fn(),
    }
    const rbac = {
        resolveCoachScope: jest.fn(async (p: { userId: string }) => ({
            userId: p.userId,
            workspaceId: 'w1',
            workspaceOwnerId: 'owner',
            scope: o.admin === false ? 'coach_own_only' : 'admin',
        })),
        canWriteAllGroups: jest.fn().mockReturnValue(o.admin !== false),
    }
    const eventRegistrations = { promoteFreed: jest.fn().mockResolvedValue(undefined) }
    const autopay = { cancelForUser: jest.fn().mockResolvedValue(0) }
    const handler = new RemoveWorkspaceMemberHandler(
        prisma as never,
        audit as never,
        realtime as never,
        rbac as never,
        eventRegistrations as never,
        autopay as never,
    )
    return { handler, prisma, realtime, eventRegistrations, autopay }
}

const run = (
    handler: RemoveWorkspaceMemberHandler,
    caller: { invoker?: string; roleName?: string; isSuperAdmin?: boolean } = {},
) =>
    handler.execute(
        new RemoveWorkspaceMemberFeature(
            'w1',
            'u1',
            caller.invoker ?? 'admin1',
            caller.roleName ?? 'admin',
            caller.isSuperAdmin ?? false,
        ),
    )

describe('RemoveWorkspaceMemberHandler', () => {
    it('removes the member and their guest bookings in this club', async () => {
        const { handler, prisma } = build()
        await expect(run(handler)).resolves.toEqual({ status: 'removed' })
        expect(prisma.workspaceMember.delete).toHaveBeenCalledWith({
            where: { id: 'm1' },
        })
        expect(prisma.dropInBooking.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1' },
        })
        // Their class places are given up, kept as history, never burned.
        expect(prisma.classBooking.updateMany).toHaveBeenCalledWith({
            where: {
                workspaceId: 'w1',
                userId: 'u1',
                status: { in: ['BOOKED', 'WAITLISTED'] },
            },
            data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
        })
    })

    it('takes their open sockets out of the club room', async () => {
        const { handler, realtime } = build()
        await run(handler)
        expect(realtime.leaveWorkspaceRoom).toHaveBeenCalledWith(['u1'], 'w1')
        // Their pending freeze and purchase requests leave the queues and «Заявки».
        expect(realtime.invalidate).toHaveBeenCalledWith('w1', [
            'members',
            'freeze-requests',
            'purchase-requests',
            'requests',
        ])
    })

    it('hands the event places they held to the waitlists once the removal commits', async () => {
        const { handler, prisma, eventRegistrations } = build()
        await run(handler)
        expect(prisma.eventRegistration.findMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1', status: 'BOOKED' },
            select: { eventId: true },
        })
        expect(eventRegistrations.promoteFreed).toHaveBeenCalledWith('w1', ['e1', 'e2'])
        expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
            eventRegistrations.promoteFreed.mock.invocationCallOrder[0],
        )
    })

    it('drops only the open grading slots of this club, keeping results', async () => {
        const { handler, prisma } = build()
        await run(handler)
        expect(prisma.rankGradingCandidate.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1', result: 'PENDING' },
        })
    })

    it('drops the freeze and purchase requests of this club', async () => {
        const { handler, prisma } = build()
        await run(handler)
        expect(prisma.subscriptionFreezeRequest.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1' },
        })
        expect(prisma.subscriptionPurchaseRequest.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1' },
        })
    })

    it('also drops the member from this club\'s groups, assistant-coach rows and direction manager seats', async () => {
        const { handler, prisma } = build()
        await run(handler)
        expect(prisma.groupMember.deleteMany).toHaveBeenCalledWith({
            where: { userId: 'u1', group: { workspaceId: 'w1' } },
        })
        expect(prisma.groupCoach.deleteMany).toHaveBeenCalledWith({
            where: {
                userId: 'u1',
                role: 'assistant',
                group: { workspaceId: 'w1' },
            },
        })
        expect(prisma.directionManager.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1' },
        })
    })

    it('purges their personal training in this club only', async () => {
        const { handler, prisma } = build()
        await run(handler)
        expect(prisma.personalTrainingCoach.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w1', userId: 'u1' },
        })
        expect(prisma.attendanceSession.deleteMany).toHaveBeenCalledWith({
            where: expect.objectContaining({
                workspaceId: 'w1',
                isPersonal: true,
                records: { none: {} },
            }),
        })
        const updates = prisma.personalTrainingRequest.updateMany.mock.calls.map(
            (c: any[]) => c[0],
        )
        expect(updates).toHaveLength(3)
        for (const u of updates) expect(u.where.workspaceId).toBe('w1')
        expect(updates[0].data).toEqual({
            status: 'CANCELLED',
            closedByRole: 'member',
        })
        expect(updates[1].data).toEqual({
            status: 'CANCELLED',
            closedByRole: 'coach',
        })
        expect(updates[2].data).toEqual({
            memberComment: null,
            coachComment: null,
            closeComment: null,
        })
    })

    // docs/design/2026-11-15-member-autopay.md §3.5: membership ends, autopay
    // stops (token wiped, notice) — after the removal committed.
    it('stops their autopay in this club once the removal commits', async () => {
        const { handler, prisma, autopay } = build()
        await run(handler)
        expect(autopay.cancelForUser).toHaveBeenCalledWith('w1', 'u1', 'участник больше не в клубе')
        expect(autopay.cancelForUser.mock.invocationCallOrder[0]).toBeGreaterThan(
            prisma.$transaction.mock.invocationCallOrder[0],
        )
    })

    it('refuses a non-admin and deletes nothing', async () => {
        const { handler, prisma, autopay } = build({ admin: false })
        await expect(run(handler)).rejects.toBeInstanceOf(ForbiddenError)
        expect(prisma.dropInBooking.deleteMany).not.toHaveBeenCalled()
        expect(prisma.groupMember.deleteMany).not.toHaveBeenCalled()
        expect(prisma.personalTrainingCoach.deleteMany).not.toHaveBeenCalled()
        expect(autopay.cancelForUser).not.toHaveBeenCalled()
    })

    it('404s when the user is not a member', async () => {
        const { handler, prisma, autopay } = build({ member: false })
        await expect(run(handler)).rejects.toBeInstanceOf(NotFoundError)
        expect(prisma.dropInBooking.deleteMany).not.toHaveBeenCalled()
        expect(prisma.groupMember.deleteMany).not.toHaveBeenCalled()
        expect(autopay.cancelForUser).not.toHaveBeenCalled()
    })

    describe('who removes whom', () => {
        // A sport lead runs the roster of students and parents; staff are the
        // club admins' call.
        it.each(['admin', 'head_coach', 'coach'])(
            'refuses a head_coach removing a %s',
            async (memberRole) => {
                const { handler, prisma } = build({ memberRole })
                await expect(
                    run(handler, { invoker: 'hc1', roleName: 'head_coach' }),
                ).rejects.toBeInstanceOf(ForbiddenError)
                expect(prisma.workspaceMember.delete).not.toHaveBeenCalled()
            },
        )

        it('lets a head_coach remove a student', async () => {
            const { handler, prisma } = build({ memberRole: 'user' })
            await run(handler, { invoker: 'hc1', roleName: 'head_coach' })
            expect(prisma.workspaceMember.delete).toHaveBeenCalled()
        })

        it('lets an admin remove another admin', async () => {
            const { handler, prisma } = build({ memberRole: 'admin' })
            await run(handler)
            expect(prisma.workspaceMember.delete).toHaveBeenCalled()
        })

        it('lets the owner remove a head_coach', async () => {
            const { handler, prisma } = build({ memberRole: 'head_coach' })
            await run(handler, { invoker: 'owner', roleName: 'head_coach' })
            expect(prisma.workspaceMember.delete).toHaveBeenCalled()
        })
    })
})
