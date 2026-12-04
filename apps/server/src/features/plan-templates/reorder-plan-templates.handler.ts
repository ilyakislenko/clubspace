import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError } from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import { isSameItemSet } from '../study-plans/study-plans-utils'
import {
    ReorderPlanTemplatesFeature,
    ReorderPlanTemplatesFeatureResponse,
} from './reorder-plan-templates.feature'

@Feature(ReorderPlanTemplatesFeature)
export class ReorderPlanTemplatesHandler
    implements
        IFeatureHandler<ReorderPlanTemplatesFeature, ReorderPlanTemplatesFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
    ) {}

    async execute(f: ReorderPlanTemplatesFeature): Promise<ReorderPlanTemplatesFeatureResponse> {
        const { workspaceId } = f
        await this.rbac.resolveCoachScope({
            userId: f.invokerUserId,
            workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        const requested = f.payload.templateIds
        await this.prisma.$transaction(async (tx) => {
            // Same lock as a create, so a template added meanwhile is either
            // in the set read here or waits for the new order.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-templates:${workspaceId}`}))`
            const current = await tx.studyPlanTemplate.findMany({
                where: { workspaceId },
                select: { id: true },
            })
            if (!isSameItemSet(current.map((t) => t.id), requested)) {
                throw new BadRequestError({
                    message: 'Список шаблонов изменился — обновите его',
                })
            }
            for (const [position, id] of requested.entries()) {
                await tx.studyPlanTemplate.update({ where: { id }, data: { position } })
            }
        })
        return { status: 'reordered' }
    }
}
