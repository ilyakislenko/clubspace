import { z } from 'zod'

// «Карта планов»: the member's plans as a graph — which plan leads to which
// through the items' «Дальше → …». One edge per ordered pair of plans.
export const GetMyStudyPlanMapFeatureOutputSchema = z.object({
    // Oldest first, so the map doesn't reshuffle as plans are edited.
    nodes: z.array(
        z.object({
            id: z.string().uuid(),
            title: z.string(),
            itemCount: z.number().int(),
            // The member's journal notes about this plan.
            myNotesCount: z.number().int(),
        }),
    ),
    // In node order of `fromPlanId`, then of `toPlanId`.
    edges: z.array(
        z.object({
            fromPlanId: z.string().uuid(),
            toPlanId: z.string().uuid(),
            // The items of `fromPlanId` that lead to `toPlanId`, in play order.
            items: z.array(
                z.object({
                    itemId: z.string().uuid(),
                    title: z.string(),
                    // The situation it answers; null = none.
                    branch: z.string().nullable(),
                    videoId: z.string().uuid(),
                    startSec: z.number().int(),
                    // Its index in the plan's play order (playback's planItemIndex).
                    index: z.number().int(),
                    // Whether the member may watch the video now.
                    accessible: z.boolean(),
                }),
            ),
        }),
    ),
})

export class GetMyStudyPlanMapFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
    ) {}
}

export type GetMyStudyPlanMapFeatureResponse = z.infer<
    typeof GetMyStudyPlanMapFeatureOutputSchema
>
