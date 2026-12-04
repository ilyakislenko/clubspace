import { z } from 'zod'

import {
    PlanTemplateDetailSchema,
    PlanTemplateFieldsSchema,
    PlanTemplateItemsInputSchema,
} from './schemas'

// A template with its items in one request (staff tools, seeding). Links name
// templates that already exist; a pair linking to each other is finished
// with a PATCH / PUT items afterwards.
export const CreatePlanTemplateFeatureInputSchema = z.object({
    title: PlanTemplateFieldsSchema.title,
    description: PlanTemplateFieldsSchema.description.default(null),
    category: PlanTemplateFieldsSchema.category.default(null),
    // «Если это делают со мной → …»: another template of the club.
    counterTemplateId: z.string().uuid().nullable().default(null),
    // Play order.
    items: PlanTemplateItemsInputSchema.default([]),
})

export const CreatePlanTemplateFeatureOutputSchema = PlanTemplateDetailSchema

export class CreatePlanTemplateFeature {
    constructor(
        readonly payload: z.infer<typeof CreatePlanTemplateFeatureInputSchema>,
        readonly workspaceId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type CreatePlanTemplateFeatureResponse = z.infer<
    typeof CreatePlanTemplateFeatureOutputSchema
>
