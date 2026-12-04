import { z } from 'zod'

import { MAX_PLAN_TEMPLATES } from './plan-templates-utils'

// Every template of the club, each once, in the new order — a list made
// against a stale copy is refused rather than half-applied.
export const ReorderPlanTemplatesFeatureInputSchema = z.object({
    templateIds: z.array(z.string().uuid()).max(MAX_PLAN_TEMPLATES),
})

export const ReorderPlanTemplatesFeatureOutputSchema = z.object({
    status: z.literal('reordered'),
})

export class ReorderPlanTemplatesFeature {
    constructor(
        readonly payload: z.infer<typeof ReorderPlanTemplatesFeatureInputSchema>,
        readonly workspaceId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type ReorderPlanTemplatesFeatureResponse = z.infer<
    typeof ReorderPlanTemplatesFeatureOutputSchema
>
