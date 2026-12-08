import { z } from 'zod'

import {
    StudyPlanBranchSchema,
    StudyPlanComboReactionSchema,
    StudyPlanDetailSchema,
} from './schemas'

// From a bookmark / A–B segment, a chapter or the current moment — the app
// copies the moment, its end and a title; the server only checks them.
export const AddMyStudyPlanItemFeatureInputSchema = z.object({
    videoId: z.string().uuid(),
    startSec: z.number().int().min(0),
    // Must be > startSec when set (checked in the handler).
    endSec: z.number().int().nullable().default(null),
    title: z.string().trim().max(255).default(''),
    note: z.string().trim().max(5000).nullable().default(null),
    // Another plan of the member this moment leads to (checked in the handler).
    nextPlanId: z.string().uuid().nullable().default(null),
    // The situation it answers («Колено стоит»).
    branch: StudyPlanBranchSchema.default(null),
    // «Связка»: another step of this plan to follow up with, and how the
    // partner answers (checked in the handler; kept only with a step).
    comboItemId: z.string().uuid().nullable().default(null),
    comboReaction: StudyPlanComboReactionSchema.default(null),
})

export const AddMyStudyPlanItemFeatureOutputSchema = StudyPlanDetailSchema

export class AddMyStudyPlanItemFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly planId: string,
        readonly payload: z.infer<typeof AddMyStudyPlanItemFeatureInputSchema>,
    ) {}
}

export type AddMyStudyPlanItemFeatureResponse = z.infer<
    typeof AddMyStudyPlanItemFeatureOutputSchema
>
