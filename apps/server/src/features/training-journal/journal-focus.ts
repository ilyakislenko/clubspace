import { PrismaService } from '../../infrastructure/prisma'
import { NotFoundError } from '../../shared/errors/shared.errors'
import { journalEntryInclude } from './schemas'

type Scope = { workspaceId: string; userId: string }

/**
 * The member's current focus: the note chosen most recently. A checked one
 * stays current (its result shows) until another note is chosen.
 */
export const findCurrentFocus = (prisma: PrismaService, scope: Scope) =>
    prisma.trainingJournalEntry.findFirst({
        where: {
            workspaceId: scope.workspaceId,
            userId: scope.userId,
            focusedAt: { not: null },
        },
        orderBy: [{ focusedAt: 'desc' }, { id: 'asc' }],
        include: journalEntryInclude,
    })

/** The caller's own entry in this club, or 404. */
export async function findOwnEntry(
    prisma: PrismaService,
    scope: Scope & { entryId: string },
): Promise<{ id: string; focusedAt: Date | null }> {
    const entry = await prisma.trainingJournalEntry.findFirst({
        where: {
            id: scope.entryId,
            workspaceId: scope.workspaceId,
            userId: scope.userId,
        },
        select: { id: true, focusedAt: true },
    })
    if (!entry) throw new NotFoundError({ message: 'Запись не найдена' })
    return entry
}
