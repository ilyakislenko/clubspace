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
