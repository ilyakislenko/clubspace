import { z } from 'zod'

import { SubscriptionPurchaseRequestOutputSchema } from './schemas'

export const CancelSubscriptionPurchaseRequestFeatureOutputSchema =
    SubscriptionPurchaseRequestOutputSchema

export class CancelSubscriptionPurchaseRequestFeature {
    constructor(
        readonly workspaceId: string,
        readonly requestId: string,
        readonly invokerUserId: string,
    ) {}
}
export type CancelSubscriptionPurchaseRequestFeatureResponse = z.infer<
    typeof CancelSubscriptionPurchaseRequestFeatureOutputSchema
>
