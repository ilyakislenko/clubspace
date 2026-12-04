import { ForbiddenError } from '../../shared/errors/shared.errors'
import { ListPendingPurchaseRequestsFeature } from './list-pending-purchase-requests.feature'
import { ListPendingPurchaseRequestsHandler } from './list-pending-purchase-requests.handler'

const row = {
    id: 'r1',
    userId: 'm1',
    status: 'PENDING',
    planId: 'p1',
    comment: 'в среду',
    decisionComment: null,
    decidedAt: null,
    subscriptionId: null,
    createdAt: new Date('2026-12-01T09:00:00Z'),
    plan: { name: 'Безлимит', price: 5500, currency: 'RUB' },
    decidedBy: null,
    user: { firstname: 'Лев', lastname: 'Толстой', email: 'l@x' },
}

const build = (admin: boolean) => {
    const rbac = {
        resolveCoachScope: jest.fn().mockResolvedValue({ userId: 'c1' }),
        canWriteAllGroups: jest.fn().mockReturnValue(admin),
    }
    const prisma = {
        subscriptionPurchaseRequest: {
            findMany: jest.fn().mockResolvedValue([row]),
            count: jest.fn().mockResolvedValue(3),
        },
    }
    const handler = new ListPendingPurchaseRequestsHandler(prisma as never, rbac as never)
    return { handler, prisma, rbac }
}

const feature = (roleName = 'coach') =>
    new ListPendingPurchaseRequestsFeature('w1', 'c1', roleName, false)

describe('ListPendingPurchaseRequestsHandler', () => {
    it('propagates the scope refusal for a plain member', async () => {
        const { handler, rbac, prisma } = build(false)
        rbac.resolveCoachScope.mockRejectedValue(new ForbiddenError({ message: 'Недостаточно прав' }))
        await expect(handler.execute(feature('user'))).rejects.toBeInstanceOf(ForbiddenError)
        expect(prisma.subscriptionPurchaseRequest.findMany).not.toHaveBeenCalled()
    })

    it("a coach gets their groups' members, never their own request", async () => {
        const { handler, prisma } = build(false)
        const out = await handler.execute(feature())
        const where = prisma.subscriptionPurchaseRequest.findMany.mock.calls[0][0].where
        expect(where.status).toBe('PENDING')
        expect(where.userId).toEqual({ not: 'c1' })
        expect(where.user.groupMemberships).toBeDefined()
        expect(where.user.workspaceMemberships).toEqual({
            some: { workspaceId: 'w1', status: 'ACTIVE' },
        })
        expect(out).toEqual({
            data: [
                expect.objectContaining({
                    id: 'r1',
                    memberName: 'Лев Толстой',
                    planName: 'Безлимит',
                    price: 5500,
                    comment: 'в среду',
                }),
            ],
            total: 3,
        })
    })

    it('club-wide staff get every active member’s request', async () => {
        const { handler, prisma } = build(true)
        await handler.execute(feature('admin'))
        const where = prisma.subscriptionPurchaseRequest.findMany.mock.calls[0][0].where
        expect(where.userId).toBeUndefined()
        expect(where.user.groupMemberships).toBeUndefined()
    })
})
