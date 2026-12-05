import {
    BadRequestError,
    ForbiddenError,
    NotFoundError,
    TesterReadOnlyError,
} from '../../shared/errors/shared.errors'
import { CreateDropInFeature } from './create-drop-in.feature'
import { CreateDropInHandler } from './create-drop-in.handler'

// Saturday 2026-10-24 09:00Z. The slot runs Saturdays 19:00 in Tomsk (UTC+7),
// i.e. 12:00Z, so today's class is still ahead and next week's is on 10-31.
const NOW = new Date('2026-10-24T09:00:00Z')

const slot = {
    id: 'slot1',
    groupId: 'g1',
    dayOfWeek: 6,
    startTime: '19:00',
    durationMin: 90,
    effectiveFrom: null,
    effectiveUntil: null,
    group: {
        id: 'g1',
        name: 'Взрослые',
        directionId: 'bjj' as string | null,
        gym: { id: 'gym1', name: 'Зал', address: 'ул. 1', timezone: 'Asia/Tomsk' },
        coach: { firstname: 'Коуч', lastname: null, email: 'c@x' },
        coaches: [{ userId: 'coach1' }, { userId: 'coach2' }],
    },
}

// A current abonement as loadDropInEligibility reads it.
const pack = (
    over: Record<string, unknown> & { directions?: string[] } = {},
) => {
    const { directions = [], ...rest } = over
    return {
        id: 'sub1',
        status: 'ACTIVE',
        startDate: null,
        endDate: new Date('2027-01-01T00:00:00Z'),
        classesRemaining: 1,
        directions: directions.map((directionId) => ({ directionId })),
        ...rest,
    }
}
const memberWith = (...subscriptions: unknown[]) => ({
    status: 'ACTIVE',
    subscriptions,
})
const liveMember = memberWith(pack())

// An existing booking of the member, as loadUpcomingBookings reads it.
const held = (sessionDate: string) => ({
    id: `held-${sessionDate}`,
    workspaceId: 'w1',
    userId: 'u1',
    groupId: 'g1',
    slotId: 'slot1',
    sessionDate: new Date(`${sessionDate}T00:00:00Z`),
    occurrenceKey: `slot:slot1:${sessionDate}`,
    createdAt: new Date('2026-10-20T00:00:00Z'),
    slot,
    group: slot.group,
})
const SATURDAYS = ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28', '2026-12-05']

const makePrisma = () => ({
    workspace: {
        findUnique: jest.fn().mockResolvedValue({
            timezone: 'Europe/Moscow',
            guestVisitsEnabled: true,
            scheduleEnabled: true,
            subscriptionEnabled: true,
        }),
    },
    workspaceMember: { findUnique: jest.fn().mockResolvedValue(liveMember) },
    groupScheduleSlot: { findFirst: jest.fn().mockResolvedValue(slot) },
    groupMember: { findFirst: jest.fn().mockResolvedValue(null) },
    scheduleException: { findMany: jest.fn().mockResolvedValue([]) },
    subscriptionFreeze: { findMany: jest.fn().mockResolvedValue([]) },
    user: {
        findUnique: jest.fn().mockResolvedValue({ isTester: false }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
            firstname: 'Ann',
            lastname: null,
            email: 'a@x',
        }),
    },
    dropInBooking: {
        create: jest.fn().mockImplementation(({ data }) =>
            Promise.resolve({
                id: 'b1',
                ...data,
                createdAt: new Date('2026-10-24T09:00:00Z'),
            }),
        ),
        findUniqueOrThrow: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
    },
})

const build = (prisma = makePrisma()) => {
    const notifyUser = jest.fn().mockResolvedValue(true)
    const realtime = { invalidate: jest.fn(), invalidateUsers: jest.fn() }
    const handler = new CreateDropInHandler(
        prisma as never,
        { notifyUser } as never,
        realtime as never,
    )
    return { handler, prisma, notifyUser, realtime }
}

const run = (
    handler: CreateDropInHandler,
    payload = { slotId: 'slot1', sessionDate: '2026-10-31' },
    guardianId: string | null = null,
) => handler.execute(new CreateDropInFeature(payload, 'w1', 'u1', guardianId))

