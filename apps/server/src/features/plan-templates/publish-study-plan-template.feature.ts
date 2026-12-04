import { z } from 'zod'

import { PlanTemplateCategorySchema, PlanTemplateDetailSchema } from './schemas'

// «Сделать шаблоном клуба» / «Обновить шаблон» on the caller's own plan.
export const PublishStudyPlanTemplateFeatureInputSchema = z.object({
    // Omitted on an update keeps the template's category.
    category: PlanTemplateCategorySchema.optional(),
})

export const PublishStudyPlanTemplateFeatureOutputSchema = z.object({
    // false = the plan's template was updated.
    created: z.boolean(),
    template: PlanTemplateDetailSchema,
})

export class PublishStudyPlanTemplateFeature {
    constructor(
        readonly payload: z.infer<typeof PublishStudyPlanTemplateFeatureInputSchema>,
        readonly workspaceId: string,
        readonly planId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type PublishStudyPlanTemplateFeatureResponse = z.infer<
    typeof PublishStudyPlanTemplateFeatureOutputSchema
>
