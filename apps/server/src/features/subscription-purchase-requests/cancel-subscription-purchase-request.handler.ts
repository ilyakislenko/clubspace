import { Feature, IFeatureHandler } from '@shelfjs/features'

import { RealtimeEmitter } from '../../domains/realtime/realtime-emitter.service'
import { PrismaService } from '../../infrastructure/prisma'
import {
    ConflictError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import {
    CancelSubscriptionPurchaseRequestFeature,
    CancelSubscriptionPurchaseRequestFeatureResponse,
} from './cancel-subscription-purchase-request.feature'
import { closePurchaseRequestData } from './purchase-request-utils'
import { purchaseRequestDtoInclude, serializePurchaseRequest } from './schemas'

const DECIDED_MESSAGE = 'Заявку уже рассмотрели — отменить её нельзя'

@Feature(CancelSubscriptionPurchaseRequestFeature)
export class CancelSubscriptionPurchaseRequestHandler
    implements
        IFeatureHandler<
            CancelSubscriptionPurchaseRequestFeature,
            CancelSubscriptionPurchaseRequestFeatureResponse
        >
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly realtime: RealtimeEmitter,
    ) {}

    async execute(f: CancelSubscriptionPurchaseRequestFeature) {
        const where = {
            id: f.requestId,
            workspaceId: f.workspaceId,
            userId: f.invokerUserId,
        }
        // Scoped to the caller, so another member's request reads as missing.
        const row = await this.prisma.subscriptionPurchaseRequest.findFirst({
            where,
            include: purchaseRequestDtoInclude,
        })
        if (!row) {
            throw new NotFoundError({ message: 'Заявка на покупку не найдена' })
        }
        if (row.status === 'CANCELLED') return serializePurchaseRequest(row)
        if (row.status !== 'PENDING') {
            throw new ConflictError({ message: DECIDED_MESSAGE })
        }

        const moved = await this.prisma.subscriptionPurchaseRequest.updateMany({
            where: { id: row.id, status: 'PENDING' },
            data: closePurchaseRequestData('CANCELLED'),
        })
        const fresh =
            await this.prisma.subscriptionPurchaseRequest.findFirstOrThrow({
                where,
                include: purchaseRequestDtoInclude,
            })
        if (moved.count === 0) {
            // Lost a race: it is either already cancelled or was decided.
            if (fresh.status === 'CANCELLED') return serializePurchaseRequest(fresh)
            throw new ConflictError({ message: DECIDED_MESSAGE })
        }

        this.realtime.invalidate(f.workspaceId, [
            'subscription',
            'purchase-requests',
            'requests',
        ])
        return serializePurchaseRequest(fresh)
    }
}
