import { z } from 'zod'

import { SubscriptionPurchaseRequestOutputSchema } from './schemas'

export const DeclineSubscriptionPurchaseRequestInputSchema = z.object({
    // Shown to the member.
    comment: z.string().trim().max(500).optional(),
})
export const DeclineSubscriptionPurchaseRequestFeatureOutputSchema =
    SubscriptionPurchaseRequestOutputSchema

export class DeclineSubscriptionPurchaseRequestFeature {
    constructor(
        readonly payload: z.infer<
            typeof DeclineSubscriptionPurchaseRequestInputSchema
        >,
        readonly workspaceId: string,
        readonly requestId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}
export type DeclineSubscriptionPurchaseRequestFeatureResponse = z.infer<
    typeof DeclineSubscriptionPurchaseRequestFeatureOutputSchema
>
