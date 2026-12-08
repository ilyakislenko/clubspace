import { z } from 'zod'

import { JournalCheckResultSchema } from './schemas'

export const GetJournalSummaryInputSchema = z.object({
    // The last N training days, today included.
    days: z.coerce.number().int().min(1).max(90).optional(),
})

export const GetJournalSummaryOutputSchema = z.object({
    days: z.number().int(),
    // Notes in the window; 0 = nothing to show.
    total: z.number().int(),
    counts: z.object({
        worked: z.number().int(),
        mistake: z.number().int(),
        try: z.number().int(),
        game: z.number().int(),
        // Untyped notes.
        none: z.number().int(),
    }),
    // The plans written about most, at most 5.
    topPlans: z.array(
        z.object({ id: z.string().uuid(), title: z.string(), count: z.number().int() }),
    ),
    // «Попробовать» not yet checked «Да», newest first, at most 5.
    openTries: z.array(
        z.object({
            id: z.string().uuid(),
            // The note on one line, ≤ 120 characters.
            excerpt: z.string(),
            planTitle: z.string().nullable(),
        }),
    ),
    // The latest focus check in the window.
    lastCheck: z
        .object({
            entryId: z.string().uuid(),
            result: JournalCheckResultSchema,
            checkedAt: z.iso.datetime(),
        })
        .nullable(),
    // «Основа»: the window's notes and the notes made a focus in it, about
    // the member's core plans vs everything else (other plans or none).
    core: z.object({ notes: z.number().int(), focuses: z.number().int() }),
    other: z.object({ notes: z.number().int(), focuses: z.number().int() }),
    // «Специфики» written or played in the window, latest activity first, at
    // most 5: the last score and the win rate over every scored check (0..1).
    games: z.array(
        z.object({
            id: z.string().uuid(),
            // The note on one line, ≤ 60 characters.
            title: z.string(),
            planTitle: z.string().nullable(),
            lastScore: z
                .object({ wins: z.number().int(), rounds: z.number().int() })
                .nullable(),
            winRate: z.number().nullable(),
        }),
    ),
})

export class GetJournalSummaryFeature {
    constructor(
        readonly payload: z.infer<typeof GetJournalSummaryInputSchema>,
        readonly workspaceId: string,
        readonly userId: string,
    ) {}
}

export type GetJournalSummaryFeatureResponse = z.infer<
    typeof GetJournalSummaryOutputSchema
>
