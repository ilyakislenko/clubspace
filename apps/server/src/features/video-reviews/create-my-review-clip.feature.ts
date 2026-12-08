import { z } from 'zod'

import { MyReviewClipSchema } from './my-review-clips-schemas'
import { ReviewClipFileFields } from './review-clip-upload'

export const CreateMyReviewClipFeatureInputSchema = z.object({
    title: z.string().trim().min(1).max(200),
    ...ReviewClipFileFields,
})

export const CreateMyReviewClipFeatureOutputSchema = z.object({
    clip: MyReviewClipSchema,
    // PUT the file here, then call …/complete.
    upload: z.object({ url: z.string(), method: z.literal('PUT') }),
})

export class CreateMyReviewClipFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly payload: z.infer<typeof CreateMyReviewClipFeatureInputSchema>,
    ) {}
}

export type CreateMyReviewClipFeatureResponse = z.infer<
    typeof CreateMyReviewClipFeatureOutputSchema
>
