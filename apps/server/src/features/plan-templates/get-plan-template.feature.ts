import { z } from 'zod'

import { PlanTemplateDetailSchema } from './schemas'

export const GetPlanTemplateFeatureOutputSchema = PlanTemplateDetailSchema

export class GetPlanTemplateFeature {
    constructor(
        readonly workspaceId: string,
        readonly templateId: string,
        readonly invokerUserId: string,
    ) {}
}

export type GetPlanTemplateFeatureResponse = z.infer<
    typeof GetPlanTemplateFeatureOutputSchema
>
