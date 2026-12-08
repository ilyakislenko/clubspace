import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { ConflictError } from '../../shared/errors/shared.errors'
import {
    CheckJournalFocusFeature,
    CheckJournalFocusFeatureResponse,
} from './check-journal-focus.feature'
import { findCurrentFocus, findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeEntry } from './schemas'

@Feature(CheckJournalFocusFeature)
export class CheckJournalFocusHandler
    implements
        IFeatureHandler<CheckJournalFocusFeature, CheckJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // «Проверил?» after training: only the current focus; checking again
    // replaces the answer. focusedAt stays (history).
    async execute(f: CheckJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        const current = await findCurrentFocus(this.prisma, f)
        if (current?.id !== entry.id) {
            throw new ConflictError({ message: 'Эта запись сейчас не в фокусе' })
        }
        const updated = await this.prisma.trainingJournalEntry.update({
            where: { id: entry.id },
            data: {
                checkedAt: new Date(),
                checkResult: f.payload.result,
                checkNote: f.payload.note?.trim() || null,
            },
            include: journalEntryInclude,
        })
        return serializeEntry(updated)
    }
}
