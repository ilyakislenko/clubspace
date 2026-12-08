import { z } from 'zod'

import { JournalEntrySchema, JournalGameFields, JournalLinkFields } from './schemas'

// Partial: only the fields sent change; at least one is required.
export const UpdateJournalEntryInputSchema = z
    .object({
        body: z.string().trim().min(1).max(5000).optional(),
        ...JournalLinkFields,
        ...JournalGameFields,
    })
    .refine((p) => Object.values(p).some((v) => v !== undefined), {
        message: 'Нечего менять',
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
