import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import { AuditService } from '../../domains/audit/services/audit.service'
import { NotificationProducerService } from '../../domains/notifications/services/notification-producer.service'
import { RealtimeEmitter } from '../../domains/realtime/realtime-emitter.service'
import { PrismaService } from '../../infrastructure/prisma'
import { ConflictError } from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import { cap, loadClubVocabulary } from '../../shared/utils/club-vocabulary'
import { personName } from '../subscription-freeze-requests/freeze-request-utils'
import {
    DeclineSubscriptionPurchaseRequestFeature,
    DeclineSubscriptionPurchaseRequestFeatureResponse,
} from './decline-subscription-purchase-request.feature'
import { sendPurchaseRequestNotice } from './notify-purchase-request'
import {
    loadDecidablePurchaseRequest,
    RACE_MESSAGE,
} from './purchase-request-access'
import { closePurchaseRequestData } from './purchase-request-utils'
import { purchaseRequestDtoInclude, serializePurchaseRequest } from './schemas'

@Feature(DeclineSubscriptionPurchaseRequestFeature)
export class DeclineSubscriptionPurchaseRequestHandler
    implements
        IFeatureHandler<
            DeclineSubscriptionPurchaseRequestFeature,
            DeclineSubscriptionPurchaseRequestFeatureResponse
        >
{
    private readonly logger = new Logger(
        DeclineSubscriptionPurchaseRequestHandler.name,
    )

    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly audit: AuditService,
        private readonly notifications: NotificationProducerService,
        private readonly realtime: RealtimeEmitter,
    ) {}

    async execute(f: DeclineSubscriptionPurchaseRequestFeature) {
        const { row } = await loadDecidablePurchaseRequest(this.prisma, this.rbac, f)

        const comment = f.payload.comment || null
        const moved = await this.prisma.subscriptionPurchaseRequest.updateMany({
            where: { id: row.id, status: 'PENDING' },
            data: closePurchaseRequestData('DECLINED', {
                decidedById: f.invokerUserId,
                decidedAt: new Date(),
                decisionComment: comment,
            }),
        })
        if (moved.count !== 1) {
            throw new ConflictError({ message: RACE_MESSAGE })
        }

        const fresh =
            await this.prisma.subscriptionPurchaseRequest.findUniqueOrThrow({
                where: { id: row.id },
                include: purchaseRequestDtoInclude,
            })

        await this.audit.record({
            action: 'member.declinePurchaseRequest',
            targetType: 'member',
            targetId: row.userId,
            workspaceId: f.workspaceId,
            actorId: f.invokerUserId,
            metadata: {
                planName: row.plan.name,
                price: row.plan.price,
                currency: row.plan.currency,
                memberComment: row.comment,
                comment,
            },
        })

        this.realtime.invalidate(f.workspaceId, [
            'subscription',
            'purchase-requests',
            'requests',
        ])

        const v = await loadClubVocabulary(this.prisma, f.workspaceId)
        await sendPurchaseRequestNotice(this.notifications, this.logger, {
            kind: 'purchase.declined',
            refBase: `${row.id}:declined`,
            recipients: [row.userId],
            workspaceId: f.workspaceId,
            purchaseRequestId: row.id,
            memberUserId: row.userId,
            topic: 'Заявка на покупку отклонена',
            message: comment
                ? `${personName(fresh.decidedBy) ?? cap(v.coach.nom)}: «${comment}»`
                : `Если есть вопросы — свяжитесь с ${v.coach.ins} группы`,
        })

        return serializePurchaseRequest(fresh)
    }
}
