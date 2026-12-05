import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import { NotificationProducerService } from '../../domains/notifications/services/notification-producer.service'
import { RealtimeEmitter } from '../../domains/realtime/realtime-emitter.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertNotTester } from '../../shared/access/tester'
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import { vocabularyForWorkspaceType } from '../../shared/utils/club-vocabulary'
import { displayName } from '../attendance/schemas'
import {
    clubTakesOnlinePayments,
    loadBuyer,
    sectionDisabledError,
} from '../online-payments/load-buyer'
import {
    cashPurchaseBlockedReason,
    loadCashPurchasePlans,
} from './cash-purchase-plans'
import { sendPurchaseRequestNotice } from './notify-purchase-request'
import { findPurchaseRequestDeciders } from './purchase-request-recipients'
import { purchaseRequestedMessage } from './purchase-request-utils'
import {
    RequestSubscriptionPurchaseFeature,
    RequestSubscriptionPurchaseFeatureResponse,
} from './request-subscription-purchase.feature'
import { purchaseRequestDtoInclude, serializePurchaseRequest } from './schemas'

const isP2002 = (e: unknown): boolean =>
    typeof e === 'object' &&
    e !== null &&
    (e as { code?: string }).code === 'P2002'

// «Оставить заявку»: a member of a club without online payments asks to buy
// a tariff and pays in cash at the club; a coach approves it (which sells the
// abonement) or declines it.
@Feature(RequestSubscriptionPurchaseFeature)
export class RequestSubscriptionPurchaseHandler
    implements
        IFeatureHandler<
            RequestSubscriptionPurchaseFeature,
            RequestSubscriptionPurchaseFeatureResponse
        >
{
    private readonly logger = new Logger(RequestSubscriptionPurchaseHandler.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly notifications: NotificationProducerService,
        private readonly realtime: RealtimeEmitter,
    ) {}

    async execute(f: RequestSubscriptionPurchaseFeature) {
        await assertNotTester(this.prisma, f.invokerUserId)
        if (f.guardianId) await assertNotTester(this.prisma, f.guardianId)
        const { workspace, member } = await loadBuyer(this.prisma, {
            workspaceId: f.workspaceId,
            userId: f.invokerUserId,
        })
        if (!workspace.subscriptionEnabled) throw sectionDisabledError()
        if (f.invokerUserId === workspace.ownerId) {
            throw new BadRequestError({
                message: 'У владельца клуба доступ бессрочный, абонемент не нужен',
            })
        }
        if (!member) throw new NotFoundError({ message: 'Участник не найден' })
        // One way to buy: a club taking online payments sells in the app.
        if (await clubTakesOnlinePayments(this.prisma, f.workspaceId)) {
            throw new BadRequestError({
                message: 'В этом клубе абонемент можно оплатить онлайн в приложении',
            })
        }

        const plans = await loadCashPurchasePlans(this.prisma, {
            workspaceId: f.workspaceId,
            userId: f.invokerUserId,
        })
        const plan = plans.find((p) => p.id === f.payload.planId)
        if (!plan) {
            throw new NotFoundError({
                message: 'Этот тариф нельзя купить в приложении',
            })
        }
        const vocabulary = vocabularyForWorkspaceType(workspace.type)
        const blocked = cashPurchaseBlockedReason({
            plan,
            current: member.subscriptions,
            timezone: workspace.timezone,
            now: new Date(),
            vocabulary,
        })
        if (blocked) throw new BadRequestError({ message: blocked })

        let created
        try {
            created = await this.prisma.subscriptionPurchaseRequest.create({
                data: {
                    workspaceId: f.workspaceId,
                    userId: f.invokerUserId,
                    pendingUserId: f.invokerUserId,
                    planId: plan.id,
                    comment: f.payload.comment || null,
                },
                include: {
                    ...purchaseRequestDtoInclude,
                    user: {
                        select: { firstname: true, lastname: true, email: true },
                    },
                },
            })
        } catch (err) {
            if (!isP2002(err)) throw err
            throw new ConflictError({
                message: `Вы уже отправили заявку на покупку — дождитесь ответа ${vocabulary.coach.gen} или отмените её`,
            })
        }

        this.realtime.invalidate(f.workspaceId, [
            'subscription',
            'purchase-requests',
            'requests',
        ])

        // Best-effort as a whole: the request is already saved.
        try {
            const recipients = await findPurchaseRequestDeciders(this.prisma, {
                workspaceId: f.workspaceId,
                ownerId: workspace.ownerId,
                memberUserId: f.invokerUserId,
            })
            await sendPurchaseRequestNotice(this.notifications, this.logger, {
                kind: 'purchase.requested',
                refBase: `${created.id}:requested`,
                recipients,
                workspaceId: f.workspaceId,
                purchaseRequestId: created.id,
                memberUserId: f.invokerUserId,
                topic: 'Заявка на покупку абонемента',
                message: purchaseRequestedMessage({
                    memberName: displayName(created.user),
                    planName: created.plan.name,
                    price: created.plan.price,
                    currency: created.plan.currency,
                    comment: created.comment,
                }),
            })
        } catch (err) {
            this.logger.warn(
                `Purchase request notification failed: ${
                    err instanceof Error ? err.message : String(err)
                }`,
            )
        }

        return serializePurchaseRequest(created)
    }
}
