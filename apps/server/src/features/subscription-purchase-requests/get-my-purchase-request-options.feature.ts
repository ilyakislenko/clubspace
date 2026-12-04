import { z } from 'zod'

import {
    CashPurchasePlanSchema,
    SubscriptionPurchaseRequestOutputSchema,
} from './schemas'

export const GetMyPurchaseRequestOptionsOutputSchema = z.object({
    // The member may ask to buy an abonement for cash: the abonement section
    // is on and the club takes no online payments (then «Оплатить онлайн» is
    // the one way to buy).
    available: z.boolean(),
    // Tariffs to ask for (empty when not available).
    plans: z.array(CashPurchasePlanSchema),
    // The member's newest request: pending, or a decline of the last week.
    request: SubscriptionPurchaseRequestOutputSchema.nullable(),
})

export class GetMyPurchaseRequestOptionsFeature {
    constructor(
        readonly workspaceId: string,
        // The holder (the child under X-Act-As).
        readonly userId: string,
    ) {}
}
export type GetMyPurchaseRequestOptionsFeatureResponse = z.infer<
    typeof GetMyPurchaseRequestOptionsOutputSchema
>
