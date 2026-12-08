import { z } from 'zod'

import { ReviewClipFileFields } from './review-clip-upload'
import { VideoReviewSummarySchema } from './schemas'

export const CreateMyVideoReviewFeatureInputSchema = z.object({
    title: z.string().trim().min(1).max(200),
    message: z.string().trim().max(2000).nullable().default(null),
    ...ReviewClipFileFields,
})

export const CreateMyVideoReviewFeatureOutputSchema = z.object({
    request: VideoReviewSummarySchema,
    // PUT the file here, then call …/complete.
    upload: z.object({ url: z.string(), method: z.literal('PUT') }),
})

export class CreateMyVideoReviewFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
        readonly payload: z.infer<typeof CreateMyVideoReviewFeatureInputSchema>,
    ) {}
}

export type CreateMyVideoReviewFeatureResponse = z.infer<
    typeof CreateMyVideoReviewFeatureOutputSchema
>
