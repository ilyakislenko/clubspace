import { z } from 'zod'

export const DeleteMyReviewClipFeatureOutputSchema = z.object({
    status: z.literal('deleted'),
})

export class DeleteMyReviewClipFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
    ) {}
}

export type DeleteMyReviewClipFeatureResponse = z.infer<
    typeof DeleteMyReviewClipFeatureOutputSchema
>
