import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import {
    CheckJournalFocusFeature,
    CheckJournalFocusInputSchema,
} from './check-journal-focus.feature'
import { CheckJournalFocusHandler } from './check-journal-focus.handler'
import { ClearJournalFocusFeature } from './clear-journal-focus.feature'
import { ClearJournalFocusHandler } from './clear-journal-focus.handler'
import { CreateJournalEntryFeature } from './create-journal-entry.feature'
import { CreateJournalEntryHandler } from './create-journal-entry.handler'
import { DeleteJournalEntryFeature } from './delete-journal-entry.feature'
import { DeleteJournalEntryHandler } from './delete-journal-entry.handler'
import { GetJournalFocusFeature } from './get-journal-focus.feature'
import { GetJournalFocusHandler } from './get-journal-focus.handler'
import {
    GetJournalSummaryFeature,
    GetJournalSummaryInputSchema,
} from './get-journal-summary.feature'
import { GetJournalSummaryHandler } from './get-journal-summary.handler'
import { ListJournalFeature } from './list-journal.feature'
import { ListJournalHandler } from './list-journal.handler'
import { SetJournalFocusFeature } from './set-journal-focus.feature'
import { SetJournalFocusHandler } from './set-journal-focus.handler'
import {
    UpdateJournalEntryFeature,
    UpdateJournalEntryInputSchema,
} from './update-journal-entry.feature'
import { UpdateJournalEntryHandler } from './update-journal-entry.handler'

type Row = {
    id: string
    workspaceId: string
    userId: string
    entryDate: Date
    body: string
    kind: string | null
    planId: string | null
    planItemId: string | null
    gameStart: string | null
    gameMyGoal: string | null
    gameTheirGoal: string | null
    focusedAt: Date | null
    checkedAt: Date | null
    checkResult: string | null
    checkNote: string | null
    createdAt: Date
    updatedAt: Date
}

const row = (over: Partial<Row> = {}): Row => ({
    id: 'e1',
    workspaceId: 'w1',
    userId: 'u1',
    entryDate: new Date('2026-07-20T00:00:00Z'),
    body: 'worked on triangle',
    kind: null,
    planId: null,
    planItemId: null,
    gameStart: null,
    gameMyGoal: null,
    gameTheirGoal: null,
    focusedAt: null,
    checkedAt: null,
    checkResult: null,
    checkNote: null,
    createdAt: new Date('2026-07-20T18:00:00Z'),
    updatedAt: new Date('2026-07-20T18:00:00Z'),
    ...over,
})

// The caller's plans and steps: p1 (steps i1, i2), p2 (step i3); someone
// else's plan px (step ix).
const PLANS = [
    { id: 'p1', userId: 'u1', workspaceId: 'w1', title: 'Half guard' },
    { id: 'p2', userId: 'u1', workspaceId: 'w1', title: 'Mount' },
    { id: 'px', userId: 'u2', workspaceId: 'w1', title: 'Theirs' },
    { id: 'pw', userId: 'u1', workspaceId: 'w2', title: 'Other club' },
]
const ITEMS = [
    { id: 'i1', planId: 'p1', title: 'Sweep' },
    { id: 'i2', planId: 'p1', title: 'Back take' },
    { id: 'i3', planId: 'p2', title: 'Armbar' },
    { id: 'ix', planId: 'px', title: 'Their step' },
]

type Cond = unknown
const matches = (value: unknown, cond: Cond): boolean => {
    if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime()
    if (cond !== null && typeof cond === 'object') {
        const c = cond as { not?: unknown; lte?: Date; gte?: Date; lt?: Date }
        if ('not' in c && (c.not === null ? value === null : value === c.not)) return false
        if (c.lte && !(value instanceof Date && value <= c.lte)) return false
        if (c.gte && !(value instanceof Date && value >= c.gte)) return false
        if (c.lt && !(value instanceof Date && value < c.lt)) return false
        return true
    }
    return value === cond
}

// An in-memory journal for the calls these handlers make, so the specs check
// what ends up stored rather than the literal queries.
type CheckRow = {
    entryId: string
    userId: string
    workspaceId: string
    checkedAt: Date
    result: string
    wins: number | null
    rounds: number | null
    note: string | null
}

