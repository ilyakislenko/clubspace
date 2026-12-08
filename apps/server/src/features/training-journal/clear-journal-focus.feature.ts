import { z } from 'zod'

import { JournalEntrySchema } from './schemas'

export const ClearJournalFocusOutputSchema = JournalEntrySchema

export class ClearJournalFocusFeature {
    constructor(
        readonly workspaceId: string,
        readonly userId: string,
        readonly entryId: string,
    ) {}
}

export type ClearJournalFocusFeatureResponse = z.infer<
    typeof ClearJournalFocusOutputSchema
>
