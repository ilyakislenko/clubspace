import type { JournalCheckResult } from "../../shared/api/journal"

// A «Специфика» (positional game): played in rounds, the score is rounds won
// of rounds played. The server derives the answer the same way
// (training-journal-utils.ts `deriveCheckResult`).

export const MAX_GAME_ROUNDS = 50
export const DEFAULT_GAME_ROUNDS = 5

export type GameScore = { wins: number; rounds: number }

/** «3/5». */
export const formatScore = (score: GameScore): string => `${score.wins}/${score.rounds}`

/** A win rate (0..1) as «60%», rounded to whole percent. */
export const formatWinRate = (rate: number): string => `${Math.round(rate * 100)}%`

/**
 * A score's answer: two thirds of the rounds or more = «Да», a third or more
 * = «Частично», less = «Нет» (exact thirds count up).
 */
export const deriveCheckResult = (wins: number, rounds: number): JournalCheckResult =>
  3 * wins >= 2 * rounds ? "yes" : 3 * wins >= rounds ? "partly" : "no"

type ScoredCheck = { wins: number | null; rounds: number | null }

/** The newest scored check's score (checks come newest first); null = never scored. */
export const lastScore = (checks: readonly ScoredCheck[]): GameScore | null => {
  const scored = checks.find(
    (c): c is GameScore => c.wins !== null && c.rounds !== null,
  )
  return scored ? { wins: scored.wins, rounds: scored.rounds } : null
}

/** A game's score line: «Последний счёт 3/5 · 60%»; null before the first score. */
export const gameScoreLine = (
  checks: readonly ScoredCheck[],
  winRate: number | null,
): string | null => {
  const score = lastScore(checks)
  if (!score) return null
  return winRate === null
    ? `Последний счёт ${formatScore(score)}`
    : `Последний счёт ${formatScore(score)} · ${formatWinRate(winRate)}`
}

/** A game's setup on one line: «Старт: … · Моя цель: … · Его цель: …». */
export const gameSetupLine = (game: {
  gameStart: string | null
  gameMyGoal: string | null
  gameTheirGoal: string | null
}): string | null => {
  const parts = [
    game.gameStart ? `Старт: ${game.gameStart}` : null,
    game.gameMyGoal ? `Моя цель: ${game.gameMyGoal}` : null,
    game.gameTheirGoal ? `Его цель: ${game.gameTheirGoal}` : null,
  ].filter((p): p is string => p !== null)
  return parts.length > 0 ? parts.join(" · ") : null
}

/** A stepper's next value within 0..max (rounds: 1..MAX). */
export const clampScore = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))
