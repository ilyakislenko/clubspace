import { z } from 'zod'

import { JournalEntrySchema } from './schemas'

export const GetJournalFocusOutputSchema = z.object({
    // The notes chosen as focuses for the next training, newest first: every
    // unchecked one and those checked within the last 24 h.
    focuses: z.array(JournalEntrySchema),
    focus: JournalEntrySchema.nullable().meta({
        deprecated: true,
        description:
            'Deprecated: the newest of `focuses` (null when none), kept for app versions with a single focus. Use `focuses`.',
    }),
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
