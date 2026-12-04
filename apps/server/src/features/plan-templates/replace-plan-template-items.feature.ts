import { z } from 'zod'

import { ExpectedUpdatedAtField } from '../../shared/utils/optimistic-concurrency'
import { PlanTemplateDetailSchema, PlanTemplateItemsInputSchema } from './schemas'

// The template's whole item list, in play order (replaces what it had).
// Members' copies change only when the template is handed out again.
export const ReplacePlanTemplateItemsFeatureInputSchema = z.object({
    items: PlanTemplateItemsInputSchema,
    ...ExpectedUpdatedAtField,
})

export const ReplacePlanTemplateItemsFeatureOutputSchema = PlanTemplateDetailSchema

export class ReplacePlanTemplateItemsFeature {
    constructor(
        readonly payload: z.infer<typeof ReplacePlanTemplateItemsFeatureInputSchema>,
        readonly workspaceId: string,
        readonly templateId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type ReplacePlanTemplateItemsFeatureResponse = z.infer<
    typeof ReplacePlanTemplateItemsFeatureOutputSchema
>
