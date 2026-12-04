import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { RbacService } from '../../shared/services/rbac.service'
import {
    DeletePlanTemplateFeature,
    DeletePlanTemplateFeatureResponse,
} from './delete-plan-template.feature'
import { loadClubTemplate } from './schemas'

@Feature(DeletePlanTemplateFeature)
export class DeletePlanTemplateHandler
    implements
        IFeatureHandler<DeletePlanTemplateFeature, DeletePlanTemplateFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
    ) {}

    async execute(f: DeletePlanTemplateFeature): Promise<DeletePlanTemplateFeatureResponse> {
        await this.rbac.resolveCoachScope({
            userId: f.invokerUserId,
            workspaceId: f.workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        const template = await loadClubTemplate(this.prisma, f.workspaceId, f.templateId)
        // Its items go with it (FK cascade); members' copies stay theirs
        // (templateId → null), links from other templates drop.
        await this.prisma.studyPlanTemplate.delete({ where: { id: template.id } })
        return { status: 'deleted' }
    }
}
