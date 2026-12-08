import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeEntry } from './schemas'
import {
    SetJournalFocusFeature,
    SetJournalFocusFeatureResponse,
} from './set-journal-focus.feature'

@Feature(SetJournalFocusFeature)
export class SetJournalFocusHandler
    implements IFeatureHandler<SetJournalFocusFeature, SetJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // The one focus for the next training: this note, unchecked; any other
    // unchecked focus is dropped. Checked ones keep their focusedAt (history).
    async execute(f: SetJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        const [, updated] = await this.prisma.$transaction([
            this.prisma.trainingJournalEntry.updateMany({
                where: {
                    workspaceId: f.workspaceId,
                    userId: f.userId,
                    id: { not: entry.id },
                    focusedAt: { not: null },
                    checkedAt: null,
                },
                data: { focusedAt: null },
            }),
            this.prisma.trainingJournalEntry.update({
                where: { id: entry.id },
                data: {
                    focusedAt: new Date(),
                    checkedAt: null,
                    checkResult: null,
                    checkNote: null,
                },
                include: journalEntryInclude,
            }),
        ])
        return serializeEntry(updated)
    }
}
