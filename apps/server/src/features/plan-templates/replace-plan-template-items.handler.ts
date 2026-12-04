import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { RbacService } from '../../shared/services/rbac.service'
import { claimUnchanged } from '../../shared/utils/optimistic-concurrency'
import {
    ReplacePlanTemplateItemsFeature,
    ReplacePlanTemplateItemsFeatureResponse,
} from './replace-plan-template-items.feature'
import {
    assertTemplateContent,
    loadClubTemplate,
    loadTemplateDetail,
    templateItemRows,
} from './schemas'

@Feature(ReplacePlanTemplateItemsFeature)
export class ReplacePlanTemplateItemsHandler
    implements
        IFeatureHandler<
            ReplacePlanTemplateItemsFeature,
            ReplacePlanTemplateItemsFeatureResponse
        >
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(
        f: ReplacePlanTemplateItemsFeature,
    ): Promise<ReplacePlanTemplateItemsFeatureResponse> {
        const { workspaceId, invokerUserId } = f
        await this.rbac.resolveCoachScope({
            userId: invokerUserId,
            workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        const current = await loadClubTemplate(this.prisma, workspaceId, f.templateId)
        const { items } = f.payload
        await assertTemplateContent(this.prisma, { workspaceId, selfId: current.id, items })
        const updated = await this.prisma.$transaction(async (tx) => {
            // A list edited against an older version is refused before
            // anything is deleted (409 STALE_UPDATE).
            await claimUnchanged(f.payload.expectedUpdatedAt, (expected) =>
                tx.studyPlanTemplate.updateMany({
                    where: { id: current.id, workspaceId, updatedAt: expected },
                    data: { updatedAt: new Date() },
                }),
            )
            await tx.studyPlanTemplateItem.deleteMany({ where: { templateId: current.id } })
            if (items.length > 0) {
                await tx.studyPlanTemplateItem.createMany({
                    data: templateItemRows(current.id, items),
                })
            }
            return await tx.studyPlanTemplate.update({
                where: { id: current.id },
                data: { updatedAt: new Date() },
            })
        })
        return await loadTemplateDetail(this.prisma, this.courseAccess, updated, invokerUserId)
    }
}
