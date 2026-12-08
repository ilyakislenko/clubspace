import { z } from 'zod'

import { JournalCheckResultSchema, JournalEntrySchema } from './schemas'

export const MAX_GAME_ROUNDS = 50

// Either the answer («Да» / «Частично» / «Нет») or a score (rounds won of
// rounds played, the answer derived from it), plus an optional note.
export const CheckJournalFocusInputSchema = z
    .object({
        result: JournalCheckResultSchema.optional(),
        rounds: z.number().int().min(1).max(MAX_GAME_ROUNDS).optional(),
        wins: z.number().int().min(0).max(MAX_GAME_ROUNDS).optional(),
        note: z.string().trim().max(2000).optional(),
    })
    .superRefine((p, ctx) => {
        const scored = p.wins !== undefined || p.rounds !== undefined
        if (!scored) {
            if (p.result === undefined) {
                ctx.addIssue({ code: 'custom', message: 'Нужен результат или счёт' })
            }
            return
        }
        if (p.result !== undefined) {
            ctx.addIssue({ code: 'custom', message: 'Либо результат, либо счёт' })
        }
        if (p.wins === undefined || p.rounds === undefined) {
            ctx.addIssue({ code: 'custom', message: 'Нужны и раунды, и победы' })
        } else if (p.wins > p.rounds) {
            ctx.addIssue({
                code: 'custom',
                path: ['wins'],
                message: 'Побед не может быть больше раундов',
            })
        }
    })

export const CheckJournalFocusOutputSchema = JournalEntrySchema

export class CheckJournalFocusFeature {
    constructor(
        readonly payload: z.infer<typeof CheckJournalFocusInputSchema>,
        readonly workspaceId: string,
        readonly userId: string,
        readonly entryId: string,
    ) {}
}

export type CheckJournalFocusFeatureResponse = z.infer<
    typeof CheckJournalFocusOutputSchema
>
