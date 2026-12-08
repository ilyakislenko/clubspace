import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    ClearJournalFocusFeature,
    ClearJournalFocusFeatureResponse,
} from './clear-journal-focus.feature'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeOne } from './schemas'

@Feature(ClearJournalFocusFeature)
export class ClearJournalFocusHandler
    implements
        IFeatureHandler<ClearJournalFocusFeature, ClearJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // «Снять фокус»: this note only; the other focuses stay. Its check result
    // (if any) stays.
    async execute(f: ClearJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        const updated = await this.prisma.trainingJournalEntry.update({
            where: { id: entry.id },
            data: { focusedAt: null },
            include: journalEntryInclude,
        })
        return await serializeOne(this.prisma, updated)
    }
}
