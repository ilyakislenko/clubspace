jest.mock('../online-payments/load-buyer', () => ({
    ...jest.requireActual('../online-payments/load-buyer'),
    loadBuyer: jest.fn(),
    clubTakesOnlinePayments: jest.fn(),
}))
jest.mock('../../domains/directions/direction-scope', () => ({
    ...jest.requireActual('../../domains/directions/direction-scope'),
    loadMemberDirectionIds: jest.fn(),
}))

import { loadMemberDirectionIds } from '../../domains/directions/direction-scope'
import { TesterReadOnlyError } from '../../shared/errors/shared.errors'
import { clubTakesOnlinePayments, loadBuyer } from '../online-payments/load-buyer'
import { RequestSubscriptionPurchaseFeature } from './request-subscription-purchase.feature'
import { RequestSubscriptionPurchaseHandler } from './request-subscription-purchase.handler'

const DAY = 24 * 3600 * 1000

const plan = (over: Record<string, unknown> = {}) => ({
    id: 'p1',
    name: 'Безлимит 30 дней',
    description: null,
    price: 5500,
    currency: 'RUB',
    durationDays: 30,
    classCount: null,
    directions: [] as { directionId: string; direction: unknown }[],
    ...over,
})

const buyer = (over: { subscriptionEnabled?: boolean; member?: unknown } = {}) => ({
    workspace: {
        name: 'Клуб',
        ownerId: 'owner',
        timezone: 'UTC',
        type: 'GRAPPLING',
        subscriptionEnabled: over.subscriptionEnabled ?? true,
    },
    member: over.member === undefined ? { id: 'wm1', subscriptions: [] } : over.member,
})

const createdRow = (over: Record<string, unknown> = {}) => ({
    id: 'r1',
    workspaceId: 'w1',
    userId: 'm1',
    status: 'PENDING',
    planId: 'p1',
    comment: 'Приду в среду',
    decisionComment: null,
    decidedAt: null,
    subscriptionId: null,
    createdAt: new Date('2026-12-01T09:00:00Z'),
    plan: { name: 'Безлимит 30 дней', price: 5500, currency: 'RUB' },
    decidedBy: null,
    user: { firstname: 'Лев', lastname: 'Толстой', email: 'l@x' },
    ...over,
})

const build = (
    o: {
        buyer?: ReturnType<typeof buyer>
        online?: boolean
        plans?: ReturnType<typeof plan>[]
        directions?: string[]
        createError?: unknown
        coaches?: string[]
        activeCoaches?: string[]
        leads?: string[]
        tester?: boolean
    } = {},
) => {
    jest.mocked(loadBuyer).mockResolvedValue((o.buyer ?? buyer()) as never)
    jest.mocked(clubTakesOnlinePayments).mockResolvedValue(o.online ?? false)
    jest.mocked(loadMemberDirectionIds).mockResolvedValue(new Set(o.directions ?? []))
    const prisma = {
        user: {
            findUnique: jest.fn().mockResolvedValue({ isTester: o.tester ?? false }),
        },
        plan: { findMany: jest.fn().mockResolvedValue(o.plans ?? [plan()]) },
        subscriptionPurchaseRequest: {
            create: o.createError
                ? jest.fn().mockRejectedValue(o.createError)
                : jest.fn().mockResolvedValue(createdRow()),
        },
        groupCoach: {
            findMany: jest
                .fn()
                .mockResolvedValue((o.coaches ?? []).map((userId) => ({ userId }))),
        },
        workspaceMember: {
            findMany: jest
                .fn()
                .mockResolvedValueOnce(
                    (o.coaches?.length ? (o.activeCoaches ?? []) : (o.leads ?? [])).map(
                        (userId) => ({ userId }),
                    ),
                )
                .mockResolvedValue((o.leads ?? []).map((userId) => ({ userId }))),
        },
    }
    const notifications = { notifyUser: jest.fn().mockResolvedValue(true) }
    const realtime = { invalidate: jest.fn() }
    const handler = new RequestSubscriptionPurchaseHandler(
        prisma as never,
        notifications as never,
        realtime as never,
    )
    return { handler, prisma, notifications, realtime }
}

const feature = (
    payload: Record<string, unknown> = {},
    invoker = 'm1',
    guardianId: string | null = null,
) =>
    new RequestSubscriptionPurchaseFeature(
        { planId: 'p1', comment: 'Приду в среду', ...payload } as never,
        'w1',
        invoker,
        guardianId,
    )

