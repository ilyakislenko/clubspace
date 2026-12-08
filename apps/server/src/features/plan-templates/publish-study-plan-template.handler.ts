import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError } from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import { loadOwnPlan } from '../study-plans/schemas'
import { MAX_PLAN_TEMPLATES, templateOfPlan } from './plan-templates-utils'
import {
    PublishStudyPlanTemplateFeature,
    PublishStudyPlanTemplateFeatureResponse,
} from './publish-study-plan-template.feature'
import { loadTemplateDetail, nextTemplatePosition, templateItemRows } from './schemas'

/**
 * A snapshot of the caller's own plan as a club template: the first time a
 * new template, then «Обновить шаблон» replaces that template's content.
 * The plan's links become links to the templates of the linked plans — one
 * published from it, or the one it is a copy of; a linked plan with neither
 * leaves the link empty.
 */
@Feature(PublishStudyPlanTemplateFeature)
export class PublishStudyPlanTemplateHandler
    implements
        IFeatureHandler<
            PublishStudyPlanTemplateFeature,
            PublishStudyPlanTemplateFeatureResponse
        >
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute(
        f: PublishStudyPlanTemplateFeature,
    ): Promise<PublishStudyPlanTemplateFeatureResponse> {
        const { workspaceId, invokerUserId: userId } = f
        await this.rbac.resolveCoachScope({
            userId,
            workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        const plan = await loadOwnPlan(this.prisma, { userId, workspaceId, planId: f.planId })
        const items = await this.prisma.studyPlanItem.findMany({
            where: { planId: plan.id },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
            select: {
                videoId: true,
                startSec: true,
                endSec: true,
                title: true,
                note: true,
                branch: true,
                nextPlanId: true,
                id: true,
                comboItemId: true,
                comboReaction: true,
            },
        })
        const linkedPlanIds = [
            ...new Set(
                [...items.map((i) => i.nextPlanId), plan.counterPlanId].filter(
                    (id): id is string => !!id,
                ),
            ),
        ]
        const linkedPlans = linkedPlanIds.length
            ? await this.prisma.studyPlan.findMany({
                  where: { id: { in: linkedPlanIds }, userId, workspaceId },
                  select: { id: true, templateId: true, publishedAs: { select: { id: true } } },
              })
            : []
        const templateOf = new Map(linkedPlans.map((p) => [p.id, templateOfPlan(p)]))

        const { created, template } = await this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-templates:${workspaceId}`}))`
            const existing = await tx.studyPlanTemplate.findUnique({
                where: { sourcePlanId: plan.id },
                select: { id: true },
            })
            // Never a link of the template to itself (a plan leading to a
            // copy of its own template).
            const linkOf = (planId: string | null) => {
                const id = planId ? (templateOf.get(planId) ?? null) : null
                return id && id !== existing?.id ? id : null
            }
            const fields = {
                title: plan.title,
                description: plan.description,
                counterTemplateId: linkOf(plan.counterPlanId),
            }
            let row
            if (existing) {
                row = await tx.studyPlanTemplate.update({
                    where: { id: existing.id },
                    data: {
                        ...fields,
                        ...(f.payload.category !== undefined && {
                            category: f.payload.category || null,
                        }),
                    },
                })
                await tx.studyPlanTemplateItem.deleteMany({ where: { templateId: row.id } })
            } else {
                const count = await tx.studyPlanTemplate.count({ where: { workspaceId } })
                if (count >= MAX_PLAN_TEMPLATES) {
                    throw new BadRequestError({
                        message: `В клубе может быть не больше ${MAX_PLAN_TEMPLATES} шаблонов`,
                    })
                }
                row = await tx.studyPlanTemplate.create({
                    data: {
                        ...fields,
                        workspaceId,
                        category: f.payload.category || null,
                        createdById: userId,
                        sourcePlanId: plan.id,
                        position: await nextTemplatePosition(tx, workspaceId),
                    },
                })
            }
            if (items.length > 0) {
                // A «Связка» points to its step's place in the snapshot.
                const indexOf = new Map(items.map((i, index) => [i.id, index]))
                await tx.studyPlanTemplateItem.createMany({
                    data: templateItemRows(
                        row.id,
                        items.map((i) => ({
                            ...i,
                            nextTemplateId: linkOf(i.nextPlanId),
                            comboIndex: i.comboItemId ? (indexOf.get(i.comboItemId) ?? null) : null,
                        })),
                    ),
                })
            }
            return { created: !existing, template: row }
        })
        return {
            created,
            template: await loadTemplateDetail(this.prisma, this.courseAccess, template, userId),
        }
    }
}
