import { z } from 'zod'

import { MyReviewClipSchema } from './my-review-clips-schemas'

export const CompleteMyReviewClipUploadFeatureOutputSchema = MyReviewClipSchema

export class CompleteMyReviewClipUploadFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly clipId: string,
    ) {}
}

export type CompleteMyReviewClipUploadFeatureResponse = z.infer<
    typeof CompleteMyReviewClipUploadFeatureOutputSchema
>
