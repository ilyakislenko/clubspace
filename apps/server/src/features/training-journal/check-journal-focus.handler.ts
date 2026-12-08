import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError, ConflictError } from '../../shared/errors/shared.errors'
import {
    CheckJournalFocusFeature,
    CheckJournalFocusFeatureResponse,
} from './check-journal-focus.feature'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeOne } from './schemas'
import { deriveCheckResult } from './training-journal-utils'

@Feature(CheckJournalFocusFeature)
export class CheckJournalFocusHandler
    implements
        IFeatureHandler<CheckJournalFocusFeature, CheckJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // «Проверил?» after training: only a focused, still unchecked note. The
    // update itself is guarded, so a focus dropped or checked meanwhile
    // (another device) is refused rather than overwritten. The note keeps the
    // latest check (focusedAt stays); the history row keeps every one, so a
    // game focused and played again adds to its score.
    async execute(f: CheckJournalFocusFeature) {
        const { wins, rounds, note } = f.payload
        const scored = wins !== undefined && rounds !== undefined
        const result = scored ? deriveCheckResult(wins, rounds) : f.payload.result
        if (!result) {
            throw new BadRequestError({ message: 'Нужен результат или счёт' })
        }
        const entry = await findOwnEntry(this.prisma, f)
        const checkedAt = new Date()
        const checkNote = note?.trim() || null
        await this.prisma.$transaction(async (tx) => {
            const { count } = await tx.trainingJournalEntry.updateMany({
                where: { id: entry.id, focusedAt: { not: null }, checkedAt: null },
                data: { checkedAt, checkResult: result, checkNote },
            })
            if (count === 0) {
                throw new ConflictError({ message: 'Эта запись не в фокусе или уже проверена' })
            }
            await tx.trainingJournalCheck.create({
                data: {
                    entryId: entry.id,
                    userId: f.userId,
                    workspaceId: f.workspaceId,
                    checkedAt,
                    result,
                    wins: scored ? wins : null,
                    rounds: scored ? rounds : null,
                    note: checkNote,
                },
            })
        })
        const updated = await this.prisma.trainingJournalEntry.findFirstOrThrow({
            where: { id: entry.id },
            include: journalEntryInclude,
        })
        return await serializeOne(this.prisma, updated)
    }
}
