import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { ConflictError } from '../../shared/errors/shared.errors'
import {
    CheckJournalFocusFeature,
    CheckJournalFocusFeatureResponse,
} from './check-journal-focus.feature'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeEntry } from './schemas'

@Feature(CheckJournalFocusFeature)
export class CheckJournalFocusHandler
    implements
        IFeatureHandler<CheckJournalFocusFeature, CheckJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // «Проверил?» after training: only a focused, still unchecked note. The
    // update itself is guarded, so a focus dropped or checked meanwhile
    // (another device) is refused rather than overwritten. focusedAt stays.
    async execute(f: CheckJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        const { count } = await this.prisma.trainingJournalEntry.updateMany({
            where: { id: entry.id, focusedAt: { not: null }, checkedAt: null },
            data: {
                checkedAt: new Date(),
                checkResult: f.payload.result,
                checkNote: f.payload.note?.trim() || null,
            },
        })
        if (count === 0) {
            throw new ConflictError({ message: 'Эта запись не в фокусе или уже проверена' })
        }
        const updated = await this.prisma.trainingJournalEntry.findFirstOrThrow({
            where: { id: entry.id },
            include: journalEntryInclude,
        })
        return serializeEntry(updated)
    }
}
