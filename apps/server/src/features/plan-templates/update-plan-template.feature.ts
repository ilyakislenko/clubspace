import { z } from 'zod'

import { ExpectedUpdatedAtField } from '../../shared/utils/optimistic-concurrency'
import { PlanTemplateDetailSchema, PlanTemplateFieldsSchema } from './schemas'

// Only the fields sent change.
export const UpdatePlanTemplateFeatureInputSchema = z.object({
    title: PlanTemplateFieldsSchema.title.optional(),
    description: PlanTemplateFieldsSchema.description.optional(),
    category: PlanTemplateFieldsSchema.category.optional(),
    // Another template of the club; null drops the link.
    counterTemplateId: z.string().uuid().nullable().optional(),
    ...ExpectedUpdatedAtField,
})

export const UpdatePlanTemplateFeatureOutputSchema = PlanTemplateDetailSchema

export class UpdatePlanTemplateFeature {
    constructor(
        readonly payload: z.infer<typeof UpdatePlanTemplateFeatureInputSchema>,
        readonly workspaceId: string,
        readonly templateId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type UpdatePlanTemplateFeatureResponse = z.infer<
    typeof UpdatePlanTemplateFeatureOutputSchema
>
