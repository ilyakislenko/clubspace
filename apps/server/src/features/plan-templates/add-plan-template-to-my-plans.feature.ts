import { z } from 'zod'

import { StudyPlanDetailSchema } from '../study-plans/schemas'

// «Добавить в мои планы» from «Планы клуба»: the member's own copy (made, or
// updated in place when they already have one).
export const AddPlanTemplateToMyPlansFeatureOutputSchema = StudyPlanDetailSchema

export class AddPlanTemplateToMyPlansFeature {
    constructor(
        readonly workspaceId: string,
        readonly templateId: string,
        readonly invokerUserId: string,
    ) {}
}

export type AddPlanTemplateToMyPlansFeatureResponse = z.infer<
    typeof AddPlanTemplateToMyPlansFeatureOutputSchema
>
