import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    CreateJournalEntryFeature,
    CreateJournalEntryFeatureResponse,
} from './create-journal-entry.feature'
import {
    assertGameFields,
    gameField,
    journalEntryInclude,
    resolveJournalLinks,
    serializeEntry,
} from './schemas'

@Feature(CreateJournalEntryFeature)
export class CreateJournalEntryHandler
    implements
        IFeatureHandler<
            CreateJournalEntryFeature,
            CreateJournalEntryFeatureResponse
        >
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(f: CreateJournalEntryFeature) {
        const kind = f.payload.kind ?? null
        const game = {
            gameStart: gameField(f.payload.gameStart),
            gameMyGoal: gameField(f.payload.gameMyGoal),
            gameTheirGoal: gameField(f.payload.gameTheirGoal),
        }
        assertGameFields(kind, game.gameStart, game.gameMyGoal)
        const links = await resolveJournalLinks(
            this.prisma,
            { userId: f.userId, workspaceId: f.workspaceId },
            {
                planId: f.payload.planId ?? null,
                planItemId: f.payload.planItemId ?? null,
            },
        )
        // Date-only column: anchor the chosen day (or today) at UTC midnight.
        const day = f.payload.entryDate ?? new Date().toISOString().slice(0, 10)
        const entry = await this.prisma.trainingJournalEntry.create({
            data: {
                workspaceId: f.workspaceId,
                userId: f.userId,
                entryDate: new Date(`${day}T00:00:00.000Z`),
                body: f.payload.body.trim(),
                kind,
                ...game,
                ...links,
            },
            include: journalEntryInclude,
        })
        // Just written: no checks yet, so no win rate.
        return serializeEntry(entry, null)
    }
}