const build = (rows: Row[] = [], checks: CheckRow[] = []) => {
    // Plain fields, plus `OR` (any of its conditions).
    const where =
        (w: Record<string, Cond>) =>
        (r: Row): boolean =>
            Object.entries(w).every(([k, c]) =>
                k === 'OR'
                    ? (c as Record<string, Cond>[]).some((sub) => where(sub)(r))
                    : matches(r[k as keyof Row], c),
            )
    const withTitles = (r: Row) => ({
        ...r,
        plan: PLANS.find((p) => p.id === r.planId) ?? null,
        planItem: ITEMS.find((i) => i.id === r.planItemId) ?? null,
        // Like the include: the 10 newest.
        checks: checks
            .filter((c) => c.entryId === r.id)
            .sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime())
            .slice(0, 10),
    })
    const byFocusDesc = (a: Row, b: Row) =>
        (b.focusedAt?.getTime() ?? 0) - (a.focusedAt?.getTime() ?? 0)
    let seq = 0
    const db = {
        trainingJournalEntry: {
            findMany: jest.fn(async (args: { where: Record<string, Cond> }) =>
                rows
                    .filter(where(args.where))
                    .sort(byFocusDesc)
                    .map(withTitles),
            ),
            findFirst: jest.fn(
                async (args: { where: Record<string, Cond>; orderBy?: unknown }) => {
                    const hits = rows.filter(where(args.where))
                    if (args.orderBy) hits.sort(byFocusDesc)
                    return hits[0] ? withTitles(hits[0]) : null
                },
            ),
            findFirstOrThrow: jest.fn(async (args: { where: Record<string, Cond> }) =>
                withTitles(rows.find(where(args.where))!),
            ),
            create: jest.fn(async ({ data }: { data: Partial<Row> }) => {
                const created = row({ id: `new-${++seq}`, ...data })
                rows.push(created)
                return withTitles(created)
            }),
            update: jest.fn(
                async ({ where: w, data }: { where: { id: string }; data: Partial<Row> }) => {
                    const target = rows.find((r) => r.id === w.id)!
                    Object.assign(target, data)
                    return withTitles(target)
                },
            ),
            updateMany: jest.fn(
                async ({ where: w, data }: { where: Record<string, Cond>; data: Partial<Row> }) => {
                    const hits = rows.filter(where(w))
                    for (const hit of hits) Object.assign(hit, data)
                    return { count: hits.length }
                },
            ),
        },
        trainingJournalCheck: {
            create: jest.fn(async ({ data }: { data: CheckRow }) => {
                checks.push(data)
                return data
            }),
            // Sums per entry over the scored checks of the entries asked for.
            groupBy: jest.fn(async ({ where: w }: { where: { entryId: { in: string[] } } }) =>
                w.entryId.in.flatMap((entryId) => {
                    const scored = checks.filter((c) => c.entryId === entryId && c.rounds !== null)
                    return scored.length === 0
                        ? []
                        : [
                              {
                                  entryId,
                                  _sum: {
                                      wins: scored.reduce((s, c) => s + (c.wins ?? 0), 0),
                                      rounds: scored.reduce((s, c) => s + (c.rounds ?? 0), 0),
                                  },
                              },
                          ]
                }),
            ),
        },
        studyPlan: {
            findFirst: jest.fn(
                async ({ where: w }: { where: { id: string; userId: string; workspaceId: string } }) =>
                    PLANS.find(
                        (p) =>
                            p.id === w.id &&
                            p.userId === w.userId &&
                            p.workspaceId === w.workspaceId,
                    ) ?? null,
            ),
        },
        studyPlanItem: {
            findFirst: jest.fn(
                async ({
                    where: w,
                }: {
                    where: { id: string; plan: { userId: string; workspaceId: string } }
                }) => {
                    const item = ITEMS.find((i) => i.id === w.id)
                    const plan = PLANS.find((p) => p.id === item?.planId)
                    return item &&
                        plan?.userId === w.plan.userId &&
                        plan.workspaceId === w.plan.workspaceId
                        ? { planId: item.planId }
                        : null
                },
            ),
        },
    }
    // An interactive transaction runs on the same in-memory journal.
    const prisma = { ...db, $transaction: jest.fn(async (fn: (tx: typeof db) => unknown) => fn(db)) }
    return { prisma, rows, checks }
}

type Deps = ReturnType<typeof build>
const p = (d: Deps) => d.prisma as never

const create = (d: Deps, payload: Record<string, unknown>) =>
    new CreateJournalEntryHandler(p(d)).execute(
        new CreateJournalEntryFeature({ body: 'note', ...payload } as never, 'w1', 'u1'),
    )
const update = (d: Deps, payload: Record<string, unknown>, entryId = 'e1') =>
    new UpdateJournalEntryHandler(p(d)).execute(
        new UpdateJournalEntryFeature(payload as never, 'w1', 'u1', entryId),
    )
const focus = (d: Deps, entryId: string) =>
    new SetJournalFocusHandler(p(d)).execute(new SetJournalFocusFeature('w1', 'u1', entryId))
const unfocus = (d: Deps, entryId: string) =>
    new ClearJournalFocusHandler(p(d)).execute(new ClearJournalFocusFeature('w1', 'u1', entryId))
const current = (d: Deps, payload: { planId?: string } = {}) =>
    new GetJournalFocusHandler(p(d)).execute(new GetJournalFocusFeature(payload, 'w1', 'u1'))
