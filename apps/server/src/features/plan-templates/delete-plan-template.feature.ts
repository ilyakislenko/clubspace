import { z } from 'zod'

export const DeletePlanTemplateFeatureOutputSchema = z.object({
    status: z.literal('deleted'),
})

export class DeletePlanTemplateFeature {
    constructor(
        readonly workspaceId: string,
        readonly templateId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type DeletePlanTemplateFeatureResponse = z.infer<
    typeof DeletePlanTemplateFeatureOutputSchema
>
