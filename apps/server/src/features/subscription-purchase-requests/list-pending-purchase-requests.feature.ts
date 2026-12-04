import { z } from 'zod'

import { PendingPurchaseRequestsOutputSchema } from './schemas'

export const ListPendingPurchaseRequestsFeatureOutputSchema =
    PendingPurchaseRequestsOutputSchema

export class ListPendingPurchaseRequestsFeature {
    constructor(
        readonly workspaceId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}
export type ListPendingPurchaseRequestsFeatureResponse = z.infer<
    typeof ListPendingPurchaseRequestsFeatureOutputSchema
>