const check = (d: Deps, entryId: string, payload: Record<string, unknown>) =>
    new CheckJournalFocusHandler(p(d)).execute(
        new CheckJournalFocusFeature(payload as never, 'w1', 'u1', entryId),
    )

describe('createJournalEntry', () => {
    it('trims the body and defaults the date to today, scoped to the member', async () => {
        const d = build()
        const out = await create(d, { body: '  hi  ' })
        const data = d.prisma.trainingJournalEntry.create.mock.calls[0][0].data
        expect(data).toMatchObject({
            workspaceId: 'w1',
            userId: 'u1',
            body: 'hi',
            kind: null,
            planId: null,
            planItemId: null,
        })
        expect(data.entryDate).toBeInstanceOf(Date)
        expect(out).toMatchObject({ kind: null, planTitle: null, focusedAt: null })
    })

    it('honours an explicit entryDate', async () => {
        const d = build()
        await create(d, { body: 'x', entryDate: '2026-06-15' })
        expect(
            d.prisma.trainingJournalEntry.create.mock.calls[0][0].data.entryDate.toISOString(),
        ).toBe('2026-06-15T00:00:00.000Z')
    })

    it('stores the type and the own plan, returning its title', async () => {
        const d = build()
        const out = await create(d, { kind: 'mistake', planId: 'p1' })
        expect(out).toMatchObject({
            kind: 'mistake',
            planId: 'p1',
            planTitle: 'Half guard',
            planItemId: null,
            planItemTitle: null,
        })
    })

    it('takes the plan from a step sent alone', async () => {
        const d = build()
        const out = await create(d, { planItemId: 'i3' })
        expect(out).toMatchObject({
            planId: 'p2',
            planTitle: 'Mount',
            planItemId: 'i3',
            planItemTitle: 'Armbar',
        })
    })

    it.each([
        ['someone else’s plan', { planId: 'px' }],
        ['a plan of another club', { planId: 'pw' }],
        ['a missing plan', { planId: 'nope' }],
        ['someone else’s step', { planItemId: 'ix' }],
        ['a missing step', { planItemId: 'nope' }],
    ])('404s %s and stores nothing', async (_, payload) => {
        const d = build()
        await expect(create(d, payload)).rejects.toBeInstanceOf(NotFoundError)
        expect(d.rows).toHaveLength(0)
    })

    it('refuses a step of another plan than planId', async () => {
        const d = build()
        await expect(create(d, { planId: 'p1', planItemId: 'i3' })).rejects.toBeInstanceOf(
            BadRequestError,
        )
        expect(d.rows).toHaveLength(0)
    })
})

