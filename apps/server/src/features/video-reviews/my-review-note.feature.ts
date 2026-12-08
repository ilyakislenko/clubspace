import { z } from 'zod'

import { JournalKindSchema } from '../training-journal/schemas'
import { MyReviewClipDetailSchema } from './my-review-clips-schemas'

export const AddMyReviewNoteFeatureInputSchema = z.object({
    atSec: z.number().int().min(0),
    // Must be > atSec when set (checked in the handler).
    endSec: z.number().int().nullable().default(null),
    text: z.string().trim().min(1).max(2000),
    kind: JournalKindSchema.nullable().default(null),
    // The member's own plan / step of it (a step alone sets its plan).
    planId: z.string().uuid().nullable().default(null),
    stepId: z.string().uuid().nullable().default(null),
})

// Only the fields sent change (null clears the type, plan or step); the range
// is checked after merging.
export const UpdateMyReviewNoteFeatureInputSchema = z.object({
    atSec: z.number().int().min(0).optional(),
    endSec: z.number().int().nullable().optional(),
    text: z.string().trim().min(1).max(2000).optional(),
    kind: JournalKindSchema.nullable().optional(),
    planId: z.string().uuid().nullable().optional(),
    stepId: z.string().uuid().nullable().optional(),
})

export const MyReviewNoteFeatureOutputSchema = MyReviewClipDetailSchema

type NoteScope = { userId: string; workspaceId: string; clipId: string }

export class AddMyReviewNoteFeature implements NoteScope {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
        readonly payload: z.infer<typeof AddMyReviewNoteFeatureInputSchema>,
    ) {}
}

export class UpdateMyReviewNoteFeature implements NoteScope {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
        readonly noteId: string,
        readonly payload: z.infer<typeof UpdateMyReviewNoteFeatureInputSchema>,
    ) {}
}

export class DeleteMyReviewNoteFeature implements NoteScope {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
        readonly noteId: string,
    ) {}
}

// «В дневник»: a journal entry from the note (once; again = the same entry).
export class AddMyReviewNoteToJournalFeature implements NoteScope {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
        readonly noteId: string,
    ) {}
}

export type MyReviewNoteFeatureResponse = z.infer<typeof MyReviewNoteFeatureOutputSchema>
