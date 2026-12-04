import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import {
    GetPlanTemplateFeature,
    GetPlanTemplateFeatureResponse,
} from './get-plan-template.feature'
import { loadClubTemplate, loadTemplateDetail } from './schemas'

// Any member of the club reads a template (before adding it to their plans).
@Feature(GetPlanTemplateFeature)
export class GetPlanTemplateHandler
    implements IFeatureHandler<GetPlanTemplateFeature, GetPlanTemplateFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(f: GetPlanTemplateFeature): Promise<GetPlanTemplateFeatureResponse> {
        await assertActiveWorkspaceMembership(this.prisma, f.invokerUserId, f.workspaceId)
        const template = await loadClubTemplate(this.prisma, f.workspaceId, f.templateId)
        return await loadTemplateDetail(
            this.prisma,
            this.courseAccess,
            template,
            f.invokerUserId,
        )
    }
}
