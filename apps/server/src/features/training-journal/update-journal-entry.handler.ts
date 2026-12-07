import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { NotFoundError } from '../../shared/errors/shared.errors'
import { serializeEntry } from './schemas'
import {
    UpdateJournalEntryFeature,
    UpdateJournalEntryFeatureResponse,
} from './update-journal-entry.feature'

@Feature(UpdateJournalEntryFeature)
export class UpdateJournalEntryHandler
    implements
        IFeatureHandler<
            UpdateJournalEntryFeature,
            UpdateJournalEntryFeatureResponse
        >
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(f: UpdateJournalEntryFeature) {
        // Scoped like the delete: only the caller's own entry in this club.
        const where = { id: f.entryId, workspaceId: f.workspaceId, userId: f.userId }
        const { count } = await this.prisma.trainingJournalEntry.updateMany({
            where,
            data: { body: f.payload.body.trim() },
        })
        if (count === 0) {
            throw new NotFoundError({ message: 'Запись не найдена' })
        }
        const entry = await this.prisma.trainingJournalEntry.findFirstOrThrow({ where })
        return serializeEntry(entry)
    }
}