describe('deleteJournalEntry', () => {
    it('deletes only the caller’s own entry', async () => {
        const deleteMany = jest.fn().mockResolvedValue({ count: 1 })
        const prisma = { trainingJournalEntry: { deleteMany } } as never
        const out = await new DeleteJournalEntryHandler(prisma).execute(
            new DeleteJournalEntryFeature('w1', 'u1', 'e1'),
        )
        expect(deleteMany).toHaveBeenCalledWith({
            where: { id: 'e1', workspaceId: 'w1', userId: 'u1' },
        })
        expect(out.status).toBe('deleted')
    })

    it('404s when nothing matched (not owned / missing)', async () => {
        const prisma = {
            trainingJournalEntry: {
                deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
        } as never
        await expect(
            new DeleteJournalEntryHandler(prisma).execute(
                new DeleteJournalEntryFeature('w1', 'u1', 'nope'),
            ),
        ).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe('updateJournalEntry', () => {
    it('rewrites the trimmed body of the caller’s own entry; links stay', async () => {
        const d = build([row({ planId: 'p1', planItemId: 'i1', kind: 'worked' })])
        const out = await update(d, { body: '  fixed  ' })
        expect(d.rows[0]).toMatchObject({
            body: 'fixed',
            kind: 'worked',
            planId: 'p1',
            planItemId: 'i1',
        })
        expect(out).toMatchObject({ id: 'e1', body: 'fixed', entryDate: '2026-07-20' })
        expect(d.prisma.studyPlan.findFirst).not.toHaveBeenCalled()
    })

    it('404s someone else’s / another club’s / a missing entry, changing nothing', async () => {
        const d = build([row({ userId: 'u2' }), row({ id: 'e2', workspaceId: 'w2' })])
        await expect(update(d, { body: 'x' }, 'e1')).rejects.toBeInstanceOf(NotFoundError)
        await expect(update(d, { body: 'x' }, 'e2')).rejects.toBeInstanceOf(NotFoundError)
        await expect(update(d, { body: 'x' }, 'nope')).rejects.toBeInstanceOf(NotFoundError)
        expect(d.rows.map((r) => r.body)).toEqual(['worked on triangle', 'worked on triangle'])
    })

    it('sets and clears the type alone', async () => {
        const d = build([row()])
        await update(d, { kind: 'try' })
        expect(d.rows[0].kind).toBe('try')
        await update(d, { kind: null })
        expect(d.rows[0].kind).toBeNull()
    })

    it('a new plan drops the old plan’s step; the same plan keeps it', async () => {
        const d = build([row({ planId: 'p1', planItemId: 'i1' })])
        await update(d, { planId: 'p1' })
        expect(d.rows[0]).toMatchObject({ planId: 'p1', planItemId: 'i1' })
        await update(d, { planId: 'p2' })
        expect(d.rows[0]).toMatchObject({ planId: 'p2', planItemId: null })
    })

    it('a step alone moves the note to its plan; clearing it keeps the plan', async () => {
        const d = build([row({ planId: 'p1', planItemId: 'i1' })])
        await update(d, { planItemId: 'i3' })
        expect(d.rows[0]).toMatchObject({ planId: 'p2', planItemId: 'i3' })
        await update(d, { planItemId: null })
        expect(d.rows[0]).toMatchObject({ planId: 'p2', planItemId: null })
    })

    it('clearing the plan clears the step', async () => {
        const d = build([row({ planId: 'p1', planItemId: 'i1' })])
        const out = await update(d, { planId: null })
        expect(d.rows[0]).toMatchObject({ planId: null, planItemId: null })
        expect(out.planTitle).toBeNull()
    })

    it('refuses someone else’s plan or step, and a step of another plan', async () => {
        const d = build([row({ planId: 'p1', planItemId: 'i1' })])
        await expect(update(d, { planId: 'px' })).rejects.toBeInstanceOf(NotFoundError)
        await expect(update(d, { planItemId: 'ix' })).rejects.toBeInstanceOf(NotFoundError)
        await expect(update(d, { planId: 'p1', planItemId: 'i3' })).rejects.toBeInstanceOf(
            BadRequestError,
        )
        expect(d.rows[0]).toMatchObject({ planId: 'p1', planItemId: 'i1' })
        expect(d.prisma.trainingJournalEntry.update).not.toHaveBeenCalled()
    })
})

describe('listJournal', () => {
    it('queries the member’s own entries newest-first with counts, rates in one query', async () => {
        const entry = (id: string) => ({ ...row({ id }), plan: null, planItem: null, checks: [] })
        const findMany = jest.fn().mockResolvedValue([entry('e1'), entry('e2')])
        const count = jest.fn().mockResolvedValue(2)
        const groupBy = jest
            .fn()
            .mockResolvedValue([{ entryId: 'e2', _sum: { wins: 3, rounds: 4 } }])
        const prisma = {
            trainingJournalEntry: { findMany, count },
            trainingJournalCheck: { groupBy },
        } as never
        const out = await new ListJournalHandler(prisma).execute(
            new ListJournalFeature({}, 'w1', 'u1'),
        )
        expect(findMany.mock.calls[0][0].where).toEqual({
            workspaceId: 'w1',
            userId: 'u1',
        })
        expect(out.total).toBe(2)
        expect(out.entries[0]).toMatchObject({ id: 'e1', entryDate: '2026-07-20', winRate: null })
        expect(out.entries[1]).toMatchObject({ id: 'e2', winRate: 0.75 })
        // The include keeps only the latest checks; one grouped query rates them all.
        expect(findMany.mock.calls[0][0].include.checks.take).toBe(10)
        expect(groupBy).toHaveBeenCalledTimes(1)
        expect(groupBy.mock.calls[0][0].where).toEqual({
            entryId: { in: ['e1', 'e2'] },
            rounds: { not: null },
        })
    })

    it('narrows by type, plan and step, still within the member’s own', async () => {
        const findMany = jest.fn().mockResolvedValue([])
        const count = jest.fn().mockResolvedValue(0)
        const prisma = { trainingJournalEntry: { findMany, count } } as never
        await new ListJournalHandler(prisma).execute(
            new ListJournalFeature({ kind: 'try', planId: 'p1', planItemId: 'i1' }, 'w1', 'u1'),
        )
        const expected = {
            workspaceId: 'w1',
            userId: 'u1',
            kind: 'try',
            planId: 'p1',
            planItemId: 'i1',
        }
        expect(findMany.mock.calls[0][0].where).toEqual(expected)
        expect(count.mock.calls[0][0].where).toEqual(expected)
    })
})

describe('journal focus', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 6, 20, h))

    it('adds a focus and keeps the others, checked or not', async () => {
        const d = build([
            row({ id: 'a', focusedAt: at(1) }),
            row({ id: 'b', focusedAt: at(2) }),
            row({ id: 'c', focusedAt: at(3) }),
            row({ id: 'old', focusedAt: at(0), checkedAt: at(1), checkResult: 'yes' }),
            row({ id: 'e1' }),
        ])
        const out = await focus(d, 'e1')
        expect(out).toMatchObject({ id: 'e1', checkedAt: null, checkResult: null })
        expect(out.focusedAt).not.toBeNull()
        const focused = d.rows.filter((r) => r.focusedAt).map((r) => r.id)
        expect(focused).toEqual(['a', 'b', 'c', 'old', 'e1'])
        expect(d.rows[3].checkResult).toBe('yes')
    })

    it('re-focusing an unchecked focus changes nothing', async () => {
        const d = build([row({ id: 'e1', focusedAt: at(3) })])
        const out = await focus(d, 'e1')
        expect(out.focusedAt).toBe(at(3).toISOString())
        expect(d.prisma.trainingJournalEntry.update).not.toHaveBeenCalled()
    })

    it('re-focusing a checked focus starts it over', async () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-07-21T09:30:00Z'))
        try {
            const d = build([
                row({ id: 'e1', focusedAt: at(1), checkedAt: at(2), checkResult: 'no', checkNote: 'n' }),
            ])
            const out = await focus(d, 'e1')
            expect(out).toMatchObject({
                focusedAt: '2026-07-21T09:30:00.000Z',
                checkedAt: null,
                checkResult: null,
                checkNote: null,
            })
            expect(d.rows[0].focusedAt).toEqual(new Date('2026-07-21T09:30:00Z'))
        } finally {
            jest.useRealTimers()
        }
    })

    it('404s someone else’s entry and leaves the focuses alone', async () => {
        const d = build([row({ id: 'mine', focusedAt: at(3) }), row({ id: 'e1', userId: 'u2' })])
        await expect(focus(d, 'e1')).rejects.toBeInstanceOf(NotFoundError)
        await expect(unfocus(d, 'e1')).rejects.toBeInstanceOf(NotFoundError)
        await expect(check(d, 'e1', { result: 'yes' })).rejects.toBeInstanceOf(NotFoundError)
        expect(d.rows[0].focusedAt).toEqual(at(3))
        expect(d.rows[1].focusedAt).toBeNull()
    })

    it('«Снять фокус» clears only that note; its check result stays', async () => {
        const d = build([
            row({ id: 'old', focusedAt: at(1), checkedAt: at(2), checkResult: 'yes' }),
            row({ id: 'other', focusedAt: at(2) }),
            row({ id: 'e1', focusedAt: at(3), checkedAt: at(4), checkResult: 'partly' }),
        ])
        const out = await unfocus(d, 'e1')
        expect(out).toMatchObject({ id: 'e1', focusedAt: null, checkResult: 'partly' })
        expect(d.rows[0].focusedAt).toEqual(at(1))
        expect(d.rows[1].focusedAt).toEqual(at(2))
    })

    describe('reading the focuses', () => {
        beforeEach(() => {
            jest.useFakeTimers().setSystemTime(new Date('2026-07-21T12:00:00Z'))
        })
        afterEach(() => jest.useRealTimers())

        it('lists unchecked focuses and those checked in the last 24 h, newest first', async () => {
            const d = build([
                row({ id: 'stale', focusedAt: at(1), checkedAt: at(2), checkResult: 'yes' }),
                row({ id: 'recent', focusedAt: at(3), checkedAt: new Date('2026-07-20T13:00:00Z') }),
                row({ id: 'open-old', focusedAt: at(0) }),
                row({ id: 'open-new', focusedAt: at(5) }),
                row({ id: 'plain' }),
                row({ id: 'theirs', userId: 'u2', focusedAt: at(6) }),
            ])
            const out = await current(d)
            expect(out.focuses.map((e) => e.id)).toEqual(['open-new', 'recent', 'open-old'])
            // Deprecated single focus = the newest, for installed apps.
            expect(out.focus?.id).toBe('open-new')
        })

        it('reads no focuses when none was chosen', async () => {
            await expect(current(build([row()]))).resolves.toEqual({ focuses: [], focus: null })
        })

        it('narrows to one plan, still only the caller’s own focuses and the same window', async () => {
            const d = build([
                row({ id: 'p1-open', planId: 'p1', planItemId: 'i1', focusedAt: at(3) }),
                row({ id: 'p1-stale', planId: 'p1', focusedAt: at(1), checkedAt: at(2) }),
                row({ id: 'p2-open', planId: 'p2', focusedAt: at(4) }),
                row({ id: 'none-open', focusedAt: at(5) }),
                row({ id: 'theirs', userId: 'u2', planId: 'p1', focusedAt: at(6) }),
            ])
            const out = await current(d, { planId: 'p1' })
            expect(out.focuses.map((e) => e.id)).toEqual(['p1-open'])
            expect(out.focuses[0]).toMatchObject({ planTitle: 'Half guard', planItemTitle: 'Sweep' })
            // Someone else's plan: like the list's filter, simply nothing.
            await expect(current(d, { planId: 'px' })).resolves.toEqual({
                focuses: [],
                focus: null,
            })
        })
    })

    it('checks a focus with a trimmed note; focusedAt and the other focuses stay', async () => {
        const d = build([row({ id: 'e1', focusedAt: at(3) }), row({ id: 'e2', focusedAt: at(4) })])
        const out = await check(d, 'e1', { result: 'partly', note: '  half way  ' })
        expect(out).toMatchObject({
            checkResult: 'partly',
            checkNote: 'half way',
            focusedAt: at(3).toISOString(),
        })
        expect(out.checkedAt).not.toBeNull()
        expect(d.rows[1].checkedAt).toBeNull()
    })

    it('stores no note for an empty one', async () => {
        const d = build([row({ id: 'e1', focusedAt: at(3) })])
        await check(d, 'e1', { result: 'yes', note: '   ' })
        expect(d.rows[0]).toMatchObject({ checkResult: 'yes', checkNote: null })
    })

    it('refuses (409) to check a note not in focus or already checked', async () => {
        const d = build([
            row({ id: 'plain' }),
            row({ id: 'done', focusedAt: at(3), checkedAt: at(4), checkResult: 'no' }),
        ])
        await expect(check(d, 'plain', { result: 'yes' })).rejects.toBeInstanceOf(ConflictError)
        await expect(check(d, 'done', { result: 'yes' })).rejects.toBeInstanceOf(ConflictError)
        expect(d.rows[0].checkedAt).toBeNull()
        expect(d.rows[1].checkResult).toBe('no')
    })

    it('refuses (409) a focus dropped meanwhile on another device', async () => {
        const d = build([row({ id: 'e1', focusedAt: at(3) })])
        // «Снять фокус» lands between this request's read and its write.
        d.prisma.trainingJournalEntry.findFirst.mockImplementationOnce(async () => {
            const own = { id: 'e1', focusedAt: at(3), checkedAt: null }
            d.rows[0].focusedAt = null
            return own
        })
        await expect(check(d, 'e1', { result: 'yes' })).rejects.toBeInstanceOf(ConflictError)
        expect(d.rows[0].checkedAt).toBeNull()
    })
})

describe('«Специфики» (positional games)', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 6, 20, h))
    const game = { kind: 'game', gameStart: 'Из халфа', gameMyGoal: 'Свип', gameTheirGoal: 'Пасс' }

    it('stores a game with its start and goals, trimmed', async () => {
        const d = build()
        const out = await create(d, { ...game, gameStart: '  Из халфа  ', gameTheirGoal: '  ' })
        expect(out).toMatchObject({
            kind: 'game',
            gameStart: 'Из халфа',
            gameMyGoal: 'Свип',
            gameTheirGoal: null,
            checks: [],
            winRate: null,
        })
    })

    it.each([
        ['no start', { gameStart: undefined }],
        ['an empty goal', { gameMyGoal: '   ' }],
    ])('refuses a game with %s (400) and stores nothing', async (_, over) => {
        const d = build()
        await expect(create(d, { ...game, ...over })).rejects.toBeInstanceOf(BadRequestError)
        expect(d.rows).toHaveLength(0)
    })

    it('checks the game fields against what the edit leaves', async () => {
        const d = build([row({ kind: null })])
        // Becoming a game needs its start and goal.
        await expect(update(d, { kind: 'game' })).rejects.toBeInstanceOf(BadRequestError)
        await update(d, { kind: 'game', gameStart: 'A', gameMyGoal: 'B' })
        expect(d.rows[0]).toMatchObject({ kind: 'game', gameStart: 'A', gameMyGoal: 'B' })
        // Clearing the goal of a game is refused; the other fields alone are fine.
        await expect(update(d, { gameMyGoal: '' })).rejects.toBeInstanceOf(BadRequestError)
        await update(d, { gameTheirGoal: 'C' })
        expect(d.rows[0]).toMatchObject({ gameMyGoal: 'B', gameTheirGoal: 'C' })
    })

    it('leaving «Специфика» clears its fields', async () => {
        const d = build([row({ ...game, id: 'g1' })])
        const out = await update(d, { kind: 'worked' }, 'g1')
        expect(d.rows[0]).toMatchObject({
            kind: 'worked',
            gameStart: null,
            gameMyGoal: null,
            gameTheirGoal: null,
        })
        expect(out).toMatchObject({ gameStart: null, gameMyGoal: null, gameTheirGoal: null })
    })

    it.each([
        [5, 5, 'yes'],
        [4, 6, 'yes'],
        [3, 5, 'partly'],
        [2, 6, 'partly'],
        [1, 5, 'no'],
        [0, 3, 'no'],
    ])('a score of %i/%i checks «%s» and is kept in the history', async (wins, rounds, result) => {
        const d = build([row({ ...game, id: 'g1', focusedAt: at(3) })])
        const out = await check(d, 'g1', { wins, rounds, note: ' ok ' })
        expect(out).toMatchObject({ checkResult: result, checkNote: 'ok' })
        expect(d.checks).toEqual([
            expect.objectContaining({ entryId: 'g1', userId: 'u1', workspaceId: 'w1', result, wins, rounds, note: 'ok' }),
        ])
        expect(out.checks).toEqual([
            { checkedAt: out.checkedAt, result, wins, rounds },
        ])
    })

    it('a plain answer is kept in the history too, with no score', async () => {
        const d = build([row({ id: 'e1', focusedAt: at(3) })])
        const out = await check(d, 'e1', { result: 'no' })
        expect(d.checks).toEqual([expect.objectContaining({ result: 'no', wins: null, rounds: null })])
        expect(out.winRate).toBeNull()
    })

    it('re-focused and played again, a game adds to its history and win rate', async () => {
        const d = build(
            [row({ ...game, id: 'g1', focusedAt: at(1), checkedAt: at(2), checkResult: 'no' })],
            [
                { entryId: 'g1', userId: 'u1', workspaceId: 'w1', checkedAt: at(2), result: 'no', wins: 1, rounds: 5, note: null },
                // An unscored check doesn't count toward the rate.
                { entryId: 'g1', userId: 'u1', workspaceId: 'w1', checkedAt: at(0), result: 'yes', wins: null, rounds: null, note: null },
            ],
        )
        await focus(d, 'g1')
        const out = await check(d, 'g1', { wins: 4, rounds: 5 })
        expect(out.checks.map((c) => [c.wins, c.rounds])).toEqual([
            [4, 5],
            [1, 5],
            [null, null],
        ])
        expect(out.winRate).toBe(0.5)
    })

    it('refuses a score for a note not in focus (409), writing no history', async () => {
        const d = build([row({ ...game, id: 'g1' })])
        await expect(check(d, 'g1', { wins: 1, rounds: 2 })).rejects.toBeInstanceOf(ConflictError)
        expect(d.checks).toHaveLength(0)
    })

    it('carries the last 10 checks, newest first, but rates them all', async () => {
        const many = Array.from({ length: 12 }, (_, i) => ({
            entryId: 'g1',
            userId: 'u1',
            workspaceId: 'w1',
            checkedAt: at(i),
            result: 'yes',
            wins: i === 0 ? 0 : 1,
            rounds: 1,
            note: null,
        }))
        const d = build([row({ ...game, id: 'g1' })], many)
        const out = await update(d, { body: 'x' }, 'g1')
        expect(out.checks).toHaveLength(10)
        expect(out.checks[0].checkedAt).toBe(at(11).toISOString())
        expect(out.winRate).toBeCloseTo(11 / 12)
    })

    it('takes either an answer or a score, within bounds', () => {
        const ok = (p: object) => CheckJournalFocusInputSchema.safeParse(p).success
        expect(ok({ result: 'yes' })).toBe(true)
        expect(ok({ wins: 0, rounds: 1 })).toBe(true)
        expect(ok({ wins: 50, rounds: 50 })).toBe(true)
        expect(ok({})).toBe(false)
        expect(ok({ result: 'yes', wins: 1, rounds: 2 })).toBe(false)
        expect(ok({ wins: 1 })).toBe(false)
        expect(ok({ wins: 3, rounds: 2 })).toBe(false)
        expect(ok({ wins: 0, rounds: 0 })).toBe(false)
        expect(ok({ wins: 1, rounds: 51 })).toBe(false)
        expect(ok({ wins: -1, rounds: 2 })).toBe(false)
    })
})

