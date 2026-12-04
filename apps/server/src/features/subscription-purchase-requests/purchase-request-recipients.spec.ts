import { findPurchaseRequestDeciders } from './purchase-request-recipients'

const build = (coaches: string[], activeCoaches: string[], leads: string[]) => ({
    groupCoach: {
        findMany: jest.fn().mockResolvedValue(coaches.map((userId) => ({ userId }))),
    },
    workspaceMember: {
        findMany: jest
            .fn()
            .mockResolvedValueOnce(
                (coaches.length ? activeCoaches : leads).map((userId) => ({ userId })),
            )
            .mockResolvedValue(leads.map((userId) => ({ userId }))),
    },
})

const params = { workspaceId: 'w1', ownerId: 'owner', memberUserId: 'm1' }

describe('findPurchaseRequestDeciders', () => {
    it("tells only the member's group coaches who are still staff, deduped", async () => {
        const db = build(['c1', 'c1', 'c2'], ['c1', 'c2'], ['a1'])
        expect(await findPurchaseRequestDeciders(db as never, params)).toEqual(['c1', 'c2'])
        const where = db.workspaceMember.findMany.mock.calls[0][0].where
        expect(where).toEqual({
            workspaceId: 'w1',
            status: 'ACTIVE',
            userId: { in: ['c1', 'c2'] },
            role: { name: { in: ['admin', 'head_coach', 'coach'] } },
        })
        expect(db.workspaceMember.findMany).toHaveBeenCalledTimes(1)
    })

    it('counts the owner when they coach the group (no member row)', async () => {
        const db = build(['owner'], [], ['a1'])
        expect(await findPurchaseRequestDeciders(db as never, params)).toEqual(['owner'])
    })

    it('without a group coach falls back to the owner and the sport leads', async () => {
        const db = build([], [], ['a1', 'h1'])
        expect(await findPurchaseRequestDeciders(db as never, params)).toEqual([
            'owner',
            'a1',
            'h1',
        ])
        const where = db.workspaceMember.findMany.mock.calls[0][0].where
        expect(where.role).toEqual({ name: { in: ['admin', 'head_coach'] } })
    })

    it('falls back when every group coach was demoted or removed', async () => {
        const db = build(['demoted'], [], ['a1'])
        expect(await findPurchaseRequestDeciders(db as never, params)).toEqual(['owner', 'a1'])
    })

    it('never tells the requester (a coach asking for themselves)', async () => {
        // The member coaches their own group: no other coach, so the leads
        // query is the only one asked.
        const db = build(['m1'], [], ['m1', 'a1'])
        db.workspaceMember.findMany.mockReset().mockResolvedValue([
            { userId: 'm1' },
            { userId: 'a1' },
        ])
        expect(
            await findPurchaseRequestDeciders(db as never, { ...params, ownerId: 'o2' }),
        ).toEqual(['o2', 'a1'])
    })
})
