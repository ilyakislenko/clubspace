import { z } from 'zod'

import { JournalEntrySchema } from './schemas'

export const GetJournalFocusOutputSchema = z.object({
    // The note chosen as the focus for the next training (with its check
    // result once checked); null = none.
    focus: JournalEntrySchema.nullable(),
})

export class GetJournalFocusFeature {
    constructor(
        readonly workspaceId: string,
        readonly userId: string,
    ) {}
}

export type GetJournalFocusFeatureResponse = z.infer<
    typeof GetJournalFocusOutputSchema
>
