import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import {
    isWorkspaceEntitled,
    moduleEntitlementSelect,
} from '../../domains/billing/module-entitlement'
import { PaymentGatewayClient } from '../../domains/payments/payment-gateway.client'
import { PrismaService } from '../../infrastructure/prisma'
import { assertNotTester } from '../../shared/access/tester'
import {
    BadRequestError,
    ModuleNotEntitledError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import { localDateInTz } from '../attendance/attendance-utils'
import {
    loadReceiptEmail,
    NO_RECEIPT_EMAIL,
    payerOf,
    PENDING_REUSE_MS,
} from '../online-payments/load-buyer'
import { priceOnlineItem } from '../online-payments/price-online-item'
import { serializeMyPayment } from '../online-payments/schemas'
import { startProviderPayment } from '../online-payments/start-provider-payment'
import {
    PayEventRegistrationOnlineFeature,
    PayEventRegistrationOnlineFeatureResponse,
} from './pay-event-registration-online.feature'

// The member pays their event ticket online through the club's provider (a
// guardian for a child via X-Act-As): only a held place (BOOKED), unpaid, of
// a paid event, in a club with a connected provider. The price is the event's
// on the server, priced by priceOnlineItem (the family discount when it
// covers events, a promo code) — exactly the quote or refused. A repeated tap
// returns the pending payment at the same price. The ticket is marked paid
// only by the webhook
// (PaymentActivationService → EventRegistrationService.markPaidOnlineInTx).
@Feature(PayEventRegistrationOnlineFeature)
export class PayEventRegistrationOnlineHandler
    implements
        IFeatureHandler<
            PayEventRegistrationOnlineFeature,
            PayEventRegistrationOnlineFeatureResponse
        >
{
    private readonly logger = new Logger(PayEventRegistrationOnlineHandler.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly gateway: PaymentGatewayClient,
    ) {}

    async execute(
        f: PayEventRegistrationOnlineFeature,
    ): Promise<PayEventRegistrationOnlineFeatureResponse> {
        await assertNotTester(this.prisma, f.invokerUserId)
        if (f.actorUserId !== f.invokerUserId) {
            await assertNotTester(this.prisma, f.actorUserId)
        }
        const [workspace, settings, registration] = await Promise.all([
            this.prisma.workspace.findUnique({
                where: { id: f.workspaceId },
                select: {
                    name: true,
                    timezone: true,
                    ...moduleEntitlementSelect('ONLINE_PAYMENTS'),
                },
            }),
            this.prisma.workspacePaymentSettings.findUnique({
                where: { workspaceId: f.workspaceId },
            }),
            this.prisma.eventRegistration.findFirst({
                where: {
                    id: f.registrationId,
                    workspaceId: f.workspaceId,
                    userId: f.invokerUserId,
                },
                include: {
                    event: {
                        select: { id: true, title: true, price: true, currency: true },
                    },
                },
            }),
        ])
        if (!workspace) throw new NotFoundError({ message: 'Клуб не найден' })
        if (!registration) {
            throw new NotFoundError({ message: 'Запись не найдена' })
        }
        if (!settings) {
            throw new BadRequestError({
                message: 'Клуб не принимает онлайн-оплату — оплатите билет в клубе',
            })
        }
        if (!isWorkspaceEntitled(workspace)) {
            throw new ModuleNotEntitledError({
                module: 'ONLINE_PAYMENTS',
                message:
                    'Онлайн-оплата в этом клубе сейчас недоступна. Оплатите билет в клубе.',
            })
        }
        const { event } = registration
        if (event.price === null || event.price <= 0) {
            throw new BadRequestError({
                message: 'Событие бесплатное — оплачивать не нужно',
            })
        }
        if (registration.isPaid) {
            throw new BadRequestError({ message: 'Билет уже оплачен' })
        }
        // Money is taken for a place only; the webhook checks it again.
        if (registration.status !== 'BOOKED') {
            throw new BadRequestError({
                message:
                    registration.status === 'WAITLISTED'
                        ? 'Вы в листе ожидания — оплатить можно, когда освободится место'
                        : 'Запись отменена',
            })
        }

        // A repeated tap (or a member back from the provider's page without
        // paying) gets the same payment instead of a second one — at the same
        // price; a code added since makes a new one. Only the same payer's:
        // the other parent gets their own page and receipt.
        const now = new Date()
        const payerUserId = payerOf(f.invokerUserId, f.actorUserId)
        const recent = await this.prisma.payment.findFirst({
            where: {
                workspaceId: f.workspaceId,
                eventRegistrationId: registration.id,
                payerUserId,
                provider: settings.provider,
                status: 'PENDING',
                confirmationUrl: { not: null },
                createdAt: { gte: new Date(now.getTime() - PENDING_REUSE_MS) },
            },
            orderBy: { createdAt: 'desc' },
        })
        const price = await priceOnlineItem(this.prisma, {
            workspaceId: f.workspaceId,
            userId: f.invokerUserId,
            item: { planId: null, eventId: event.id, listPrice: event.price, currency: event.currency },
            promoCode: f.payload.promoCode,
            now,
            today: localDateInTz(now, workspace.timezone),
            excludePaymentId: recent?.id,
        })
        if (price.refusal) throw new BadRequestError({ message: price.refusal })
        if (
            recent?.confirmationUrl &&
            recent.amount === price.amount &&
            recent.discountId === price.discountId
        ) {
            return {
                payment: serializeMyPayment(recent),
                confirmationUrl: recent.confirmationUrl,
            }
        }

        // The receipt goes to the member — or to the guardian paying for a
        // child (a child profile has no e-mail).
        const email = await loadReceiptEmail(this.prisma, {
            holderId: f.invokerUserId,
            actorId: f.actorUserId,
        })
        if (email === null) throw new BadRequestError({ message: NO_RECEIPT_EMAIL })

        return startProviderPayment(
            { prisma: this.prisma, gateway: this.gateway, logger: this.logger },
            {
                settings,
                workspaceId: f.workspaceId,
                userId: f.invokerUserId,
                payerUserId,
                planId: null,
                eventRegistrationId: registration.id,
                planName: event.title,
                amount: price.amount,
                listPrice: price.listPrice,
                discountId: price.discountId,
                discountName: price.discountName,
                discountAmount: price.discountAmount,
                currency: event.currency,
                description: `Билет «${event.title}» — ${workspace.name}`,
                itemName: `Билет «${event.title}»`,
                customerEmail: email,
            },
        )
    }
}
