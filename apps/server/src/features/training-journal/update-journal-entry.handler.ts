import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { NotFoundError } from '../../shared/errors/shared.errors'
import {
    assertGameFields,
    gameField,
    journalEntryInclude,
    resolveJournalLinks,
    serializeOne,
} from './schemas'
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
        const { body, kind, planId, planItemId, gameStart, gameMyGoal, gameTheirGoal } = f.payload
        // Scoped like the delete: only the caller's own entry in this club.
        const current = await this.prisma.trainingJournalEntry.findFirst({
            where: { id: f.entryId, workspaceId: f.workspaceId, userId: f.userId },
            select: {
                id: true,
                planId: true,
                planItemId: true,
                kind: true,
                gameStart: true,
                gameMyGoal: true,
            },
        })
        if (!current) {
            throw new NotFoundError({ message: 'Запись не найдена' })
        }
        // The game fields sent (empty clears); leaving «Специфика» clears all
        // three. A «Специфика» after the edit still needs its start and goal.
        const leavesGame = kind !== undefined && kind !== 'game'
        const game = leavesGame
            ? { gameStart: null, gameMyGoal: null, gameTheirGoal: null }
            : {
                  ...(gameStart !== undefined ? { gameStart: gameField(gameStart) } : {}),
                  ...(gameMyGoal !== undefined ? { gameMyGoal: gameField(gameMyGoal) } : {}),
                  ...(gameTheirGoal !== undefined
                      ? { gameTheirGoal: gameField(gameTheirGoal) }
                      : {}),
              }
        assertGameFields(
            kind !== undefined ? kind : current.kind,
            game.gameStart !== undefined ? game.gameStart : current.gameStart,
            game.gameMyGoal !== undefined ? game.gameMyGoal : current.gameMyGoal,
        )
        const touchesLinks = planId !== undefined || planItemId !== undefined
        // A step alone takes its plan; a new plan without a step drops a step
        // of the old plan (the same plan keeps it); clearing the step alone
        // keeps the plan.
        const links = touchesLinks
            ? await resolveJournalLinks(
                  this.prisma,
                  { userId: f.userId, workspaceId: f.workspaceId },
                  {
                      planId:
                          planId !== undefined
                              ? planId
                              : planItemId
                                ? null
                                : current.planId,
                      planItemId:
                          planItemId !== undefined
                              ? planItemId
                              : planId === undefined || planId === current.planId
                                ? current.planItemId
                                : null,
                  },
              )
            : null
        const entry = await this.prisma.trainingJournalEntry.update({
            where: { id: current.id },
            data: {
                ...(body !== undefined ? { body: body.trim() } : {}),
                ...(kind !== undefined ? { kind } : {}),
                ...game,
                ...(links ?? {}),
            },
            include: journalEntryInclude,
        })
        return await serializeOne(this.prisma, entry)
    }
}
