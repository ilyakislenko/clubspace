import { z } from 'zod'

import { JournalCheckResultSchema, JournalEntrySchema } from './schemas'

export const CheckJournalFocusInputSchema = z.object({
    // «Да» / «Частично» / «Нет».
    result: JournalCheckResultSchema,
    note: z.string().trim().max(2000).optional(),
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
