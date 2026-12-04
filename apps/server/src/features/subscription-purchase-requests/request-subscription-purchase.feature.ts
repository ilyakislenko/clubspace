import { z } from 'zod'

import { SubscriptionPurchaseRequestOutputSchema } from './schemas'

export const RequestSubscriptionPurchaseInputSchema = z.object({
    planId: z.string().uuid(),
    // Optional note for the coach («приду в среду»).
    comment: z.string().trim().max(200).optional(),
})
export const RequestSubscriptionPurchaseFeatureOutputSchema =
    SubscriptionPurchaseRequestOutputSchema

export class RequestSubscriptionPurchaseFeature {
    constructor(
        readonly payload: z.infer<typeof RequestSubscriptionPurchaseInputSchema>,
        readonly workspaceId: string,
        // The holder (the child under X-Act-As).
        readonly invokerUserId: string,
    ) {}
}
export type RequestSubscriptionPurchaseFeatureResponse = z.infer<
    typeof RequestSubscriptionPurchaseFeatureOutputSchema
>
