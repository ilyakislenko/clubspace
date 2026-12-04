import { z } from 'zod'

import { PlanTemplateSummarySchema } from './schemas'

export const ListPlanTemplatesFeatureOutputSchema = z.object({
    // Whether the caller may write and hand out templates (staff).
    canManage: z.boolean(),
    // Categories to offer when naming one: the club's own, then ready ones.
    categorySuggestions: z.array(z.string()),
    // Grouped by category on screen; ordered by position.
    items: z.array(PlanTemplateSummarySchema),
})

export class ListPlanTemplatesFeature {
    constructor(
        readonly workspaceId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type ListPlanTemplatesFeatureResponse = z.infer<
    typeof ListPlanTemplatesFeatureOutputSchema
>
