import { z } from 'zod'

import { MyReviewClipSchema } from './my-review-clips-schemas'

export const ListMyReviewClipsFeatureOutputSchema = z.object({
    items: z.array(MyReviewClipSchema),
})

export class ListMyReviewClipsFeature {
    constructor(
        readonly userId: string,
        readonly workspaceId: string,
    ) {}
}

export type ListMyReviewClipsFeatureResponse = z.infer<
    typeof ListMyReviewClipsFeatureOutputSchema
>
