import { z } from 'zod'

import { MAX_ASSIGN_MEMBERS, MAX_ASSIGN_TEMPLATES } from './plan-templates-utils'

// «Выдать план»: each member (named, or in a named group) gets their own copy
// of every template; links between them point to the member's copies.
export const AssignPlanTemplatesFeatureInputSchema = z
    .object({
        templateIds: z.array(z.string().uuid()).min(1).max(MAX_ASSIGN_TEMPLATES),
        userIds: z.array(z.string().uuid()).max(MAX_ASSIGN_MEMBERS).default([]),
        groupIds: z.array(z.string().uuid()).max(50).default([]),
    })
    .refine((v) => v.userIds.length > 0 || v.groupIds.length > 0, {
        message: 'Выберите, кому выдать',
    })

export const AssignPlanTemplatesFeatureOutputSchema = z.object({
    // People who got the plans.
    members: z.number().int(),
    // Copies made for the first time / updated in place.
    created: z.number().int(),
    updated: z.number().int(),
})

export class AssignPlanTemplatesFeature {
    constructor(
        readonly payload: z.infer<typeof AssignPlanTemplatesFeatureInputSchema>,
        readonly workspaceId: string,
        readonly invokerUserId: string,
        readonly roleName: string | null,
        readonly isSuperAdmin: boolean,
    ) {}
}

export type AssignPlanTemplatesFeatureResponse = z.infer<
    typeof AssignPlanTemplatesFeatureOutputSchema
>
