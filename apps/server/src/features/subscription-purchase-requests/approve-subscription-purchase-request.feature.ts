import { z } from 'zod'

import { SubscriptionOutputSchema } from '../member-subscriptions/schemas'
import { SubscriptionPurchaseRequestOutputSchema } from './schemas'

export const ApproveSubscriptionPurchaseRequestFeatureOutputSchema = z.object({
    request: SubscriptionPurchaseRequestOutputSchema,
    // The abonement sold: paid in cash at the tariff price.
    subscription: SubscriptionOutputSchema,
    accessUntil: z.iso.datetime().nullable(),
})

export class ApproveSubscriptionPurchaseRequestFeature {
    constructor(
        readonly workspaceId: string,
        readonly requestId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}
export type ApproveSubscriptionPurchaseRequestFeatureResponse = z.infer<
    typeof ApproveSubscriptionPurchaseRequestFeatureOutputSchema
>
