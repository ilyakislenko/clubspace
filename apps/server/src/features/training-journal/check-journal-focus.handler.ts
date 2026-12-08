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

    // «Проверил?» after training: only the current, still unchecked focus.
    // The update is guarded on what was read, so a focus changed or checked
    // meanwhile (another device) is refused rather than overwritten.
    // focusedAt stays (history).
    async execute(f: CheckJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        const current = await findCurrentFocus(this.prisma, f)
        if (current?.id !== entry.id) {
            throw new ConflictError({ message: 'Эта запись сейчас не в фокусе' })
        }
        const { count } = await this.prisma.trainingJournalEntry.updateMany({
            where: { id: entry.id, focusedAt: entry.focusedAt, checkedAt: null },
            data: {
                checkedAt: new Date(),
                checkResult: f.payload.result,
                checkNote: f.payload.note?.trim() || null,
            },
        })
        if (count === 0) {
            throw new ConflictError({ message: 'Фокус уже проверен или изменён' })
        }
        const updated = await this.prisma.trainingJournalEntry.findFirstOrThrow({
            where: { id: entry.id },
            include: journalEntryInclude,
        })
        return serializeEntry(updated)
    }
}
