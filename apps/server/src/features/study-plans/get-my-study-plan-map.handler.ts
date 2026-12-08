import { Feature, IFeatureHandler } from '@shelfjs/features'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import {
    GetMyStudyPlanMapFeature,
    GetMyStudyPlanMapFeatureResponse,
} from './get-my-study-plan-map.feature'

type Edge = GetMyStudyPlanMapFeatureResponse['edges'][number]

@Feature(GetMyStudyPlanMapFeature)
export class GetMyStudyPlanMapHandler
    implements
        IFeatureHandler<GetMyStudyPlanMapFeature, GetMyStudyPlanMapFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly courseAccess: CourseAccessService,
    ) {}

    async execute({
        userId,
        workspaceId,
    }: GetMyStudyPlanMapFeature): Promise<GetMyStudyPlanMapFeatureResponse> {
        await assertActiveWorkspaceMembership(this.prisma, userId, workspaceId)
        const plans = await this.prisma.studyPlan.findMany({
            where: { userId, workspaceId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
                id: true,
                title: true,
                // The member's journal notes about each plan, in the same query.
                _count: { select: { journalEntries: { where: { userId } } } },
                items: {
                    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                    select: {
                        id: true,
                        title: true,
                        branch: true,
                        videoId: true,
                        startSec: true,
                        nextPlanId: true,
                    },
                },
            },
        })
        const ids = new Set(plans.map((p) => p.id))
        const links = plans.flatMap((plan) =>
            plan.items.flatMap((item, index) =>
                item.nextPlanId &&
                item.nextPlanId !== plan.id &&
                ids.has(item.nextPlanId)
                    ? [{ from: plan.id, to: item.nextPlanId, item, index }]
                    : [],
            ),
        )
        const watchable = await this.courseAccess.watchableVideoIds(
            workspaceId,
            userId,
            links.map((l) => l.item.videoId),
        )
        const order = new Map(plans.map((p, i) => [p.id, i]))
        const edges = new Map<string, Edge>()
        for (const { from, to, item, index } of links) {
            const key = `${from}>${to}`
            const edge = edges.get(key) ?? { fromPlanId: from, toPlanId: to, items: [] }
            edge.items.push({
                itemId: item.id,
                title: item.title,
                branch: item.branch,
                videoId: item.videoId,
                startSec: item.startSec,
                index,
                accessible: watchable.has(item.videoId),
            })
            edges.set(key, edge)
        }
        return {
            nodes: plans.map((p) => ({
                id: p.id,
                title: p.title,
                itemCount: p.items.length,
                myNotesCount: p._count.journalEntries,
            })),
            edges: [...edges.values()].sort(
                (a, b) =>
                    order.get(a.fromPlanId)! - order.get(b.fromPlanId)! ||
                    order.get(a.toPlanId)! - order.get(b.toPlanId)!,
            ),
        }
    }
}
