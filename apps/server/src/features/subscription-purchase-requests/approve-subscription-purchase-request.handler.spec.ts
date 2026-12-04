import { BadRequestError, ForbiddenError } from '../../shared/errors/shared.errors'
import { ApproveSubscriptionPurchaseRequestFeature } from './approve-subscription-purchase-request.feature'
import { ApproveSubscriptionPurchaseRequestHandler } from './approve-subscription-purchase-request.handler'

const DAY = 24 * 3600 * 1000

const requestRow = (over: Record<string, unknown> = {}) => ({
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
    user: { firstname: 'Лев', lastname: 'Толстой', email: 'l@x' },
    plan: {
        name: 'Безлимит 30 дней',
        price: 5500,
        currency: 'RUB',
        isActive: true,
        directions: [] as { directionId: string }[],
    },
    workspace: { timezone: 'UTC', type: 'GRAPPLING' },
    ...over,
})

const soldSubscription = (over: Record<string, unknown> = {}) => ({
    id: 's-new',
    planId: 'p1',
    status: 'ACTIVE',
    startDate: new Date('2026-12-04T00:00:00Z'),
    endDate: new Date('2027-01-03T00:00:00Z'),
    durationDays: 30,
    startsOnFirstVisit: false,
    amountPaid: 5500,
    currency: 'RUB',
    listPrice: 5500,
    discountId: null,
    discountName: null,
    discountAmount: 0,
    pricedById: 'inv',
    pricedBy: null,
    isPaid: true,
    paidAt: new Date('2026-12-04T10:00:00Z'),
    paymentMethod: 'CASH',
    markedPaidById: 'inv',
    classesTotal: null,
    classesRemaining: null,
    source: 'MANUAL',
    createdAt: new Date('2026-12-04T10:00:00Z'),
    plan: { id: 'p1', name: 'Безлимит 30 дней' },
    directions: [],
    refunds: [],
    payment: null,
    ...over,
})

const build = (
    o: {
        row?: unknown
        admin?: boolean
        canWriteMember?: boolean
        claim?: number
        member?: unknown
        grantError?: Error
    } = {},
) => {
    const admin = o.admin ?? true
    const rbac = {
        resolveCoachScope: jest
            .fn()
            .mockResolvedValue({ scope: admin ? 'admin' : 'coach_own_only' }),
        canWriteAllGroups: jest.fn().mockReturnValue(admin),
        assertCanWriteMember: jest.fn().mockImplementation(async () => {
            if (o.canWriteMember === false) {
                throw new ForbiddenError({
                    message: 'Участник не состоит в ваших группах',
                })
            }
        }),
    }
    const tx = {
        subscriptionPurchaseRequest: {
            updateMany: jest.fn().mockResolvedValue({ count: o.claim ?? 1 }),
            update: jest.fn().mockImplementation(async ({ data }) => ({
                ...requestRow(),
                status: 'APPROVED',
                decidedAt: new Date(),
                decidedBy: { firstname: 'Илья', lastname: 'Кислов' },
                plan: { name: 'Безлимит 30 дней', price: 5500, currency: 'RUB' },
                subscriptionId: data.subscriptionId,
            })),
        },
        workspaceMember: {
            findFirst: jest
                .fn()
                .mockResolvedValue(
                    o.member === undefined ? { id: 'wm1', subscriptions: [] } : o.member,
                ),
        },
    }
    const prisma = {
        subscriptionPurchaseRequest: {
            findFirst: jest
                .fn()
                .mockResolvedValue(o.row === undefined ? requestRow() : o.row),
        },
        $transaction: jest.fn().mockImplementation((fn) => fn(tx)),
    }
    const subscriptions = {
        grantFromPlanInTx: o.grantError
            ? jest.fn().mockRejectedValue(o.grantError)
            : jest.fn().mockResolvedValue({
                  subscription: soldSubscription(),
                  accessUntil: new Date('2027-01-03T00:00:00Z'),
              }),
    }
    const audit = { record: jest.fn().mockResolvedValue(undefined) }
    const notifications = { notifyUser: jest.fn().mockResolvedValue(true) }
    const realtime = { invalidate: jest.fn() }
    const handler = new ApproveSubscriptionPurchaseRequestHandler(
        prisma as never,
        rbac as never,
        subscriptions as never,
        audit as never,
        notifications as never,
        realtime as never,
    )
    return { handler, prisma, tx, rbac, subscriptions, audit, notifications, realtime }
}

