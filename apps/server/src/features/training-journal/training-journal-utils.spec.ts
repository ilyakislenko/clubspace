import { excerpt, summarizeJournal, type SummaryRow } from './training-journal-utils'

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
            counts: { worked: 0, mistake: 0, try: 0, none: 0 },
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
                r('e'),
                r('f', { kind: 'legacy' }),
            ],
            null,
        )
        expect(out.total).toBe(6)
        expect(out.counts).toEqual({ worked: 2, mistake: 1, try: 1, none: 2 })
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
