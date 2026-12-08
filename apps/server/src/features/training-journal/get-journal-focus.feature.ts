import { z } from 'zod'

import { JournalEntrySchema } from './schemas'

export const GetJournalFocusInputSchema = z.object({
    // Only the focuses about this plan (the plan screen's «В фокусе»).
    planId: z.string().uuid().optional(),
})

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
        readonly payload: z.infer<typeof GetJournalFocusInputSchema>,
        readonly workspaceId: string,
        readonly userId: string,
    ) {}
}

export type GetJournalFocusFeatureResponse = z.infer<
    typeof GetJournalFocusOutputSchema
>
