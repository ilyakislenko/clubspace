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
import { clubTakesOnlinePayments, loadBuyer } from '../online-payments/load-buyer'
import { GetMyPurchaseRequestOptionsFeature } from './get-my-purchase-request-options.feature'
import { GetMyPurchaseRequestOptionsHandler } from './get-my-purchase-request-options.handler'

const DAY = 24 * 3600 * 1000
const bjj = { id: 'd-bjj', name: 'БЖЖ', color: null, icon: null }

const plans = [
    {
        id: 'p-all',
        name: 'Безлимит',
        description: null,
        price: 5500,
        currency: 'RUB',
        durationDays: 30,
        classCount: null,
        directions: [],
    },
    {
        id: 'p-bjj',
        name: 'БЖЖ 8',
        description: 'Восемь занятий',
        price: 4000,
        currency: 'RUB',
        durationDays: 30,
        classCount: 8,
        directions: [{ directionId: 'd-bjj', direction: bjj }],
    },
    {
        id: 'p-yoga',
        name: 'Йога',
        description: null,
        price: 3000,
        currency: 'RUB',
        durationDays: 30,
        classCount: null,
        directions: [{ directionId: 'd-yoga', direction: { ...bjj, id: 'd-yoga' } }],
    },
]

const build = (
    o: {
        subscriptionEnabled?: boolean
        member?: unknown
        online?: boolean
        latest?: unknown
        directions?: string[]
    } = {},
) => {
    jest.mocked(loadBuyer).mockResolvedValue({
        workspace: {
            name: 'Клуб',
            ownerId: 'owner',
            timezone: 'UTC',
            type: 'GRAPPLING',
            subscriptionEnabled: o.subscriptionEnabled ?? true,
        },
        member: o.member === undefined ? { id: 'wm1', subscriptions: [] } : o.member,
    } as never)
    jest.mocked(clubTakesOnlinePayments).mockResolvedValue(o.online ?? false)
    jest.mocked(loadMemberDirectionIds).mockResolvedValue(new Set(o.directions ?? []))
    const prisma = {
        plan: { findMany: jest.fn().mockResolvedValue(plans) },
        subscriptionPurchaseRequest: {
            findFirst: jest.fn().mockResolvedValue(o.latest ?? null),
        },
    }
    const handler = new GetMyPurchaseRequestOptionsHandler(prisma as never)
    return { handler, prisma }
}

const feature = () => new GetMyPurchaseRequestOptionsFeature('w1', 'm1')

const request = (over: Record<string, unknown> = {}) => ({
    id: 'r1',
    userId: 'm1',
    status: 'PENDING',
    planId: 'p-all',
    comment: null,
    decisionComment: null,
    decidedAt: null,
    subscriptionId: null,
    createdAt: new Date('2026-12-01T09:00:00Z'),
    plan: { name: 'Безлимит', price: 5500, currency: 'RUB' },
    decidedBy: null,
    ...over,
})

describe('GetMyPurchaseRequestOptionsHandler', () => {
    it('answers empty for the owner / no member row', async () => {
        const { handler, prisma } = build({ member: null })
        expect(await handler.execute(feature())).toEqual({
            available: false,
            plans: [],
            request: null,
        })
        expect(prisma.plan.findMany).not.toHaveBeenCalled()
    })

    it('offers nothing in a club that sells online, but keeps an old pending request visible', async () => {
        const { handler, prisma } = build({ online: true, latest: request() })
        const out = await handler.execute(feature())
        expect(out.available).toBe(false)
        expect(out.plans).toEqual([])
        expect(out.request).toMatchObject({ id: 'r1', status: 'PENDING' })
        expect(prisma.plan.findMany).not.toHaveBeenCalled()
    })

    it('offers nothing while the abonement section is off', async () => {
        const { handler } = build({ subscriptionEnabled: false })
        expect((await handler.execute(feature())).available).toBe(false)
    })

    it("offers the member's directions plus club-wide tariffs, with a refusal per tariff", async () => {
        const { handler } = build({
            directions: ['d-bjj'],
            member: {
                id: 'wm1',
                subscriptions: [
                    {
                        status: 'ACTIVE',
                        startDate: new Date(Date.now() - DAY),
                        endDate: new Date(Date.now() + 20 * DAY),
                        classesTotal: 8,
                        classesRemaining: 4,
                        directions: [{ directionId: 'd-bjj' }],
                    },
                ],
            },
        })
        const out = await handler.execute(feature())
        expect(out.available).toBe(true)
        expect(out.plans.map((p) => p.id)).toEqual(['p-all', 'p-bjj'])
        expect(out.plans[0]).toEqual({
            id: 'p-all',
            name: 'Безлимит',
            description: null,
            price: 5500,
            currency: 'RUB',
            durationDays: 30,
            classCount: null,
            directions: [],
            blockedReason: null,
        })
        expect(out.plans[1].directions).toEqual([bjj])
        expect(out.plans[1].blockedReason).toBe(
            'В вашем абонементе ещё остались занятия — новый можно купить, когда они закончатся',
        )
    })

    it('shows a decline of the last week, hides an approved request', async () => {
        const declined = build({
            latest: request({
                status: 'DECLINED',
                decidedAt: new Date(Date.now() - DAY),
                decisionComment: 'Сначала долг',
                decidedBy: { firstname: 'Илья', lastname: 'Кислов' },
            }),
        })
        expect((await declined.handler.execute(feature())).request).toMatchObject({
            status: 'DECLINED',
            decisionComment: 'Сначала долг',
            decidedByName: 'Илья Кислов',
        })
        const approved = build({
            latest: request({ status: 'APPROVED', decidedAt: new Date() }),
        })
        expect((await approved.handler.execute(feature())).request).toBeNull()
    })
})
