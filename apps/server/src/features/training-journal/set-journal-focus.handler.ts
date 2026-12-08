import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeOne } from './schemas'
import {
    SetJournalFocusFeature,
    SetJournalFocusFeatureResponse,
} from './set-journal-focus.feature'

@Feature(SetJournalFocusFeature)
export class SetJournalFocusHandler
    implements IFeatureHandler<SetJournalFocusFeature, SetJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // Adds this note to the focuses for the next training; the others stay.
    // Already an unchecked focus: returned as is. A checked one starts over
    // (check cleared, focusedAt now).
    async execute(f: SetJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        if (entry.focusedAt && !entry.checkedAt) {
            const same = await this.prisma.trainingJournalEntry.findFirstOrThrow({
                where: { id: entry.id },
                include: journalEntryInclude,
            })
            return await serializeOne(this.prisma, same)
        }
        const updated = await this.prisma.trainingJournalEntry.update({
            where: { id: entry.id },
            data: {
                focusedAt: new Date(),
                checkedAt: null,
                checkResult: null,
                checkNote: null,
            },
            include: journalEntryInclude,
        })
        return await serializeOne(this.prisma, updated)
    }
}
