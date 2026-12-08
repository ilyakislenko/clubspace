jest.mock('../../domains/playlist/services/course-access.service', () => ({
    CourseAccessService: class {},
}))

import { ForbiddenError } from '../../shared/errors/shared.errors'
import { GetMyStudyPlanMapFeature } from './get-my-study-plan-map.feature'
import { GetMyStudyPlanMapHandler } from './get-my-study-plan-map.handler'

type Item = {
    id: string
    title: string
    branch: string | null
    videoId: string
    startSec: number
    nextPlanId: string | null
}
// `notes`: the member's journal notes about the plan (default 0).
type Plan = { id: string; title: string; items: Item[]; notes?: number }

const item = (id: string, over: Partial<Item> = {}): Item => ({
    id,
    title: `Item ${id}`,
    branch: null,
    videoId: 'v1',
    startSec: 10,
    nextPlanId: null,
    ...over,
})

// `plans` stands for what the query returns: the caller's plans in this club,
// oldest first, items in play order.
const build = (
    o: {
        plans?: Plan[]
        membership?: unknown
        ownerId?: string | null
        watchable?: string[]
    } = {},
) => {
    const prisma = {
        workspace: {
            findUnique: jest.fn().mockResolvedValue({ ownerId: o.ownerId ?? null }),
        },
        workspaceMember: {
            findUnique: jest
                .fn()
                .mockResolvedValue(
                    o.membership === undefined
                        ? { status: 'ACTIVE', accessUntil: null }
                        : o.membership,
                ),
        },
        // The member's journal notes per plan come as `_count.journalEntries`.
        studyPlan: {
            findMany: jest.fn().mockResolvedValue(
                (o.plans ?? []).map(({ notes, ...p }) => ({
                    ...p,
                    _count: { journalEntries: notes ?? 0 },
                })),
            ),
        },
    }
    const courseAccess = {
        watchableVideoIds: jest.fn(
            async (_ws: string, _user: string, ids: readonly string[]) =>
                new Set(ids.filter((id) => (o.watchable ?? ['v1']).includes(id))),
        ),
    }
    const run = () =>
        new GetMyStudyPlanMapHandler(prisma as never, courseAccess as never).execute(
            new GetMyStudyPlanMapFeature('u1', 'w1'),
        )
    return { prisma, courseAccess, run }
}

describe('GetMyStudyPlanMapHandler', () => {
    it("refuses a user who isn't an active member", async () => {
        const deps = build({ membership: null })
        await expect(deps.run()).rejects.toBeInstanceOf(ForbiddenError)
        expect(deps.prisma.studyPlan.findMany).not.toHaveBeenCalled()
    })

    it('refuses an inactive member', async () => {
        const deps = build({ membership: { status: 'SUSPENDED', accessUntil: null } })
        await expect(deps.run()).rejects.toBeInstanceOf(ForbiddenError)
    })

    it('lets the owner (no member row) see their map', async () => {
        const deps = build({ membership: null, ownerId: 'u1' })
        await expect(deps.run()).resolves.toEqual({ nodes: [], edges: [] })
    })

    it("reads only the caller's plans in this club, oldest first, counting only their notes", async () => {
        const deps = build()
        await deps.run()
        expect(deps.prisma.studyPlan.findMany.mock.calls[0][0]).toMatchObject({
            where: { userId: 'u1', workspaceId: 'w1' },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { _count: { select: { journalEntries: { where: { userId: 'u1' } } } } },
        })
    })

    it('returns every plan as a node, linked or not', async () => {
        const deps = build({
            plans: [
                { id: 'a', title: 'Гард', items: [item('a1'), item('a2')], notes: 3 },
                { id: 'b', title: 'Маунт', items: [] },
            ],
        })
        const res = await deps.run()
        expect(res.nodes).toEqual([
            { id: 'a', title: 'Гард', itemCount: 2, myNotesCount: 3 },
            { id: 'b', title: 'Маунт', itemCount: 0, myNotesCount: 0 },
        ])
        expect(res.edges).toEqual([])
    })

    it('aggregates links per ordered pair, both directions, in node order', async () => {
        const deps = build({
            plans: [
                {
                    id: 'a',
                    title: 'A',
                    items: [
                        item('a1'),
                        item('a2', {
                            nextPlanId: 'c',
                            branch: 'Колено стоит',
                            title: 'Свип',
                            videoId: 'v2',
                            startSec: 42,
                        }),
                        item('a3', { nextPlanId: 'b' }),
                        item('a4', { nextPlanId: 'c' }),
                    ],
                },
                { id: 'b', title: 'B', items: [item('b1', { nextPlanId: 'a' })] },
                { id: 'c', title: 'C', items: [] },
            ],
        })
        const res = await deps.run()
        expect(res.edges.map((e) => [e.fromPlanId, e.toPlanId])).toEqual([
            ['a', 'b'],
            ['a', 'c'],
            ['b', 'a'],
        ])
        expect(res.edges[1].items).toEqual([
            {
                itemId: 'a2',
                title: 'Свип',
                branch: 'Колено стоит',
                videoId: 'v2',
                startSec: 42,
                index: 1,
                accessible: false,
            },
            {
                itemId: 'a4',
                title: 'Item a4',
                branch: null,
                videoId: 'v1',
                startSec: 10,
                index: 3,
                accessible: true,
            },
        ])
    })

    it('asks watchability only for the linked moments', async () => {
        const deps = build({
            plans: [
                {
                    id: 'a',
                    title: 'A',
                    items: [item('a1', { videoId: 'v9' }), item('a2', { nextPlanId: 'b' })],
                },
                { id: 'b', title: 'B', items: [] },
            ],
        })
        await deps.run()
        expect(deps.courseAccess.watchableVideoIds).toHaveBeenCalledWith('w1', 'u1', [
            'v1',
        ])
    })

    it('drops links to itself and to plans outside the map', async () => {
        const deps = build({
            plans: [
                {
                    id: 'a',
                    title: 'A',
                    items: [
                        item('a1', { nextPlanId: 'a' }),
                        item('a2', { nextPlanId: 'gone' }),
                    ],
                },
            ],
        })
        const res = await deps.run()
        expect(res.edges).toEqual([])
    })
})
