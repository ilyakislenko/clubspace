import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { loadOwnPlan, loadPlanDetail } from '../study-plans/schemas'
import {
    AddPlanTemplateToMyPlansFeature,
    AddPlanTemplateToMyPlansFeatureResponse,
} from './add-plan-template-to-my-plans.feature'
import { copyTemplatesToMember, loadTemplatesForCopy } from './plan-template-copy'

// A member takes a template from «Планы клуба» themselves — the same copy
// staff hand out (updated in place when they already have one).
@Feature(AddPlanTemplateToMyPlansFeature)
export class AddPlanTemplateToMyPlansHandler
    implements
        IFeatureHandler<
            AddPlanTemplateToMyPlansFeature,
            AddPlanTemplateToMyPlansFeatureResponse
        >
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(
        f: AddPlanTemplateToMyPlansFeature,
    ): Promise<AddPlanTemplateToMyPlansFeatureResponse> {
        const { workspaceId, invokerUserId: userId } = f
        await assertActiveWorkspaceMembership(this.prisma, userId, workspaceId)
        const templates = await loadTemplatesForCopy(this.prisma, workspaceId, [f.templateId])
        const [copy] = await this.prisma.$transaction((tx) =>
            copyTemplatesToMember(tx, { workspaceId, userId, templates }),
        )
        const plan = await loadOwnPlan(this.prisma, { userId, workspaceId, planId: copy.planId })
        return await loadPlanDetail(this.prisma, this.courseAccess, plan)
    }
}
