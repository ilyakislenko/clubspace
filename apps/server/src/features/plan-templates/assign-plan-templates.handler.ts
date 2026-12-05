import { Feature, IFeatureHandler } from '@shelfjs/features'

import { NotificationProducerService } from '../../domains/notifications/services/notification-producer.service'
import { PrismaService } from '../../infrastructure/prisma'
import { visibleMemberWhere } from '../../shared/access/tester'
import { BadRequestError, NotFoundError } from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import { cap, loadClubVocabulary } from '../../shared/utils/club-vocabulary'
import {
    AssignPlanTemplatesFeature,
    AssignPlanTemplatesFeatureResponse,
} from './assign-plan-templates.feature'
import { copyTemplatesToMember } from './plan-template-copy'
import {
    assignedTopic,
    MAX_ASSIGN_MEMBERS,
    STUDY_PLAN_ASSIGNED_KIND,
} from './plan-templates-utils'

/**
 * «Выдать план»: staff hand templates to members and/or whole groups. Each
 * person gets their own copies (made on the server — the member's consent or
 * app is not needed) and a notification that opens the plan. A coach hands
 * out only to members and groups they may write (their own groups); admin
 * scope to anyone in the club.
 */
@Feature(AssignPlanTemplatesFeature)
export class AssignPlanTemplatesHandler
    implements
        IFeatureHandler<AssignPlanTemplatesFeature, AssignPlanTemplatesFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly notifications: NotificationProducerService,
    ) {}

    async execute(f: AssignPlanTemplatesFeature): Promise<AssignPlanTemplatesFeatureResponse> {
        const { payload, workspaceId, invokerUserId } = f
        const ctx = await this.rbac.resolveCoachScope({
            userId: invokerUserId,
            workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        // Checked (and their titles read) up front; each member's copy reads
        // them again under the club's template lock.
        const templateIds = [...new Set(payload.templateIds)]
        const found = await this.prisma.studyPlanTemplate.findMany({
            where: { id: { in: templateIds }, workspaceId },
            select: { id: true, title: true },
        })
        if (found.length !== templateIds.length) {
            throw new NotFoundError({ message: 'Шаблон не найден' })
        }
        const titleOf = new Map(found.map((t) => [t.id, t.title]))

        const named = [...new Set(payload.userIds)]
        for (const userId of named) {
            await this.rbac.assertCanWriteMember(ctx, userId)
        }
        const groupIds = [...new Set(payload.groupIds)]
        for (const groupId of groupIds) {
            await this.rbac.assertCanWriteGroup(ctx, groupId)
        }
        // A group's students, never a platform tester (shared/access/tester.ts):
        // the coach sees how many got the plan.
        const inGroups = groupIds.length
            ? await this.prisma.groupMember.findMany({
                  where: { groupId: { in: groupIds }, ...visibleMemberWhere },
                  distinct: ['userId'],
                  select: { userId: true },
              })
            : []
        const targets = [...new Set([...named, ...inGroups.map((m) => m.userId)])]

        // People of this club: its active members and its owner (no member row).
        const members = await this.prisma.workspaceMember.findMany({
            where: { workspaceId, userId: { in: targets }, status: 'ACTIVE' },
            select: { userId: true },
        })
        const inClub = new Set(members.map((m) => m.userId))
        if (targets.includes(ctx.workspaceOwnerId)) inClub.add(ctx.workspaceOwnerId)
        if (named.some((id) => !inClub.has(id))) {
            throw new NotFoundError({ message: 'Участник не найден' })
        }
        const recipients = targets.filter((id) => inClub.has(id))
        if (recipients.length > MAX_ASSIGN_MEMBERS) {
            throw new BadRequestError({
                message: `За раз можно выдать не больше чем ${MAX_ASSIGN_MEMBERS} участникам`,
            })
        }

        const vocabulary = await loadClubVocabulary(this.prisma, workspaceId)
        const topic = assignedTopic(
            cap(vocabulary.coach.nom),
            templateIds.map((id) => titleOf.get(id)!),
        )
        // A retried request (same operationId) lands on the same copies and
        // so the same refId: the notification is not sent twice.
        const operation = payload.operationId ?? new Date().toISOString()
        let created = 0
        let updated = 0
        for (const userId of recipients) {
            const copies = await this.prisma.$transaction((tx) =>
                copyTemplatesToMember(tx, { workspaceId, userId, templateIds }),
            )
            created += copies.filter((c) => c.created).length
            updated += copies.filter((c) => !c.created).length
            if (userId === invokerUserId) continue
            const planId = copies[0].planId
            await this.notifications.notifyUser({
                userId,
                kind: STUDY_PLAN_ASSIGNED_KIND,
                refId: `${operation}:${planId}`,
                topic,
                message:
                    copies.length === 1
                        ? 'Он уже в «Мои планы»'
                        : 'Они уже в «Мои планы»',
                metadata: { planId, workspaceId },
                workspaceId,
                feature: 'videos',
            })
        }
        return { members: recipients.length, created, updated }
    }
}