describe('RequestSubscriptionPurchaseHandler', () => {
    it('refuses a platform tester before anything is read or written', async () => {
        const { handler, prisma, notifications } = build({ tester: true })
        await expect(handler.execute(feature())).rejects.toBeInstanceOf(TesterReadOnlyError)
        expect(prisma.user.findUnique).toHaveBeenCalledWith({
            where: { id: 'm1' },
            select: { isTester: true },
        })
        expect(loadBuyer).not.toHaveBeenCalled()
        expect(prisma.subscriptionPurchaseRequest.create).not.toHaveBeenCalled()
        expect(notifications.notifyUser).not.toHaveBeenCalled()
    })

    it('refuses a tester guardian buying for a child', async () => {
        const { handler, prisma } = build()
        prisma.user.findUnique.mockImplementation(async ({ where }) => ({
            isTester: where.id === 'g1',
        }))
        await expect(handler.execute(feature({}, 'kid', 'g1'))).rejects.toBeInstanceOf(
            TesterReadOnlyError,
        )
        expect(loadBuyer).not.toHaveBeenCalled()
        expect(prisma.subscriptionPurchaseRequest.create).not.toHaveBeenCalled()
    })

    it('refuses when the abonement section is off', async () => {
        const { handler, prisma } = build({
            buyer: buyer({ subscriptionEnabled: false }),
        })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Этот раздел отключён в вашем клубе',
        })
        expect(prisma.subscriptionPurchaseRequest.create).not.toHaveBeenCalled()
    })

    it('refuses the owner (no member row, endless access)', async () => {
        const { handler } = build({ buyer: buyer({ member: null }) })
        await expect(handler.execute(feature({}, 'owner'))).rejects.toMatchObject({
            message: 'У владельца клуба доступ бессрочный, абонемент не нужен',
        })
    })

    it('refuses someone without a member row', async () => {
        const { handler } = build({ buyer: buyer({ member: null }) })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Участник не найден',
        })
    })

    it('refuses in a club that sells online (one way to buy)', async () => {
        const { handler, prisma } = build({ online: true })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'В этом клубе абонемент можно оплатить онлайн в приложении',
        })
        expect(prisma.subscriptionPurchaseRequest.create).not.toHaveBeenCalled()
    })

    it('refuses a tariff the club does not sell in the app', async () => {
        const { handler, prisma } = build({ plans: [plan({ id: 'other' })] })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Этот тариф нельзя купить в приложении',
        })
        // The purchasable rule of the online checkout.
        expect(prisma.plan.findMany.mock.calls[0][0].where).toEqual({
            workspaceId: 'w1',
            isActive: true,
            purchasableOnline: true,
            isFreeTrial: false,
            price: { gt: 0 },
        })
    })

    it("refuses a tariff of another direction than the member's", async () => {
        const { handler } = build({
            directions: ['d-bjj'],
            plans: [plan({ directions: [{ directionId: 'd-yoga', direction: {} }] })],
        })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Этот тариф нельзя купить в приложении',
        })
    })

    it('refuses while a pack of the same scope still has classes', async () => {
        const now = Date.now()
        const { handler, prisma } = build({
            buyer: buyer({
                member: {
                    id: 'wm1',
                    subscriptions: [
                        {
                            status: 'ACTIVE',
                            startDate: new Date(now - 5 * DAY),
                            endDate: new Date(now + 20 * DAY),
                            classesTotal: 8,
                            classesRemaining: 3,
                            directions: [],
                        },
                    ],
                },
            }),
        })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message:
                'В вашем абонементе ещё остались занятия — новый можно купить, когда они закончатся',
        })
        expect(prisma.subscriptionPurchaseRequest.create).not.toHaveBeenCalled()
    })

    it('saves the request holding the one-pending slot, then tells the group coaches', async () => {
        const { handler, prisma, notifications, realtime } = build({
            coaches: ['c1', 'c1'],
            activeCoaches: ['c1'],
        })
        const out = await handler.execute(feature())

        expect(prisma.subscriptionPurchaseRequest.create.mock.calls[0][0].data).toEqual({
            workspaceId: 'w1',
            userId: 'm1',
            pendingUserId: 'm1',
            planId: 'p1',
            comment: 'Приду в среду',
        })
        expect(out).toMatchObject({
            id: 'r1',
            status: 'PENDING',
            planName: 'Безлимит 30 дней',
            price: 5500,
            comment: 'Приду в среду',
        })
        expect(realtime.invalidate).toHaveBeenCalledWith('w1', [
            'subscription',
            'purchase-requests',
            'requests',
        ])
        expect(notifications.notifyUser).toHaveBeenCalledTimes(1)
        expect(notifications.notifyUser.mock.calls[0][0]).toMatchObject({
            userId: 'c1',
            kind: 'purchase.requested',
            refId: 'r1:requested:c1',
            message: 'Лев Толстой хочет купить «Безлимит 30 дней» · 5 500 ₽ · Приду в среду',
            metadata: { workspaceId: 'w1', purchaseRequestId: 'r1', memberUserId: 'm1' },
            feature: 'subscription',
        })
    })

    it('stores an empty comment as null', async () => {
        const { handler, prisma } = build()
        await handler.execute(feature({ comment: '' }))
        expect(prisma.subscriptionPurchaseRequest.create.mock.calls[0][0].data.comment).toBeNull()
    })

    it('a second pending request is a conflict (the unique slot)', async () => {
        const { handler, notifications } = build({
            createError: Object.assign(new Error('unique'), { code: 'P2002' }),
        })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Вы уже отправили заявку на покупку — дождитесь ответа тренера или отмените её',
        })
        expect(notifications.notifyUser).not.toHaveBeenCalled()
    })

    it('rethrows any other insert failure', async () => {
        const boom = new Error('db down')
        const { handler } = build({ createError: boom })
        await expect(handler.execute(feature())).rejects.toBe(boom)
    })

    it('a failed push never fails the request', async () => {
        const { handler, notifications } = build({ leads: ['a1'] })
        notifications.notifyUser.mockRejectedValue(new Error('push down'))
        await expect(handler.execute(feature())).resolves.toMatchObject({ id: 'r1' })
    })
})
