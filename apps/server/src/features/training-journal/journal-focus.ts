import { PrismaService } from '../../infrastructure/prisma'
import { NotFoundError } from '../../shared/errors/shared.errors'
import { journalEntryInclude } from './schemas'

type Scope = { workspaceId: string; userId: string }

// A checked focus keeps showing its answer this long after the check.
export const CHECKED_FOCUS_SHOWN_MS = 24 * 60 * 60 * 1000

/**
 * The member's focuses, newest first: every unchecked one, and the checked
 * ones checked within the last day (their answer still shows).
 */
export const findFocuses = (
    prisma: PrismaService,
    scope: Scope,
    now: Date,
    // Only the focuses about this plan.
    planId?: string,
) =>
    prisma.trainingJournalEntry.findMany({
        where: {
            workspaceId: scope.workspaceId,
            userId: scope.userId,
            ...(planId ? { planId } : {}),
            focusedAt: { not: null },
            OR: [
                { checkedAt: null },
                { checkedAt: { gte: new Date(now.getTime() - CHECKED_FOCUS_SHOWN_MS) } },
            ],
        },
        orderBy: [{ focusedAt: 'desc' }, { id: 'asc' }],
        include: journalEntryInclude,
    })

/** The caller's own entry in this club, or 404. */
export async function findOwnEntry(
    prisma: PrismaService,
    scope: Scope & { entryId: string },
): Promise<{ id: string; focusedAt: Date | null; checkedAt: Date | null }> {
    const entry = await prisma.trainingJournalEntry.findFirst({
        where: {
            id: scope.entryId,
            workspaceId: scope.workspaceId,
            userId: scope.userId,
        },
        select: { id: true, focusedAt: true, checkedAt: true },
    })
    if (!entry) throw new NotFoundError({ message: 'Запись не найдена' })
    return entry
}
