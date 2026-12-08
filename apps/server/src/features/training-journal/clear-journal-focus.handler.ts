import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    ClearJournalFocusFeature,
    ClearJournalFocusFeatureResponse,
} from './clear-journal-focus.feature'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeEntry } from './schemas'

@Feature(ClearJournalFocusFeature)
export class ClearJournalFocusHandler
    implements
        IFeatureHandler<ClearJournalFocusFeature, ClearJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // «Снять фокус»: no focus until the member picks another note. Earlier
    // (checked) focuses lose their focusedAt too, so none of them comes back
    // as the current one; their check results stay.
    async execute(f: ClearJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        if (entry.focusedAt) {
            await this.prisma.trainingJournalEntry.updateMany({
                where: {
                    workspaceId: f.workspaceId,
                    userId: f.userId,
                    focusedAt: { not: null, lte: entry.focusedAt },
                },
                data: { focusedAt: null },
            })
        }
        const updated = await this.prisma.trainingJournalEntry.findFirstOrThrow({
            where: { id: entry.id },
            include: journalEntryInclude,
        })
        return serializeEntry(updated)
    }
}