const feature = (roleName: string | null = 'admin', invoker = 'inv') =>
    new ApproveSubscriptionPurchaseRequestFeature('w1', 'r1', invoker, roleName, false)

describe('ApproveSubscriptionPurchaseRequestHandler', () => {
    describe('authorization', () => {
        it('propagates the scope refusal for a plain member', async () => {
            const { handler, rbac, subscriptions } = build()
            rbac.resolveCoachScope.mockRejectedValue(
                new ForbiddenError({ message: 'Недостаточно прав' }),
            )
            await expect(handler.execute(feature('user'))).rejects.toBeInstanceOf(
                ForbiddenError,
            )
            expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
        })

        it('refuses a coach for a member outside their groups', async () => {
            const { handler, subscriptions } = build({
                admin: false,
                canWriteMember: false,
            })
            await expect(handler.execute(feature('coach'))).rejects.toMatchObject({
                message: 'Участник не состоит в ваших группах',
            })
            expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
        })

        it("refuses a coach deciding their own request", async () => {
            const { handler, subscriptions } = build({ admin: false })
            await expect(handler.execute(feature('coach', 'm1'))).rejects.toMatchObject({
                message: 'Нельзя рассматривать собственную заявку на покупку',
            })
            expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
        })

        it('lets the owner (admin scope, no member row) decide', async () => {
            const { handler, rbac } = build()
            await handler.execute(feature(null, 'owner'))
            expect(rbac.assertCanWriteMember).toHaveBeenCalled()
        })
    })

    it('404s a request of another club or a missing one', async () => {
        const { handler, prisma } = build({ row: null })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявка на покупку не найдена',
        })
        expect(prisma.subscriptionPurchaseRequest.findFirst.mock.calls[0][0].where).toEqual({
            id: 'r1',
            workspaceId: 'w1',
        })
    })

    it.each([
        ['APPROVED', 'Заявка уже одобрена'],
        ['DECLINED', 'Заявка уже отклонена'],
        ['CANCELLED', 'Ученик отменил эту заявку'],
    ])('a %s request is a conflict', async (status, message) => {
        const { handler, subscriptions } = build({ row: requestRow({ status }) })
        await expect(handler.execute(feature())).rejects.toMatchObject({ message })
        expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
    })

    it('a coach may not sell an archived tariff; an admin may', async () => {
        const archived = requestRow({
            plan: { ...requestRow().plan, isActive: false },
        })
        const coach = build({ admin: false, row: archived })
        await expect(coach.handler.execute(feature('coach'))).rejects.toMatchObject({
            message: 'Этот тариф в архиве — отклоните заявку',
        })
        const admin = build({ row: archived })
        await expect(admin.handler.execute(feature())).resolves.toBeDefined()
    })

    it('sells the tariff as a paid cash abonement at its price and links it', async () => {
        const { handler, tx, subscriptions, audit, notifications, realtime } = build()
        const out = await handler.execute(feature())

        // The claim frees the one-pending slot.
        expect(tx.subscriptionPurchaseRequest.updateMany.mock.calls[0][0]).toMatchObject({
            where: { id: 'r1', status: 'PENDING' },
            data: { status: 'APPROVED', pendingUserId: null, decidedById: 'inv' },
        })
        const grant = subscriptions.grantFromPlanInTx.mock.calls[0][1]
        expect(grant).toMatchObject({
            workspaceId: 'w1',
            workspaceMemberId: 'wm1',
            planId: 'p1',
            startDate: undefined,
            amountPaid: 5500,
            listPrice: 5500,
            pricedById: 'inv',
            paid: true,
            paymentMethod: 'CASH',
            markedPaidById: 'inv',
            source: 'MANUAL',
        })
        expect(tx.subscriptionPurchaseRequest.update.mock.calls[0][0]).toMatchObject({
            where: { id: 'r1' },
            data: { subscriptionId: 's-new' },
        })
        expect(out.request).toMatchObject({
            status: 'APPROVED',
            subscriptionId: 's-new',
            decidedByName: 'Илья Кислов',
        })
        expect(out.subscription).toMatchObject({
            id: 's-new',
            isPaid: true,
            paymentMethod: 'CASH',
            amountPaid: 5500,
        })
        expect(out.accessUntil).toBe('2027-01-03T00:00:00.000Z')

        expect(audit.record.mock.calls[0][0]).toMatchObject({
            action: 'member.approvePurchaseRequest',
            targetId: 'm1',
            metadata: {
                subscriptionId: 's-new',
                planName: 'Безлимит 30 дней',
                amount: 5500,
                method: 'CASH',
                comment: 'Приду в среду',
                startDate: '2026-12-04',
            },
        })
        expect(realtime.invalidate).toHaveBeenCalledWith('w1', [
            'members',
            'subscription',
            'payments',
            'purchase-requests',
            'requests',
        ])
        expect(notifications.notifyUser.mock.calls[0][0]).toMatchObject({
            userId: 'm1',
            kind: 'purchase.approved',
            refId: 'r1:approved:m1',
            topic: 'Абонемент активирован',
        })
        expect(notifications.notifyUser.mock.calls[0][0].message).toContain(
            'Абонемент «Безлимит 30 дней» оформлен, оплата 5 500 ₽ наличными принята.',
        )
    })

    it('renews back-to-back after a live time-only abonement of the same scope', async () => {
        const end = new Date(Date.now() + 10 * DAY)
        const { handler, subscriptions } = build({
            member: {
                id: 'wm1',
                subscriptions: [
                    {
                        status: 'ACTIVE',
                        startDate: new Date(Date.now() - 20 * DAY),
                        endDate: end,
                        classesTotal: null,
                        classesRemaining: null,
                        directions: [],
                    },
                ],
            },
        })
        await handler.execute(feature())
        const start: Date = subscriptions.grantFromPlanInTx.mock.calls[0][1].startDate
        expect(start.toISOString().slice(0, 10)).toBe(end.toISOString().slice(0, 10))
    })

    it('a pack with classes left refuses inside the transaction (claim rolls back)', async () => {
        const { handler, subscriptions, audit } = build({
            member: {
                id: 'wm1',
                subscriptions: [
                    {
                        status: 'ACTIVE',
                        startDate: new Date(Date.now() - 2 * DAY),
                        endDate: new Date(Date.now() + 20 * DAY),
                        classesTotal: 8,
                        classesRemaining: 5,
                        directions: [],
                    },
                ],
            },
        })
        await expect(handler.execute(feature())).rejects.toBeInstanceOf(BadRequestError)
        expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
        expect(audit.record).not.toHaveBeenCalled()
    })

    it('a member who left in the meantime is not found', async () => {
        const { handler, subscriptions } = build({ member: null })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Участник не найден',
        })
        expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
    })

    it('a sale refused by the service propagates; nothing is announced', async () => {
        const { handler, notifications, realtime } = build({
            grantError: new BadRequestError({ message: 'У участника уже есть действующий абонемент' }),
        })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'У участника уже есть действующий абонемент',
        })
        expect(notifications.notifyUser).not.toHaveBeenCalled()
        expect(realtime.invalidate).not.toHaveBeenCalled()
    })

    it('losing the claim race is a conflict and sells nothing', async () => {
        const { handler, subscriptions } = build({ claim: 0 })
        await expect(handler.execute(feature())).rejects.toMatchObject({
            message: 'Заявку только что рассмотрели — обновите экран',
        })
        expect(subscriptions.grantFromPlanInTx).not.toHaveBeenCalled()
    })
})
