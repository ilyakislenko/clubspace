import { z } from 'zod'

import { MyReviewClipDetailSchema } from './my-review-clips-schemas'

export const GetMyReviewClipFeatureOutputSchema = MyReviewClipDetailSchema

export const GetMyReviewClipPlaybackFeatureOutputSchema = z.object({
    // Signed HLS master playlist through the server's proxy.
    hlsUrl: z.string(),
})

export class GetMyReviewClipFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
    ) {}
}

export class GetMyReviewClipPlaybackFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
    ) {}
}

export type GetMyReviewClipFeatureResponse = z.infer<typeof GetMyReviewClipFeatureOutputSchema>
export type GetMyReviewClipPlaybackFeatureResponse = z.infer<
    typeof GetMyReviewClipPlaybackFeatureOutputSchema
>
