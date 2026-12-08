import type { JournalCheckResult, JournalKind } from './schemas'

export const SUMMARY_TOP_PLANS = 5
export const SUMMARY_OPEN_TRIES = 5
export const SUMMARY_GAMES = 5
export const EXCERPT_LENGTH = 120
export const GAME_TITLE_LENGTH = 60
// Checks an entry carries in its DTO, newest first.
export const RECENT_CHECKS = 10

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

const isKind = (kind: string | null): kind is JournalKind =>
    kind === 'worked' || kind === 'mistake' || kind === 'try' || kind === 'game'

/**
 * The week (or any window) of notes at a glance: how many of each type, the
 * plans written about most (ties: title, then id), and the «Попробовать» not
 * yet checked «Да», newest first. `rows` come newest first.
 */
export function summarizeJournal(
    rows: readonly SummaryRow[],
    lastCheck: JournalSummary['lastCheck'],
): JournalSummary {
    const counts: JournalSummary['counts'] = { worked: 0, mistake: 0, try: 0, game: 0, none: 0 }
    const plans = new Map<string, { id: string; title: string; count: number }>()
    for (const row of rows) {
        counts[isKind(row.kind) ? row.kind : 'none'] += 1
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

type ScoredCheck = { wins: number | null; rounds: number | null }

/** Rounds won of rounds played over every scored check (0..1); null = none. */
export const winRate = (checks: readonly ScoredCheck[]): number | null => {
    let wins = 0
    let rounds = 0
    for (const c of checks) {
        if (c.rounds === null || c.wins === null) continue
        wins += c.wins
        rounds += c.rounds
    }
    return rounds > 0 ? wins / rounds : null
}

/**
 * A score's verdict: two thirds of the rounds or more = «Да», a third or more
 * = «Частично», less = «Нет». Integer arithmetic, so 2/3 is exactly «Да».
 */
export const deriveCheckResult = (wins: number, rounds: number): JournalCheckResult =>
    3 * wins >= 2 * rounds ? 'yes' : 3 * wins >= rounds ? 'partly' : 'no'

export type CoreSplit = {
    core: { notes: number; focuses: number }
    other: { notes: number; focuses: number }
}

/**
 * Notes and focuses about «Основа» plans vs everything else (other plans or
 * none). `notes`: the window's notes; `focuses`: the notes made a focus in
 * the window.
 */
export const splitCore = (
    notes: readonly { planIsCore: boolean }[],
    focuses: readonly { planIsCore: boolean }[],
): CoreSplit => ({
    core: {
        notes: notes.filter((n) => n.planIsCore).length,
        focuses: focuses.filter((f) => f.planIsCore).length,
    },
    other: {
        notes: notes.filter((n) => !n.planIsCore).length,
        focuses: focuses.filter((f) => !f.planIsCore).length,
    },
})

export type GameRow = {
    id: string
    body: string
    planTitle: string | null
    createdAt: Date
    // Newest first.
    checks: readonly (ScoredCheck & { checkedAt: Date })[]
}

export type GameSummary = {
    id: string
    title: string
    planTitle: string | null
    lastScore: { wins: number; rounds: number } | null
    winRate: number | null
}

/**
 * The «Специфики» played or written lately, most recent activity first (the
 * latest check, else when it was written; ties by id), at most 5: each with
 * its last score and win rate.
 */
export const summarizeGames = (games: readonly GameRow[]): GameSummary[] =>
    games
        .map((g) => ({
            game: g,
            activity: Math.max(g.createdAt.getTime(), g.checks[0]?.checkedAt.getTime() ?? 0),
        }))
        .sort((a, b) => b.activity - a.activity || a.game.id.localeCompare(b.game.id))
        .slice(0, SUMMARY_GAMES)
        .map(({ game }) => {
            const scored = game.checks.find(
                (c): c is { checkedAt: Date; wins: number; rounds: number } =>
                    c.rounds !== null && c.wins !== null,
            )
            return {
                id: game.id,
                title: excerpt(game.body, GAME_TITLE_LENGTH),
                planTitle: game.planTitle,
                lastScore: scored ? { wins: scored.wins, rounds: scored.rounds } : null,
                winRate: winRate(game.checks),
            }
        })
