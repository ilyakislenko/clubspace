import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import { formatMoney } from '../../domains/analytics/money'
import { AuditService } from '../../domains/audit/services/audit.service'
import { NotificationProducerService } from '../../domains/notifications/services/notification-producer.service'
import {
    onlineGrantAbonementSelect,
    onlineGrantStart,
    sameScopeAbonements,
} from '../../domains/payments/online-grant-start'
import { RealtimeEmitter } from '../../domains/realtime/realtime-emitter.service'
import { currentSubscriptionWhere } from '../../domains/subscriptions/current-subscriptions'
import { SubscriptionService } from '../../domains/subscriptions/services/subscription.service'
import { PrismaService } from '../../infrastructure/prisma'
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import { vocabularyForWorkspaceType } from '../../shared/utils/club-vocabulary'
import { formatRuDate } from '../../shared/utils/format-ru-date'
import { localDateInTz } from '../attendance/attendance-utils'
import { serializeSubscription } from '../member-subscriptions/schemas'
import {
    ApproveSubscriptionPurchaseRequestFeature,
    ApproveSubscriptionPurchaseRequestFeatureResponse,
} from './approve-subscription-purchase-request.feature'
import { sendPurchaseRequestNotice } from './notify-purchase-request'
import {
    loadDecidablePurchaseRequest,
    RACE_MESSAGE,
} from './purchase-request-access'
import { closePurchaseRequestData } from './purchase-request-utils'
import { purchaseRequestDtoInclude, serializePurchaseRequest } from './schemas'

// Approving sells the abonement the way a coach's «Оформить абонемент» does
// (SubscriptionService.grantFromPlanInTx, source MANUAL), recorded as paid in
// cash at the tariff price by the approver. It starts like an online purchase
// would: now (or on the first visit), or back-to-back after a live abonement
// of the same directions.
@Feature(ApproveSubscriptionPurchaseRequestFeature)
export class ApproveSubscriptionPurchaseRequestHandler
    implements
        IFeatureHandler<
            ApproveSubscriptionPurchaseRequestFeature,
            ApproveSubscriptionPurchaseRequestFeatureResponse
        >
{
    private readonly logger = new Logger(
        ApproveSubscriptionPurchaseRequestHandler.name,
    )

    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
        private readonly subscriptions: SubscriptionService,
        private readonly audit: AuditService,
        private readonly notifications: NotificationProducerService,
        private readonly realtime: RealtimeEmitter,
    ) {}

    async execute(f: ApproveSubscriptionPurchaseRequestFeature) {
        const { row, clubWide } = await loadDecidablePurchaseRequest(
            this.prisma,
            this.rbac,
            f,
        )
        // Archived tariffs stay sellable only by an admin, as in a direct sale.
        if (!clubWide && !row.plan.isActive) {
            throw new BadRequestError({
                message: 'Этот тариф в архиве — отклоните заявку',
            })
        }
        const tz = row.workspace.timezone
        const now = new Date()

        // One transaction: if the sale is refused (a live pack with classes
        // left…), the claim rolls back and the request stays PENDING.
        const { request, subscription, accessUntil } =
            await this.prisma.$transaction(async (tx) => {
                const claimed = await tx.subscriptionPurchaseRequest.updateMany({
                    where: { id: row.id, status: 'PENDING' },
                    data: closePurchaseRequestData('APPROVED', {
                        decidedById: f.invokerUserId,
                        decidedAt: now,
                    }),
                })
                if (claimed.count !== 1) {
                    throw new ConflictError({ message: RACE_MESSAGE })
                }
                const member = await tx.workspaceMember.findFirst({
                    where: { workspaceId: f.workspaceId, userId: row.userId },
                    select: {
                        id: true,
                        subscriptions: {
                            where: currentSubscriptionWhere(now),
                            select: onlineGrantAbonementSelect,
                        },
                    },
                })
                if (!member) {
                    throw new NotFoundError({ message: 'Участник не найден' })
                }
                const start = onlineGrantStart(
                    sameScopeAbonements(
                        member.subscriptions,
                        row.plan.directions.map((d) => d.directionId),
                    ),
                    tz,
                    now,
                    vocabularyForWorkspaceType(row.workspace.type),
                )
                if (start.kind === 'blocked') {
                    throw new BadRequestError({ message: start.message })
                }
                const granted = await this.subscriptions.grantFromPlanInTx(tx, {
                    workspaceId: f.workspaceId,
                    workspaceMemberId: member.id,
                    planId: row.planId,
                    startDate: start.kind === 'renewal' ? start.startDate : undefined,
                    now,
                    amountPaid: row.plan.price,
                    listPrice: row.plan.price,
                    pricedById: f.invokerUserId,
                    paid: true,
                    paymentMethod: 'CASH',
                    markedPaidById: f.invokerUserId,
                    source: 'MANUAL',
                })
                const fresh = await tx.subscriptionPurchaseRequest.update({
                    where: { id: row.id },
                    data: { subscriptionId: granted.subscription.id },
                    include: purchaseRequestDtoInclude,
                })
                return { request: fresh, ...granted }
            })

        await this.audit.record({
            action: 'member.approvePurchaseRequest',
            targetType: 'member',
            targetId: row.userId,
            workspaceId: f.workspaceId,
            actorId: f.invokerUserId,
            metadata: {
                subscriptionId: subscription.id,
                planName: row.plan.name,
                amount: subscription.amountPaid,
                currency: subscription.currency,
                method: subscription.paymentMethod,
                comment: row.comment,
                // Club-local days, like the dates on the abonement card.
                startDate: subscription.startDate
                    ? localDateInTz(subscription.startDate, tz)
                    : null,
                endDate: subscription.endDate
                    ? localDateInTz(subscription.endDate, tz)
                    : null,
                accessUntil: accessUntil ? accessUntil.toISOString() : null,
            },
        })

        // Sold as paid: a new row in «Платежи».
        this.realtime.invalidate(f.workspaceId, [
            'members',
            'subscription',
            'payments',
            'purchase-requests',
            'requests',
        ])

        const until = subscription.endDate
            ? ` Действует до ${formatRuDate(subscription.endDate, tz)}.`
            : ''
        await sendPurchaseRequestNotice(this.notifications, this.logger, {
            kind: 'purchase.approved',
            refBase: `${row.id}:approved`,
            recipients: [row.userId],
            workspaceId: f.workspaceId,
            purchaseRequestId: row.id,
            memberUserId: row.userId,
            topic: 'Абонемент активирован',
            message: `Абонемент «${row.plan.name}» оформлен, оплата ${formatMoney(subscription.amountPaid, subscription.currency)} наличными принята.${until}`,
        })

        return {
            request: serializePurchaseRequest(request),
            subscription: serializeSubscription(subscription),
            accessUntil: accessUntil ? accessUntil.toISOString() : null,
        }
    }
}