describe('journal inputs', () => {
    it('refuses an edit that changes nothing; any one field is enough', () => {
        expect(UpdateJournalEntryInputSchema.safeParse({}).success).toBe(false)
        expect(UpdateJournalEntryInputSchema.safeParse({ kind: null }).success).toBe(true)
        expect(UpdateJournalEntryInputSchema.safeParse({ planItemId: null }).success).toBe(true)
        expect(UpdateJournalEntryInputSchema.safeParse({ kind: 'other' }).success).toBe(false)
    })

    it('takes 1–90 summary days', () => {
        expect(GetJournalSummaryInputSchema.safeParse({ days: '0' }).success).toBe(false)
        expect(GetJournalSummaryInputSchema.safeParse({ days: '91' }).success).toBe(false)
        expect(GetJournalSummaryInputSchema.parse({ days: '90' })).toEqual({ days: 90 })
    })
})

describe('getJournalSummary', () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(new Date('2026-07-20T15:00:00Z'))
    })
    afterEach(() => jest.useRealTimers())

    const run = (
        payload: { days?: number },
        rows: unknown[] = [],
        lastCheck: unknown = null,
        focused: unknown[] = [],
        games: unknown[] = [],
        sums: unknown[] = [],
    ) => {
        // In the handler's order: the window's notes, its focuses, its games.
        const findMany = jest
            .fn()
            .mockResolvedValueOnce(rows)
            .mockResolvedValueOnce(focused)
            .mockResolvedValueOnce(games)
        const findFirst = jest.fn().mockResolvedValue(lastCheck)
        const groupBy = jest.fn().mockResolvedValue(sums)
        const prisma = {
            trainingJournalEntry: { findMany, findFirst },
            trainingJournalCheck: { groupBy },
        }
        const out = new GetJournalSummaryHandler(prisma as never).execute(
            new GetJournalSummaryFeature(payload, 'w1', 'u1'),
        )
        return { out, findMany, findFirst, groupBy }
    }

    it('reads the member’s own last 7 training days, today included', async () => {
        const { out, findMany, findFirst } = run({})
        await expect(out).resolves.toMatchObject({ days: 7, total: 0, lastCheck: null })
        expect(findMany.mock.calls[0][0].where).toEqual({
            workspaceId: 'w1',
            userId: 'u1',
            entryDate: { gte: new Date('2026-07-14T00:00:00Z'), lt: new Date('2026-07-21T00:00:00Z') },
        })
        expect(findFirst.mock.calls[0][0].where).toEqual({
            workspaceId: 'w1',
            userId: 'u1',
            checkedAt: { gte: new Date('2026-07-14T00:00:00Z') },
        })
        // Focuses made in the window; games written or played in it.
        expect(findMany.mock.calls[1][0].where).toEqual({
            workspaceId: 'w1',
            userId: 'u1',
            focusedAt: { gte: new Date('2026-07-14T00:00:00Z'), lt: new Date('2026-07-21T00:00:00Z') },
        })
        expect(findMany.mock.calls[2][0].where).toEqual({
            workspaceId: 'w1',
            userId: 'u1',
            kind: 'game',
            OR: [
                {
                    entryDate: {
                        gte: new Date('2026-07-14T00:00:00Z'),
                        lt: new Date('2026-07-21T00:00:00Z'),
                    },
                },
                { checks: { some: { checkedAt: { gte: new Date('2026-07-14T00:00:00Z') } } } },
            ],
        })
    })

    it('honours days and returns the aggregation, core split, games and last check', async () => {
        const { out, findMany, groupBy } = run(
            { days: 1 },
            [
                { id: 'a', body: 'try x', kind: 'try', planId: 'p1', checkResult: null, plan: { title: 'Half', isCore: true } },
                { id: 'b', body: 'ok', kind: 'worked', planId: 'p1', checkResult: null, plan: { title: 'Half', isCore: true } },
                { id: 'c', body: 'free', kind: null, planId: null, checkResult: null, plan: null },
            ],
            { id: 'a', checkResult: 'partly', checkedAt: new Date('2026-07-20T12:00:00Z') },
            [{ plan: { isCore: true } }, { plan: null }, { plan: { isCore: false } }],
            [
                {
                    id: 'g1',
                    body: 'Специфика: из халфа',
                    createdAt: new Date('2026-07-19T10:00:00Z'),
                    checkedAt: null,
                    plan: { title: 'Half' },
                    // The newest scored check only (the query's take: 1).
                    checks: [{ checkedAt: new Date('2026-07-20T11:00:00Z'), wins: 3, rounds: 5 }],
                },
            ],
            [{ entryId: 'g1', _sum: { wins: 4, rounds: 10 } }],
        )
        await expect(out).resolves.toEqual({
            days: 1,
            total: 3,
            counts: { worked: 1, mistake: 0, try: 1, game: 0, none: 1 },
            topPlans: [{ id: 'p1', title: 'Half', count: 2 }],
            openTries: [{ id: 'a', excerpt: 'try x', planTitle: 'Half' }],
            lastCheck: { entryId: 'a', result: 'partly', checkedAt: '2026-07-20T12:00:00.000Z' },
            core: { notes: 2, focuses: 1 },
            other: { notes: 1, focuses: 2 },
            games: [
                {
                    id: 'g1',
                    title: 'Специфика: из халфа',
                    planTitle: 'Half',
                    lastScore: { wins: 3, rounds: 5 },
                    winRate: 0.4,
                },
            ],
        })
        expect(groupBy.mock.calls[0][0].where).toEqual({
            entryId: { in: ['g1'] },
            rounds: { not: null },
        })
        expect(findMany.mock.calls[0][0].where.entryDate).toEqual({
            gte: new Date('2026-07-20T00:00:00Z'),
            lt: new Date('2026-07-21T00:00:00Z'),
        })
    })
})