describe('CreateDropInHandler', () => {
    beforeEach(() => {
        jest.useFakeTimers({
            now: NOW,
            doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask'],
        })
    })
    afterEach(() => jest.useRealTimers())

    it('refuses a platform tester before anything is read or written', async () => {
        const { handler, prisma } = build()
        prisma.user.findUnique.mockResolvedValue({ isTester: true })
        await expect(run(handler)).rejects.toBeInstanceOf(TesterReadOnlyError)
        expect(prisma.workspace.findUnique).not.toHaveBeenCalled()
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('refuses a tester guardian booking for a child', async () => {
        const { handler, prisma } = build()
        prisma.user.findUnique.mockImplementation(async ({ where }) => ({
            isTester: where.id === 'g1',
        }))
        await expect(run(handler, undefined, 'g1')).rejects.toBeInstanceOf(TesterReadOnlyError)
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('refuses when guest visits are off in the club', async () => {
        const { handler, prisma } = build()
        prisma.workspace.findUnique.mockResolvedValue({
            timezone: 'Europe/Moscow',
            guestVisitsEnabled: false,
            scheduleEnabled: true,
            subscriptionEnabled: true,
        })
        await expect(run(handler)).rejects.toBeInstanceOf(ForbiddenError)
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('refuses the owner (no member row)', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(null)
        await expect(run(handler)).rejects.toBeInstanceOf(ForbiddenError)
    })

    it('refuses a suspended member', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue({
            ...liveMember,
            status: 'SUSPENDED',
        })
        await expect(run(handler)).rejects.toBeInstanceOf(ForbiddenError)
    })

    it('refuses an expired pack', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ endDate: new Date('2026-10-01T00:00:00Z') })),
        )
        await expect(run(handler)).rejects.toBeInstanceOf(BadRequestError)
    })

    it('refuses a pack with no classes left', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ classesRemaining: 0 })),
        )
        await expect(run(handler)).rejects.toBeInstanceOf(BadRequestError)
    })

    it('404s on an unknown slot', async () => {
        const { handler, prisma } = build()
        prisma.groupScheduleSlot.findFirst.mockResolvedValue(null)
        await expect(run(handler)).rejects.toBeInstanceOf(NotFoundError)
    })

    it('refuses the member\'s own group', async () => {
        const { handler, prisma } = build()
        prisma.groupMember.findFirst.mockResolvedValue({ userId: 'u1' })
        await expect(run(handler)).rejects.toThrow('Это ваша группа')
    })

    it('refuses a coach of the group', async () => {
        const { handler, prisma } = build()
        prisma.groupScheduleSlot.findFirst.mockResolvedValue({
            ...slot,
            group: { ...slot.group, coaches: [{ userId: 'u1' }] },
        })
        await expect(run(handler)).rejects.toThrow('Вы тренер этой группы')
    })

    it('refuses a date the slot does not run', async () => {
        const { handler } = build()
        await expect(
            run(handler, { slotId: 'slot1', sessionDate: '2026-11-01' }),
        ).rejects.toThrow('расписанию нет')
    })

    it('refuses a cancelled class', async () => {
        const { handler, prisma } = build()
        prisma.scheduleException.findMany.mockResolvedValue([
            {
                slotId: null,
                fromDate: new Date('2026-10-31T00:00:00Z'),
                untilDate: new Date('2026-10-31T00:00:00Z'),
                reason: null,
            },
        ])
        await expect(run(handler)).rejects.toThrow('отменена')
    })

    it('refuses a class that already started', async () => {
        const { handler } = build()
        jest.setSystemTime(new Date('2026-10-24T13:00:00Z'))
        await expect(
            run(handler, { slotId: 'slot1', sessionDate: '2026-10-24' }),
        ).rejects.toThrow('уже началась')
    })

    it('refuses a class more than 30 days ahead', async () => {
        const { handler } = build()
        await expect(
            run(handler, { slotId: 'slot1', sessionDate: '2026-12-26' }),
        ).rejects.toThrow('за 30 дней')
    })

    it('refuses while the abonement is frozen on that day', async () => {
        const { handler, prisma } = build()
        prisma.subscriptionFreeze.findMany.mockResolvedValue([
            { subscriptionId: 'sub1', untilDate: new Date('2026-11-05T00:00:00Z') },
        ])
        await expect(run(handler)).rejects.toThrow(
            'Абонемент заморожен по 5 ноября — записаться нельзя',
        )
        expect(prisma.subscriptionFreeze.findMany.mock.calls[0][0].where)
            .toMatchObject({ subscriptionId: { in: ['sub1'] } })
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('looks the freezes up on the class\'s club-calendar day', async () => {
        const { handler, prisma } = build()
        // 03:00 Tomsk on 10-31 is 23:00 on 10-30 in the club's Moscow calendar.
        prisma.groupScheduleSlot.findFirst.mockResolvedValue({
            ...slot,
            startTime: '03:00',
        })
        await run(handler)
        expect(prisma.subscriptionFreeze.findMany.mock.calls[0][0]).toEqual({
            where: {
                subscriptionId: { in: ['sub1'] },
                fromDate: { lte: new Date('2026-10-30T00:00:00Z') },
                untilDate: { gte: new Date('2026-10-30T00:00:00Z') },
            },
            select: { subscriptionId: true, untilDate: true },
        })
    })

    it('refuses when the abonement ends before the class', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ endDate: new Date('2026-10-31T11:00:00Z') })),
        )
        await expect(run(handler)).rejects.toThrow(
            'Абонемент закончится раньше этой тренировки',
        )
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('books when the abonement ends after the class', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ endDate: new Date('2026-10-31T13:00:00Z') })),
        )
        await run(handler)
        expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
    })

    it('refuses when open bookings already use up the classes left', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ classesRemaining: 2 })),
        )
        prisma.dropInBooking.findMany.mockResolvedValue([
            held('2026-11-07'),
            held('2026-11-14'),
        ])
        await expect(run(handler)).rejects.toThrow(
            'Все занятия абонемента уже распределены по записям',
        )
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('books while open bookings stay below the classes left', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ classesRemaining: 2 })),
        )
        prisma.dropInBooking.findMany.mockResolvedValue([held('2026-11-07')])
        await run(handler)
        expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
    })

    it('does not count a cancelled class as an open booking', async () => {
        const { handler, prisma } = build()
        prisma.dropInBooking.findMany.mockResolvedValue([held('2026-11-07')])
        prisma.scheduleException.findMany.mockResolvedValue([
            {
                groupId: 'g1',
                slotId: null,
                fromDate: new Date('2026-11-07T00:00:00Z'),
                untilDate: new Date('2026-11-07T00:00:00Z'),
                reason: null,
            },
        ])
        await run(handler)
        expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
    })

    it('re-sending an existing booking stays a no-op even with no classes unallocated', async () => {
        const { handler, prisma, notifyUser } = build()
        prisma.dropInBooking.findMany.mockResolvedValue([held('2026-10-31')])
        prisma.dropInBooking.create.mockRejectedValue({ code: 'P2002' })
        prisma.dropInBooking.findUniqueOrThrow.mockResolvedValue({
            ...held('2026-10-31'),
            id: 'b0',
        })
        await expect(run(handler)).resolves.toMatchObject({ id: 'b0' })
        expect(notifyUser).not.toHaveBeenCalled()
    })

    it('caps open bookings at 5', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ classesRemaining: null })),
        )
        prisma.dropInBooking.findMany.mockResolvedValue(SATURDAYS.map(held))
        await expect(run(handler)).rejects.toThrow(
            'Можно записаться не больше чем на 5 тренировок вперёд',
        )
        expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
    })

    it('books the fifth open booking', async () => {
        const { handler, prisma } = build()
        prisma.workspaceMember.findUnique.mockResolvedValue(
            memberWith(pack({ classesRemaining: null })),
        )
        prisma.dropInBooking.findMany.mockResolvedValue(
            SATURDAYS.slice(0, 4).map(held),
        )
        await run(handler)
        expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
    })

    it('books, charges nothing and notifies every coach of the group', async () => {
        const { handler, prisma, notifyUser, realtime } = build()
        const out = await run(handler)

        const data = prisma.dropInBooking.create.mock.calls[0][0].data
        expect(data).toEqual({
            workspaceId: 'w1',
            userId: 'u1',
            groupId: 'g1',
            slotId: 'slot1',
            sessionDate: new Date('2026-10-31T00:00:00Z'),
            occurrenceKey: 'slot:slot1:2026-10-31',
        })
        expect(out).toMatchObject({
            id: 'b1',
            groupName: 'Взрослые',
            occurrenceId: 'slot1:2026-10-31',
            sessionDate: '2026-10-31',
            startAt: '2026-10-31T12:00:00.000Z',
            cancelled: false,
        })
        expect(realtime.invalidateUsers).toHaveBeenCalledWith(['u1'], ['dropins'])
        expect(notifyUser).toHaveBeenCalledTimes(2)
        expect(notifyUser.mock.calls.map((c) => c[0].userId)).toEqual([
            'coach1',
            'coach2',
        ])
        expect(notifyUser.mock.calls[0][0]).toMatchObject({
            kind: 'dropin.booked',
            refId: 'b1:coach1',
            message: 'Ann придёт на «Взрослые» 31.10 в 19:00',
            workspaceId: 'w1',
        })
    })

    it('allows the single-visit pack (one class left)', async () => {
        const { handler, prisma } = build()
        await run(handler)
        expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
    })

    it('P2002 returns the existing booking without notifying again', async () => {
        const { handler, prisma, notifyUser } = build()
        prisma.dropInBooking.create.mockRejectedValue({ code: 'P2002' })
        prisma.dropInBooking.findUniqueOrThrow.mockResolvedValue({
            id: 'b0',
            workspaceId: 'w1',
            userId: 'u1',
            groupId: 'g1',
            slotId: 'slot1',
            sessionDate: new Date('2026-10-31T00:00:00Z'),
            occurrenceKey: 'slot:slot1:2026-10-31',
            createdAt: new Date('2026-10-24T08:00:00Z'),
        })
        const out = await run(handler)
        expect(out.id).toBe('b0')
        expect(prisma.dropInBooking.findUniqueOrThrow.mock.calls[0][0].where)
            .toEqual({
                workspaceId_occurrenceKey_userId: {
                    workspaceId: 'w1',
                    occurrenceKey: 'slot:slot1:2026-10-31',
                    userId: 'u1',
                },
            })
        expect(notifyUser).not.toHaveBeenCalled()
    })

    it('still resolves when a notification throws', async () => {
        const { handler, notifyUser } = build()
        notifyUser.mockRejectedValue(new Error('push down'))
        await expect(run(handler)).resolves.toMatchObject({ id: 'b1' })
    })

    it('one coach\'s failed notification does not skip the next coach', async () => {
        const { handler, notifyUser } = build()
        notifyUser.mockRejectedValueOnce(new Error('push down'))
        await run(handler)
        expect(notifyUser).toHaveBeenCalledTimes(2)
        expect(notifyUser.mock.calls[1][0].userId).toBe('coach2')
    })

    it('loads every current abonement of the member', async () => {
        const { handler, prisma } = build()
        await run(handler)
        const args = prisma.workspaceMember.findUnique.mock.calls[0][0]
        expect(args.select.subscriptions.where).toMatchObject({ status: 'ACTIVE' })
    })

    describe('several abonements and directions', () => {
        it('refuses when no abonement covers the group’s direction', async () => {
            const { handler, prisma } = build()
            prisma.workspaceMember.findUnique.mockResolvedValue(
                memberWith(pack({ directions: ['mma'] })),
            )
            await expect(run(handler)).rejects.toThrow(
                'Ни один ваш абонемент не действует на тренировки этой группы',
            )
            expect(prisma.dropInBooking.create).not.toHaveBeenCalled()
        })

        it('books a БЖЖ class with a БЖЖ+ММА pack', async () => {
            const { handler, prisma } = build()
            prisma.workspaceMember.findUnique.mockResolvedValue(
                memberWith(pack({ directions: ['bjj', 'mma'] })),
            )
            await run(handler)
            expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
        })

        it('a class without a direction needs a club-wide abonement', async () => {
            const { handler, prisma } = build()
            prisma.groupScheduleSlot.findFirst.mockResolvedValue({
                ...slot,
                group: { ...slot.group, directionId: null },
            })
            prisma.workspaceMember.findUnique.mockResolvedValue(
                memberWith(pack({ directions: ['bjj'] })),
            )
            await expect(run(handler)).rejects.toThrow(
                'Ни один ваш абонемент не действует',
            )
        })

        it('books with another abonement while one is frozen that day', async () => {
            const { handler, prisma } = build()
            prisma.workspaceMember.findUnique.mockResolvedValue(
                memberWith(
                    pack({ id: 'bjj', directions: ['bjj'] }),
                    pack({ id: 'club', classesRemaining: null }),
                ),
            )
            prisma.subscriptionFreeze.findMany.mockResolvedValue([
                { subscriptionId: 'bjj', untilDate: new Date('2026-11-05T00:00:00Z') },
            ])
            await run(handler)
            expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
        })

        it('counts open bookings only against the packs that could pay for this class', async () => {
            const { handler, prisma } = build()
            // 1 БЖЖ class left + 1 ММА class left; the open booking is a БЖЖ
            // class, so a second БЖЖ class has nothing left to pay with.
            prisma.workspaceMember.findUnique.mockResolvedValue(
                memberWith(
                    pack({ id: 'bjj', directions: ['bjj'] }),
                    pack({ id: 'mma', directions: ['mma'] }),
                ),
            )
            prisma.dropInBooking.findMany.mockResolvedValue([held('2026-11-07')])
            await expect(run(handler)).rejects.toThrow(
                'Все занятия абонемента уже распределены по записям',
            )
        })

        it('an ММА booking does not use up the БЖЖ pack', async () => {
            const { handler, prisma } = build()
            prisma.workspaceMember.findUnique.mockResolvedValue(
                memberWith(
                    pack({ id: 'bjj', directions: ['bjj'] }),
                    pack({ id: 'mma', directions: ['mma'] }),
                ),
            )
            const mmaGroup = { ...slot.group, directionId: 'mma' }
            prisma.dropInBooking.findMany.mockResolvedValue([
                { ...held('2026-11-07'), group: mmaGroup },
            ])
            await run(handler)
            expect(prisma.dropInBooking.create).toHaveBeenCalledTimes(1)
        })
    })
})
