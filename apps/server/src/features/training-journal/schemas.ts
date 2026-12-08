import { z } from 'zod'

import { Prisma, PrismaService } from '../../infrastructure/prisma'
import { BadRequestError, NotFoundError } from '../../shared/errors/shared.errors'
import { RECENT_CHECKS } from './training-journal-utils'

// What a note is: «Сработало» / «Ошибка» / «Попробовать» / «Специфика» (a
// positional game: a start, my goal, their goal, played for a score).
export const JOURNAL_KINDS = ['worked', 'mistake', 'try', 'game'] as const
export const JournalKindSchema = z.enum(JOURNAL_KINDS)
export type JournalKind = z.infer<typeof JournalKindSchema>

// How the focus went after training: «Да» / «Частично» / «Нет».
export const JournalCheckResultSchema = z.enum(['yes', 'partly', 'no'])
export type JournalCheckResult = z.infer<typeof JournalCheckResultSchema>

export const JournalEntrySchema = z.object({
    id: z.string().uuid(),
    entryDate: z.string(), // yyyy-mm-dd
    body: z.string(),
    // null = untyped.
    kind: JournalKindSchema.nullable(),
    // The member's own plan (position) and step the note is about.
    planId: z.string().uuid().nullable(),
    planTitle: z.string().nullable(),
    planItemId: z.string().uuid().nullable(),
    planItemTitle: z.string().nullable(),
    // A «Специфика»: where it starts, my goal, the partner's goal.
    gameStart: z.string().nullable(),
    gameMyGoal: z.string().nullable(),
    gameTheirGoal: z.string().nullable(),
    // Chosen as the focus for the next training; kept after the check.
    focusedAt: z.iso.datetime().nullable(),
    checkedAt: z.iso.datetime().nullable(),
    checkResult: JournalCheckResultSchema.nullable(),
    checkNote: z.string().nullable(),
    // The latest checks, newest first (at most 10); a game's carry its score.
    checks: z.array(
        z.object({
            checkedAt: z.iso.datetime(),
            result: JournalCheckResultSchema,
            wins: z.number().int().nullable(),
            rounds: z.number().int().nullable(),
        }),
    ),
    // Rounds won of rounds played over every scored check (0..1); null = none.
    winRate: z.number().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
})

export type JournalEntryDto = z.infer<typeof JournalEntrySchema>

/** What every read of an entry includes: plan and step titles, the latest checks. */
export const journalEntryInclude = {
    plan: { select: { title: true } },
    planItem: { select: { title: true } },
    checks: {
        orderBy: [{ checkedAt: 'desc' }, { id: 'asc' }],
        take: RECENT_CHECKS,
        select: { checkedAt: true, result: true, wins: true, rounds: true },
    },
} satisfies Prisma.TrainingJournalEntryInclude

type EntryRow = {
    id: string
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
    plan: { title: string } | null
    planItem: { title: string } | null
    checks: { checkedAt: Date; result: string; wins: number | null; rounds: number | null }[]
}

/** One entry; `winRate` comes from `loadWinRates` (every check, not just these). */
export const serializeEntry = (e: EntryRow, winRate: number | null): JournalEntryDto => ({
    id: e.id,
    entryDate: e.entryDate.toISOString().slice(0, 10),
    body: e.body,
    kind: (e.kind as JournalKind | null) ?? null,
    planId: e.planId,
    planTitle: e.plan?.title ?? null,
    planItemId: e.planItemId,
    planItemTitle: e.planItem?.title ?? null,
    gameStart: e.gameStart,
    gameMyGoal: e.gameMyGoal,
    gameTheirGoal: e.gameTheirGoal,
    focusedAt: e.focusedAt?.toISOString() ?? null,
    checkedAt: e.checkedAt?.toISOString() ?? null,
    checkResult:
        (e.checkResult as JournalEntryDto['checkResult'] | null) ?? null,
    checkNote: e.checkNote,
    checks: e.checks.map((c) => ({
        checkedAt: c.checkedAt.toISOString(),
        result: c.result as JournalCheckResult,
        wins: c.wins,
        rounds: c.rounds,
    })),
    winRate,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
})

