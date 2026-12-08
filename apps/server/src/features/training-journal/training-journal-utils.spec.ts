import {
    deriveCheckResult,
    excerpt,
    splitCore,
    summarizeGames,
    summarizeJournal,
    winRate,
    type GameRow,
    type SummaryRow,
} from './training-journal-utils'

const r = (id: string, over: Partial<SummaryRow> = {}): SummaryRow => ({
    id,
    body: `note ${id}`,
    kind: null,
    planId: null,
    planTitle: null,
    checkResult: null,
    ...over,
})

describe('summarizeJournal', () => {
    it('is empty for no notes', () => {
        expect(summarizeJournal([], null)).toEqual({
            total: 0,
            counts: { worked: 0, mistake: 0, try: 0, game: 0, none: 0 },
            topPlans: [],
            openTries: [],
            lastCheck: null,
        })
    })

    it('counts every note once by its type; untyped and unknown go to none', () => {
        const out = summarizeJournal(
            [
                r('a', { kind: 'worked' }),
                r('b', { kind: 'worked' }),
                r('c', { kind: 'mistake' }),
                r('d', { kind: 'try' }),
                r('g', { kind: 'game' }),
                r('e'),
                r('f', { kind: 'legacy' }),
            ],
            null,
        )
        expect(out.total).toBe(7)
        expect(out.counts).toEqual({ worked: 2, mistake: 1, try: 1, game: 1, none: 2 })
    })

    it('ranks plans by notes, ties by title then id, at most 5', () => {
        const on = (id: string, planId: string, planTitle: string) =>
            r(id, { planId, planTitle })
        const out = summarizeJournal(
            [
                on('1', 'pb', 'Б'),
                on('2', 'pa', 'А'),
                on('3', 'pb', 'Б'),
                on('4', 'pc', 'В'),
                on('5', 'pd', 'Г'),
                on('6', 'pe', 'Д'),
                on('7', 'pf', 'Е'),
                on('8', 'pa2', 'А'),
                r('9'),
            ],
            null,
        )
        expect(out.topPlans).toEqual([
            { id: 'pb', title: 'Б', count: 2 },
            { id: 'pa', title: 'А', count: 1 },
            { id: 'pa2', title: 'А', count: 1 },
            { id: 'pc', title: 'В', count: 1 },
            { id: 'pd', title: 'Г', count: 1 },
        ])
    })

    it('lists «Попробовать» not checked «Да», newest first, at most 5', () => {
        const tries = ['t1', 't2', 't3', 't4', 't5', 't6'].map((id) =>
            r(id, { kind: 'try', planTitle: id === 't1' ? 'Half' : null }),
        )
        const out = summarizeJournal(
            [
                r('done', { kind: 'try', checkResult: 'yes' }),
                r('partly', { kind: 'try', checkResult: 'partly' }),
                r('worked', { kind: 'worked' }),
                ...tries,
            ],
            null,
        )
        expect(out.openTries.map((t) => t.id)).toEqual(['partly', 't1', 't2', 't3', 't4'])
        expect(out.openTries[1]).toEqual({ id: 't1', excerpt: 'note t1', planTitle: 'Half' })
    })

    it('passes the last check through', () => {
        const check = { entryId: 'a', result: 'no' as const, checkedAt: '2026-07-20T10:00:00.000Z' }
        expect(summarizeJournal([r('a')], check).lastCheck).toBe(check)
    })
})

describe('excerpt', () => {
    it('keeps a short note on one line', () => {
        expect(excerpt('  first\n\nsecond   line ')).toBe('first second line')
    })

    it('cuts a long note to 120 characters with «…»', () => {
        const out = excerpt('а'.repeat(200))
        expect(out).toHaveLength(120)
        expect(out.endsWith('…')).toBe(true)
        expect(excerpt('б'.repeat(120))).toBe('б'.repeat(120))
    })
})

describe('winRate', () => {
    it('sums rounds won over rounds played across scored checks only', () => {
        expect(
            winRate([
                { wins: 3, rounds: 5 },
                { wins: 1, rounds: 5 },
                { wins: null, rounds: null },
            ]),
        ).toBe(0.4)
    })

    it('is null with no scored check', () => {
        expect(winRate([])).toBeNull()
        expect(winRate([{ wins: null, rounds: null }])).toBeNull()
    })
})

describe('deriveCheckResult', () => {
    it.each([
        [2, 3, 'yes'],
        [10, 15, 'yes'],
        [5, 5, 'yes'],
        [1, 3, 'partly'],
        [3, 5, 'partly'],
        [6, 10, 'partly'],
        [1, 4, 'no'],
        [0, 1, 'no'],
    ])('%i of %i → %s (exact thirds count up)', (wins, rounds, result) => {
        expect(deriveCheckResult(wins, rounds)).toBe(result)
    })
})

describe('splitCore', () => {
    it('counts notes and focuses about core plans apart from the rest', () => {
        expect(
            splitCore(
                [{ planIsCore: true }, { planIsCore: false }, { planIsCore: true }],
                [{ planIsCore: false }],
            ),
        ).toEqual({ core: { notes: 2, focuses: 0 }, other: { notes: 1, focuses: 1 } })
    })
})

describe('summarizeGames', () => {
    const day = (d: number, h = 12) => new Date(Date.UTC(2026, 6, d, h))
    const g = (id: string, createdAt: Date, checks: GameRow['checks'] = []): GameRow => ({
        id,
        body: `Специфика ${id}`,
        planTitle: null,
        createdAt,
        checks,
    })

    it('orders by the latest check, else when written, at most 5', () => {
        const out = summarizeGames([
            g('old-played', day(1), [{ checkedAt: day(19), wins: 1, rounds: 2 }]),
            g('new', day(18)),
            g('a', day(2)),
            g('b', day(3)),
            g('c', day(4)),
            g('d', day(5)),
        ])
        expect(out.map((x) => x.id)).toEqual(['old-played', 'new', 'd', 'c', 'b'])
    })

    it('reports the last scored check and the rate over all of them', () => {
        const [out] = summarizeGames([
            g('x', day(1), [
                { checkedAt: day(5), wins: null, rounds: null },
                { checkedAt: day(4), wins: 2, rounds: 4 },
                { checkedAt: day(3), wins: 4, rounds: 4 },
            ]),
        ])
        expect(out).toEqual({
            id: 'x',
            title: 'Специфика x',
            planTitle: null,
            lastScore: { wins: 2, rounds: 4 },
            winRate: 0.75,
        })
    })

    it('has no score for a game never played', () => {
        expect(summarizeGames([g('x', day(1))])[0]).toMatchObject({ lastScore: null, winRate: null })
    })
})
