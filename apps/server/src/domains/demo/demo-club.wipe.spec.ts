jest.mock('../../features/remove-workspace-member/purge-membership', () => ({
    purgeMembership: jest.fn().mockResolvedValue({ freedEventIds: [] }),
}))

import { purgeMembership } from '../../features/remove-workspace-member/purge-membership'
import { DEMO_CLUBS } from './demo-clubs'
import { deleteDemoOnlyUsers, wipeDemoWorkspace } from './demo-club.wipe'

const MODELS = [
    'refund',
    'attendanceRecord',
    'subscriptionFreezeRequest',
    'subscriptionPurchaseRequest',
    'subscriptionFreeze',
    'payment',
    'subscription',
    'eventRegistration',
    'discount',
    'rankGradingCandidate',
    'rankPromotion',
    'videoFavorite',
    'videoTag',
    'trainingJournalEntry',
    'auditEvent',
    'notification',
    'lead',
    'consentRecord',
    'guardianship',
]

const buildTx = () => {
    const order: string[] = []
    const tx: Record<string, Record<string, jest.Mock>> = {}
    for (const m of MODELS) {
        tx[m] = {
            deleteMany: jest.fn().mockImplementation(async () => {
                order.push(m)
                return { count: 0 }
            }),
        }
    }
    tx.workspace = {
        delete: jest.fn().mockImplementation(async () => order.push('workspace')),
        findMany: jest.fn().mockResolvedValue([{ ownerId: 'u-owner' }]),
    }
    tx.user = {
        findMany: jest
            .fn()
            .mockResolvedValueOnce([{ id: 'u-1' }, { id: 'u-owner' }])
            .mockResolvedValueOnce([{ id: 'acc-1' }]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    }
    tx.workspaceMember = { findMany: jest.fn().mockResolvedValue([]) }
    return { tx, order }
}

describe('wipeDemoWorkspace', () => {
    it('clears what the club cascade cannot reach, then the club, all scoped to it', async () => {
        const { tx, order } = buildTx()
        await wipeDemoWorkspace(tx as never, 'w-demo')
        expect(order[order.length - 1]).toBe('workspace')
        // Refunds hold their sale, holder and author (Restrict): before all of them.
        expect(order[0]).toBe('refund')
        expect(order.indexOf('subscription')).toBeLessThan(order.indexOf('workspace'))
        expect(order.indexOf('subscriptionPurchaseRequest')).toBeLessThan(
            order.indexOf('subscription'),
        )
        expect(order.indexOf('rankPromotion')).toBeLessThan(order.indexOf('workspace'))
        // A used discount is Restrict-referenced by its sales: after them.
        expect(order.indexOf('discount')).toBeGreaterThan(order.indexOf('subscription'))
        expect(order.indexOf('discount')).toBeGreaterThan(order.indexOf('payment'))
        expect(order.indexOf('discount')).toBeGreaterThan(order.indexOf('eventRegistration'))
        expect(tx.eventRegistration.deleteMany).toHaveBeenCalledWith({
            where: { workspaceId: 'w-demo', discountId: { not: null } },
        })
        expect(tx.workspace.delete).toHaveBeenCalledWith({ where: { id: 'w-demo' } })
        for (const m of MODELS.filter(
            (x) =>
                !['videoTag', 'consentRecord', 'guardianship', 'eventRegistration', 'notification'].includes(x),
        )) {
            expect(tx[m].deleteMany).toHaveBeenCalledWith({ where: { workspaceId: 'w-demo' } })
        }
        expect(tx.videoTag.deleteMany).toHaveBeenCalledWith({ where: { video: { workspaceId: 'w-demo' } } })
        // The fixed accounts' inbox copies of this club's messages, before the club.
        expect(tx.notification.deleteMany).toHaveBeenCalledWith({
            where: {
                AND: [
                    { metadata: { path: ['workspaceId'], equals: 'w-demo' } },
                    { metadata: { path: ['kind'], string_starts_with: 'message.' } },
                ],
            },
        })
        expect(order.indexOf('notification')).toBeLessThan(order.indexOf('workspace'))
    })
})

describe('deleteDemoOnlyUsers', () => {
    it('deletes generated people with no club left, never an owner or a fixed account', async () => {
        const { tx } = buildTx()
        await expect(deleteDemoOnlyUsers(tx as never, DEMO_CLUBS.academy)).resolves.toBe(1)
        const where = tx.user.findMany.mock.calls[0][0].where
        expect(where.isDemo).toBe(true)
        expect(where.workspaceMemberships).toEqual({ none: {} })
        // Fixed accounts of every demo club are kept.
        expect(where.OR[1].email.notIn).toEqual(expect.arrayContaining(['owner@academy.demo', 'owner@ritm.demo']))
        expect(tx.user.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['u-1'] } } })
        // The kept accounts get their consent evidence and family links rebuilt.
        expect(tx.consentRecord.deleteMany).toHaveBeenCalledWith({ where: { userId: { in: ['acc-1'] } } })
        expect(tx.guardianship.deleteMany).toHaveBeenCalledWith({ where: { guardianId: { in: ['acc-1'] } } })
    })

    it('never reaches into the other demo club: its leavers and parents stay', async () => {
        const { tx } = buildTx()
        await deleteDemoOnlyUsers(tx as never, DEMO_CLUBS.ritm)
        const where = tx.user.findMany.mock.calls[0][0].where
        expect(where.subscriptions).toEqual({ none: {} })
        expect(where.attendanceRecords).toEqual({ none: {} })
        expect(where.guardianOf).toEqual({ none: { dependent: { workspaceMemberships: { some: {} } } } })
        // A refund there holds its holder and its author.
        expect(where.refunds).toEqual({ none: {} })
        expect(where.refundsMade).toEqual({ none: {} })
        // Only the studio's own fixed accounts get their links rebuilt.
        const accounts = tx.user.findMany.mock.calls[1][0].where.email.in
        expect(accounts).toEqual(['owner@ritm.demo', 'pedagog@ritm.demo', 'student@ritm.demo', 'parent@ritm.demo'])
    })

    it('takes this club’s fixed accounts out of the other demo club, so the demo code opens them again', async () => {
        const { tx } = buildTx()
        tx.workspaceMember.findMany.mockResolvedValue([
            { id: 'm-ritm', userId: 'acc-1', workspaceId: 'w-ritm' },
        ])
        await deleteDemoOnlyUsers(tx as never, DEMO_CLUBS.academy)
        // Memberships of the club's own accounts, in demo clubs only.
        expect(tx.workspaceMember.findMany).toHaveBeenCalledWith({
            where: { userId: { in: ['acc-1'] }, workspace: { isDemo: true } },
            select: { id: true, userId: true, workspaceId: true },
        })
        // Left like any member leaves: bookings, rosters, seats go too.
        expect(purgeMembership).toHaveBeenCalledWith(tx, {
            memberId: 'm-ritm',
            userId: 'acc-1',
            workspaceId: 'w-ritm',
            now: expect.any(Date),
        })
    })
})
