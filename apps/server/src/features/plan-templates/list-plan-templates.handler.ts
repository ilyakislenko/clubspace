import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { COACHING_ROLES, type RoleName } from '../../shared/decorators/roles.decorator'
import {
    ListPlanTemplatesFeature,
    ListPlanTemplatesFeatureResponse,
} from './list-plan-templates.feature'
import { categorySuggestions } from './plan-templates-utils'

// «Планы клуба»: every member of the club browses them (and adds one to their
// own plans); staff also write and hand them out.
@Feature(ListPlanTemplatesFeature)
export class ListPlanTemplatesHandler
    implements IFeatureHandler<ListPlanTemplatesFeature, ListPlanTemplatesFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute({
        workspaceId,
        invokerUserId: userId,
        roleName,
        isSuperAdmin,
    }: ListPlanTemplatesFeature): Promise<ListPlanTemplatesFeatureResponse> {
        await assertActiveWorkspaceMembership(this.prisma, userId, workspaceId)
        const [workspace, templates] = await Promise.all([
            this.prisma.workspace.findUnique({
                where: { id: workspaceId },
                select: { type: true, ownerId: true },
            }),
            this.prisma.studyPlanTemplate.findMany({
                where: { workspaceId },
                orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                include: {
                    _count: { select: { items: true } },
                    items: {
                        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                        take: 1,
                        select: { video: { select: { id: true, thumbnailUrl: true } } },
                    },
                },
            }),
        ])
        const [mine, watchable] = await Promise.all([
            this.prisma.studyPlan.findMany({
                where: {
                    userId,
                    workspaceId,
                    templateId: { in: templates.map((t) => t.id) },
                },
                orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
                select: { id: true, templateId: true },
            }),
            this.courseAccess.watchableVideoIds(
                workspaceId,
                userId,
                templates.flatMap((t) => t.items.map((i) => i.video.id)),
            ),
        ])
        const myPlanOf = new Map<string, string>()
        for (const plan of mine) {
            if (plan.templateId && !myPlanOf.has(plan.templateId)) {
                myPlanOf.set(plan.templateId, plan.id)
            }
        }
        return {
            canManage:
                isSuperAdmin ||
                workspace?.ownerId === userId ||
                COACHING_ROLES.includes(roleName as RoleName),
            categorySuggestions: categorySuggestions(
                workspace?.type,
                templates.map((t) => t.category),
            ),
            items: templates.map((t) => {
                const first = t.items[0]?.video
                return {
                    id: t.id,
                    title: t.title,
                    description: t.description,
                    category: t.category,
                    position: t.position,
                    itemCount: t._count.items,
                    coverUrl: first && watchable.has(first.id) ? first.thumbnailUrl : null,
                    myPlanId: myPlanOf.get(t.id) ?? null,
                    createdAt: t.createdAt.toISOString(),
                    updatedAt: t.updatedAt.toISOString(),
                }
            }),
        }
    }
}
