import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { RbacService } from '../../shared/services/rbac.service'
import { claimUnchanged } from '../../shared/utils/optimistic-concurrency'
import { assertTemplateContent, loadClubTemplate, loadTemplateDetail } from './schemas'
import {
    UpdatePlanTemplateFeature,
    UpdatePlanTemplateFeatureResponse,
} from './update-plan-template.feature'

@Feature(UpdatePlanTemplateFeature)
export class UpdatePlanTemplateHandler
    implements
        IFeatureHandler<UpdatePlanTemplateFeature, UpdatePlanTemplateFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(f: UpdatePlanTemplateFeature): Promise<UpdatePlanTemplateFeatureResponse> {
        const { payload, workspaceId, invokerUserId } = f
        await this.rbac.resolveCoachScope({
            userId: invokerUserId,
            workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        const current = await loadClubTemplate(this.prisma, workspaceId, f.templateId)
        if (payload.counterTemplateId) {
            await assertTemplateContent(this.prisma, {
                workspaceId,
                selfId: current.id,
                items: [],
                counterTemplateId: payload.counterTemplateId,
            })
        }
        const { title, description, category, counterTemplateId } = payload
        const updated = await this.prisma.$transaction(async (tx) => {
            await claimUnchanged(payload.expectedUpdatedAt, (expected) =>
                tx.studyPlanTemplate.updateMany({
                    where: { id: current.id, workspaceId, updatedAt: expected },
                    data: { updatedAt: new Date() },
                }),
            )
            return await tx.studyPlanTemplate.update({
                where: { id: current.id },
                data: {
                    ...(title !== undefined && { title }),
                    ...(description !== undefined && { description: description || null }),
                    ...(category !== undefined && { category: category || null }),
                    ...(counterTemplateId !== undefined && { counterTemplateId }),
                },
            })
        })
        return await loadTemplateDetail(this.prisma, this.courseAccess, updated, invokerUserId)
    }
}
