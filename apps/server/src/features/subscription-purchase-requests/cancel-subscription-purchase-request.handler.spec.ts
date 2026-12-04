import { CancelSubscriptionPurchaseRequestFeature } from './cancel-subscription-purchase-request.feature'
import { CancelSubscriptionPurchaseRequestHandler } from './cancel-subscription-purchase-request.handler'

const row = (over: Record<string, unknown> = {}) => ({
    id: 'r1',
    workspaceId: 'w1',
    userId: 'm1',
    status: 'PENDING',
    planId: 'p1',
    comment: null,
    decisionComment: null,
    decidedAt: null,
    subscriptionId: null,
    createdAt: new Date('2026-12-01T09:00:00Z'),
    plan: { name: 'Безлимит 30 дней', price: 5500, currency: 'RUB' },
    decidedBy: null,
    ...over,
})

const build = (o: { first?: unknown; moved?: number; fresh?: unknown } = {}) => {
    const prisma = {
        subscriptionPurchaseRequest: {
            findFirst: jest.fn().mockResolvedValue(o.first === undefined ? row() : o.first),
            updateMany: jest.fn().mockResolvedValue({ count: o.moved ?? 1 }),
            findFirstOrThrow: jest
                .fn()
                .mockResolvedValue(o.fresh ?? row({ status: 'CANCELLED' })),
        },
    }
    const realtime = { invalidate: jest.fn() }
    const handler = new CancelSubscriptionPurchaseRequestHandler(
        prisma as never,
        realtime as never,
    )
    return { handler, prisma, realtime }
}

const feature = () => new CancelSubscriptionPurchaseRequestFeature('w1', 'r1', 'm1')

describe('CancelSubscriptionPurchaseRequestHandler', () => {
    it("another member's (or a missing) request reads as not found", async () => {
        const { handler, prisma } = build({ first: null })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявка на покупку не найдена',
        })
        expect(prisma.subscriptionPurchaseRequest.findFirst.mock.calls[0][0].where).toEqual({
            id: 'r1',
            workspaceId: 'w1',
            userId: 'm1',
        })
    })

    it('withdraws a pending request and frees the slot', async () => {
        const { handler, prisma, realtime } = build()
        const out = await handler.execute(feature())
        expect(prisma.subscriptionPurchaseRequest.updateMany.mock.calls[0][0]).toEqual({
            where: { id: 'r1', status: 'PENDING' },
            data: { status: 'CANCELLED', pendingUserId: null },
        })
        expect(out.status).toBe('CANCELLED')
        expect(realtime.invalidate).toHaveBeenCalledWith('w1', [
            'subscription',
            'purchase-requests',
            'requests',
        ])
    })

    it('is idempotent on an already cancelled request', async () => {
        const { handler, prisma, realtime } = build({ first: row({ status: 'CANCELLED' }) })
        await expect(handler.execute(feature())).resolves.toMatchObject({ status: 'CANCELLED' })
        expect(prisma.subscriptionPurchaseRequest.updateMany).not.toHaveBeenCalled()
        expect(realtime.invalidate).not.toHaveBeenCalled()
    })

    it('a decided request can no longer be withdrawn', async () => {
        const { handler } = build({ first: row({ status: 'APPROVED' }) })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявку уже рассмотрели — отменить её нельзя',
        })
    })

    it('losing the race to a decision is a conflict', async () => {
        const { handler, realtime } = build({ moved: 0, fresh: row({ status: 'DECLINED' }) })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявку уже рассмотрели — отменить её нельзя',
        })
        expect(realtime.invalidate).not.toHaveBeenCalled()
    })

    it('losing the race to its own double tap returns the cancelled request', async () => {
        const { handler } = build({ moved: 0 })
        await expect(handler.execute(feature())).resolves.toMatchObject({ status: 'CANCELLED' })
    })
})
