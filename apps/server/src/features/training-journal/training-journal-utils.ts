import type { JournalCheckResult, JournalKind } from './schemas'

export const SUMMARY_TOP_PLANS = 5
export const SUMMARY_OPEN_TRIES = 5
export const EXCERPT_LENGTH = 120

export type SummaryRow = {
    id: string
    body: string
    kind: string | null
    planId: string | null
    planTitle: string | null
    checkResult: string | null
}

export type JournalSummary = {
    total: number
    counts: Record<JournalKind | 'none', number>
    topPlans: { id: string; title: string; count: number }[]
    openTries: { id: string; excerpt: string; planTitle: string | null }[]
    lastCheck: { entryId: string; result: JournalCheckResult; checkedAt: string } | null
}

/** The body on one line, cut to `max` characters with «…». */
export const excerpt = (body: string, max = EXCERPT_LENGTH): string => {
    const line = body.replace(/\s+/g, ' ').trim()
    return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`
}

/**
 * The week (or any window) of notes at a glance: how many of each type, the
 * plans written about most (ties: title, then id), and the «Попробовать» not
 * yet checked «Да», newest first. `rows` come newest first.
 */
export function summarizeJournal(
    rows: readonly SummaryRow[],
    lastCheck: JournalSummary['lastCheck'],
): JournalSummary {
    const counts: JournalSummary['counts'] = { worked: 0, mistake: 0, try: 0, none: 0 }
    const plans = new Map<string, { id: string; title: string; count: number }>()
    for (const row of rows) {
        const kind = row.kind === 'worked' || row.kind === 'mistake' || row.kind === 'try'
            ? row.kind
            : 'none'
        counts[kind] += 1
        if (row.planId && row.planTitle !== null) {
            const plan = plans.get(row.planId) ?? { id: row.planId, title: row.planTitle, count: 0 }
            plan.count += 1
            plans.set(row.planId, plan)
        }
    }
    const topPlans = [...plans.values()]
        .sort(
            (a, b) =>
                b.count - a.count ||
                a.title.localeCompare(b.title, 'ru') ||
                a.id.localeCompare(b.id),
        )
        .slice(0, SUMMARY_TOP_PLANS)
    const openTries = rows
        .filter((row) => row.kind === 'try' && row.checkResult !== 'yes')
        .slice(0, SUMMARY_OPEN_TRIES)
        .map((row) => ({ id: row.id, excerpt: excerpt(row.body), planTitle: row.planTitle }))
    return { total: rows.length, counts, topPlans, openTries, lastCheck }
}
