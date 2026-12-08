import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertLinkablePlan, loadOwnPlan, loadPlanDetail } from './schemas'
import {
    UpdateMyStudyPlanFeature,
    UpdateMyStudyPlanFeatureResponse,
} from './update-my-study-plan.feature'

@Feature(UpdateMyStudyPlanFeature)
export class UpdateMyStudyPlanHandler
    implements
        IFeatureHandler<UpdateMyStudyPlanFeature, UpdateMyStudyPlanFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(f: UpdateMyStudyPlanFeature): Promise<UpdateMyStudyPlanFeatureResponse> {
        const plan = await loadOwnPlan(this.prisma, f)
        const { title, description, counterPlanId, isCore } = f.payload
        if (counterPlanId) await assertLinkablePlan(this.prisma, plan, counterPlanId)
        const updated = await this.prisma.studyPlan.update({
            where: { id: plan.id },
            data: {
                ...(title !== undefined && { title }),
                ...(description !== undefined && { description: description || null }),
                ...(counterPlanId !== undefined && { counterPlanId }),
                ...(isCore !== undefined && { isCore }),
            },
        })
        return await loadPlanDetail(this.prisma, this.courseAccess, updated)
    }
}