/**
 * Rounds won of rounds played over every scored check of these entries, by
 * entry (0..1); an entry never scored is absent. One grouped query.
 */
export async function loadWinRates(
    prisma: PrismaService,
    entryIds: readonly string[],
): Promise<Map<string, number>> {
    if (entryIds.length === 0) return new Map()
    const sums = await prisma.trainingJournalCheck.groupBy({
        by: ['entryId'],
        where: { entryId: { in: [...entryIds] }, rounds: { not: null } },
        _sum: { wins: true, rounds: true },
    })
    return new Map(
        sums.flatMap((s) =>
            s._sum.rounds ? [[s.entryId, (s._sum.wins ?? 0) / s._sum.rounds] as const] : [],
        ),
    )
}

/** Entries with their win rates (one grouped query for all of them). */
export async function serializeEntries(
    prisma: PrismaService,
    rows: readonly EntryRow[],
): Promise<JournalEntryDto[]> {
    const rates = await loadWinRates(
        prisma,
        rows.map((r) => r.id),
    )
    return rows.map((r) => serializeEntry(r, rates.get(r.id) ?? null))
}

/** One entry with its win rate. */
export async function serializeOne(
    prisma: PrismaService,
    row: EntryRow,
): Promise<JournalEntryDto> {
    const rates = await loadWinRates(prisma, [row.id])
    return serializeEntry(row, rates.get(row.id) ?? null)
}

/** The plan/step fields a create or an edit may send (null clears). */
export const JournalLinkFields = {
    kind: JournalKindSchema.nullable().optional(),
    planId: z.string().uuid().nullable().optional(),
    planItemId: z.string().uuid().nullable().optional(),
}

const GameFieldSchema = z.string().trim().max(200).nullable().optional()
/** A «Специфика»'s fields (empty or null clears). */
export const JournalGameFields = {
    gameStart: GameFieldSchema,
    gameMyGoal: GameFieldSchema,
    gameTheirGoal: GameFieldSchema,
}

/** A game field as stored: trimmed, empty = null. */
export const gameField = (value: string | null | undefined): string | null =>
    value?.trim() || null

/** A «Специфика» needs where it starts and what the member plays for. */
export function assertGameFields(
    kind: string | null,
    gameStart: string | null,
    gameMyGoal: string | null,
): void {
    if (kind === 'game' && (!gameStart || !gameMyGoal)) {
        throw new BadRequestError({ message: 'Для специфики нужны старт и моя цель' })
    }
}

/**
 * The plan and step a note will point to, after checking they are the
 * caller's own in this club. A step sets its plan: without `planId` the plan
 * is taken from the step; a different `planId` is refused. Someone else's
 * plan or step is indistinguishable from a missing one.
 */
export async function resolveJournalLinks(
    prisma: PrismaService,
    scope: { userId: string; workspaceId: string },
    links: { planId: string | null; planItemId: string | null },
): Promise<{ planId: string | null; planItemId: string | null }> {
    if (links.planItemId) {
        const item = await prisma.studyPlanItem.findFirst({
            where: {
                id: links.planItemId,
                plan: { userId: scope.userId, workspaceId: scope.workspaceId },
            },
            select: { planId: true },
        })
        if (!item) throw new NotFoundError({ message: 'Шаг плана не найден' })
        if (links.planId && links.planId !== item.planId) {
            throw new BadRequestError({ message: 'Шаг не из этого плана' })
        }
        return { planId: item.planId, planItemId: links.planItemId }
    }
    if (links.planId) {
        const plan = await prisma.studyPlan.findFirst({
            where: {
                id: links.planId,
                userId: scope.userId,
                workspaceId: scope.workspaceId,
            },
            select: { id: true },
        })
        if (!plan) throw new NotFoundError({ message: 'План не найден' })
    }
    return { planId: links.planId, planItemId: null }
}
