import { z } from 'zod'

import { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError, NotFoundError } from '../../shared/errors/shared.errors'

// What a note is: «Сработало» / «Ошибка» / «Попробовать».
export const JOURNAL_KINDS = ['worked', 'mistake', 'try'] as const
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
    // Chosen as the focus for the next training; kept after the check.
    focusedAt: z.iso.datetime().nullable(),
    checkedAt: z.iso.datetime().nullable(),
    checkResult: JournalCheckResultSchema.nullable(),
    checkNote: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
})

export type JournalEntryDto = z.infer<typeof JournalEntrySchema>

/** What every read of an entry includes, for the plan and step titles. */
export const journalEntryInclude = {
    plan: { select: { title: true } },
    planItem: { select: { title: true } },
} as const

type EntryRow = {
    id: string
    entryDate: Date
    body: string
    kind: string | null
    planId: string | null
    planItemId: string | null
    focusedAt: Date | null
    checkedAt: Date | null
    checkResult: string | null
    checkNote: string | null
    createdAt: Date
    updatedAt: Date
    plan: { title: string } | null
    planItem: { title: string } | null
}

export const serializeEntry = (e: EntryRow): JournalEntryDto => ({
    id: e.id,
    entryDate: e.entryDate.toISOString().slice(0, 10),
    body: e.body,
    kind: (e.kind as JournalKind | null) ?? null,
    planId: e.planId,
    planTitle: e.plan?.title ?? null,
    planItemId: e.planItemId,
    planItemTitle: e.planItem?.title ?? null,
    focusedAt: e.focusedAt?.toISOString() ?? null,
    checkedAt: e.checkedAt?.toISOString() ?? null,
    checkResult:
        (e.checkResult as JournalEntryDto['checkResult'] | null) ?? null,
    checkNote: e.checkNote,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
})

/** The plan/step fields a create or an edit may send (null clears). */
export const JournalLinkFields = {
    kind: JournalKindSchema.nullable().optional(),
    planId: z.string().uuid().nullable().optional(),
    planItemId: z.string().uuid().nullable().optional(),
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
