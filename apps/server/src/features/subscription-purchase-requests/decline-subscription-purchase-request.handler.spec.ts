import { ForbiddenError } from '../../shared/errors/shared.errors'
import { DeclineSubscriptionPurchaseRequestFeature } from './decline-subscription-purchase-request.feature'
import { DeclineSubscriptionPurchaseRequestHandler } from './decline-subscription-purchase-request.handler'

const requestRow = (over: Record<string, unknown> = {}) => ({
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
    user: { firstname: 'Лев', lastname: 'Толстой', email: 'l@x' },
    plan: {
        name: 'Безлимит 30 дней',
        price: 5500,
        currency: 'RUB',
        isActive: true,
        directions: [],
    },
    workspace: { timezone: 'UTC', type: 'GRAPPLING' },
    ...over,
})

const build = (
    o: { row?: unknown; admin?: boolean; canWriteMember?: boolean; moved?: number } = {},
) => {
    const admin = o.admin ?? true
    const rbac = {
        resolveCoachScope: jest
            .fn()
            .mockResolvedValue({ scope: admin ? 'admin' : 'coach_own_only' }),
        canWriteAllGroups: jest.fn().mockReturnValue(admin),
        assertCanWriteMember: jest.fn().mockImplementation(async () => {
            if (o.canWriteMember === false) {
                throw new ForbiddenError({ message: 'Участник не состоит в ваших группах' })
            }
        }),
    }
    const prisma = {
        subscriptionPurchaseRequest: {
            findFirst: jest
                .fn()
                .mockResolvedValue(o.row === undefined ? requestRow() : o.row),
            updateMany: jest.fn().mockResolvedValue({ count: o.moved ?? 1 }),
            findUniqueOrThrow: jest.fn().mockImplementation(async () => ({
                ...requestRow(),
                status: 'DECLINED',
                decidedAt: new Date(),
                decisionComment:
                    prisma.subscriptionPurchaseRequest.updateMany.mock.calls[0][0].data
                        .decisionComment,
                decidedBy: { firstname: 'Илья', lastname: 'Кислов' },
            })),
        },
        workspace: {
            findUnique: jest.fn().mockResolvedValue({ type: 'GRAPPLING' }),
        },
    }
    const audit = { record: jest.fn().mockResolvedValue(undefined) }
    const notifications = { notifyUser: jest.fn().mockResolvedValue(true) }
    const realtime = { invalidate: jest.fn() }
    const handler = new DeclineSubscriptionPurchaseRequestHandler(
        prisma as never,
        rbac as never,
        audit as never,
        notifications as never,
        realtime as never,
    )
    return { handler, prisma, rbac, audit, notifications, realtime }
}

const feature = (
    payload: Record<string, unknown> = {},
    roleName: string | null = 'admin',
    invoker = 'inv',
) => new DeclineSubscriptionPurchaseRequestFeature(payload, 'w1', 'r1', invoker, roleName, false)

describe('DeclineSubscriptionPurchaseRequestHandler', () => {
    it('refuses a coach for a member outside their groups', async () => {
        const { handler, prisma } = build({ admin: false, canWriteMember: false })
        await expect(handler.execute(feature({}, 'coach'))).rejects.toMatchObject({
            message: 'Участник не состоит в ваших группах',
        })
        expect(prisma.subscriptionPurchaseRequest.updateMany).not.toHaveBeenCalled()
    })

    it("refuses a coach deciding their own request", async () => {
        const { handler } = build({ admin: false })
        await expect(handler.execute(feature({}, 'coach', 'm1'))).rejects.toMatchObject({
            message: 'Нельзя рассматривать собственную заявку на покупку',
        })
    })

    it('404s a missing request', async () => {
        const { handler } = build({ row: null })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявка на покупку не найдена',
        })
    })

    it('a decided request is a conflict', async () => {
        const { handler, prisma } = build({ row: requestRow({ status: 'APPROVED' }) })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявка уже одобрена',
        })
        expect(prisma.subscriptionPurchaseRequest.updateMany).not.toHaveBeenCalled()
    })

    it('declines with the comment, frees the slot, tells the member who said it', async () => {
        const { handler, prisma, audit, notifications, realtime } = build()
        const out = await handler.execute(feature({ comment: 'Сначала долг за ноябрь' }))

        expect(prisma.subscriptionPurchaseRequest.updateMany.mock.calls[0][0]).toMatchObject({
            where: { id: 'r1', status: 'PENDING' },
            data: {
                status: 'DECLINED',
                pendingUserId: null,
                decidedById: 'inv',
                decisionComment: 'Сначала долг за ноябрь',
            },
        })
        expect(out).toMatchObject({
            status: 'DECLINED',
            decisionComment: 'Сначала долг за ноябрь',
            decidedByName: 'Илья Кислов',
        })
        expect(audit.record.mock.calls[0][0]).toMatchObject({
            action: 'member.declinePurchaseRequest',
            targetId: 'm1',
            metadata: { planName: 'Безлимит 30 дней', comment: 'Сначала долг за ноябрь' },
        })
        expect(realtime.invalidate).toHaveBeenCalledWith('w1', [
            'subscription',
            'purchase-requests',
            'requests',
        ])
        expect(notifications.notifyUser.mock.calls[0][0]).toMatchObject({
            userId: 'm1',
            kind: 'purchase.declined',
            refId: 'r1:declined:m1',
            topic: 'Заявка на покупку отклонена',
            message: 'Илья Кислов: «Сначала долг за ноябрь»',
        })
    })

    it('without a comment points the member to the coach', async () => {
        const { handler, prisma, notifications } = build()
        await handler.execute(feature())
        expect(
            prisma.subscriptionPurchaseRequest.updateMany.mock.calls[0][0].data.decisionComment,
        ).toBeNull()
        expect(notifications.notifyUser.mock.calls[0][0].message).toBe(
            'Если есть вопросы — свяжитесь с тренером группы',
        )
    })

    it('losing the race is a conflict', async () => {
        const { handler, notifications } = build({ moved: 0 })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявку только что рассмотрели — обновите экран',
        })
        expect(notifications.notifyUser).not.toHaveBeenCalled()
    })
})
