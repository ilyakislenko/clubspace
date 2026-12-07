import { z } from 'zod'

import { JournalEntrySchema } from './schemas'

export const UpdateJournalEntryInputSchema = z.object({
    body: z.string().trim().min(1).max(5000),
})

export const UpdateJournalEntryOutputSchema = JournalEntrySchema

export class UpdateJournalEntryFeature {
    constructor(
        readonly payload: z.infer<typeof UpdateJournalEntryInputSchema>,
        readonly workspaceId: string,
        readonly userId: string,
        readonly entryId: string,
    ) {}
}

export type UpdateJournalEntryFeatureResponse = z.infer<
    typeof UpdateJournalEntryOutputSchema
>
