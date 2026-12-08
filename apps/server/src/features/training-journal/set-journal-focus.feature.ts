import { z } from 'zod'

import { JournalEntrySchema } from './schemas'

export const SetJournalFocusOutputSchema = JournalEntrySchema

export class SetJournalFocusFeature {
    constructor(
        readonly workspaceId: string,
        readonly userId: string,
        readonly entryId: string,
    ) {}
}

export type SetJournalFocusFeatureResponse = z.infer<
    typeof SetJournalFocusOutputSchema
>
