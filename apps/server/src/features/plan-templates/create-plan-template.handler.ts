import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError } from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import {
    CreatePlanTemplateFeature,
    CreatePlanTemplateFeatureResponse,
} from './create-plan-template.feature'
import { MAX_PLAN_TEMPLATES } from './plan-templates-utils'
import {
    assertTemplateContent,
    loadTemplateDetail,
    nextTemplatePosition,
    templateItemRows,
} from './schemas'

// Any coach of the club writes its templates (like its events).
@Feature(CreatePlanTemplateFeature)
export class CreatePlanTemplateHandler
    implements
        IFeatureHandler<CreatePlanTemplateFeature, CreatePlanTemplateFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(f: CreatePlanTemplateFeature): Promise<CreatePlanTemplateFeatureResponse> {
        const { payload, workspaceId, invokerUserId } = f
        await this.rbac.resolveCoachScope({
            userId: invokerUserId,
            workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        await assertTemplateContent(this.prisma, {
            workspaceId,
            selfId: null,
            items: payload.items,
            counterTemplateId: payload.counterTemplateId,
        })
        const template = await this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-templates:${workspaceId}`}))`
            const count = await tx.studyPlanTemplate.count({ where: { workspaceId } })
            if (count >= MAX_PLAN_TEMPLATES) {
                throw new BadRequestError({
                    message: `В клубе может быть не больше ${MAX_PLAN_TEMPLATES} шаблонов`,
                })
            }
            const created = await tx.studyPlanTemplate.create({
                data: {
                    workspaceId,
                    title: payload.title,
                    description: payload.description || null,
                    category: payload.category || null,
                    counterTemplateId: payload.counterTemplateId,
                    createdById: invokerUserId,
                    position: await nextTemplatePosition(tx, workspaceId),
                },
            })
            if (payload.items.length > 0) {
                await tx.studyPlanTemplateItem.createMany({
                    data: templateItemRows(created.id, payload.items),
                })
            }
            return created
        })
        return await loadTemplateDetail(this.prisma, this.courseAccess, template, invokerUserId)
    }
}
