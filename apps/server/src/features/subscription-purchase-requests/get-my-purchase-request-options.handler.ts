import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { vocabularyForWorkspaceType } from '../../shared/utils/club-vocabulary'
import { clubTakesOnlinePayments, loadBuyer } from '../online-payments/load-buyer'
import {
    cashPurchaseBlockedReason,
    loadCashPurchasePlans,
} from './cash-purchase-plans'
import {
    GetMyPurchaseRequestOptionsFeature,
    GetMyPurchaseRequestOptionsFeatureResponse,
} from './get-my-purchase-request-options.feature'
import { visiblePurchaseRequest } from './purchase-request-utils'
import { purchaseRequestDtoInclude, serializePurchaseRequest } from './schemas'

// What the member's «Купить абонемент» block shows. Read on every
// subscription screen refresh (and on the lock screen), so a club with the
// section off, an owner or a club selling online answers an empty list
// rather than an error. A request already filed is shown either way, so it
// can still be followed or withdrawn.
@Feature(GetMyPurchaseRequestOptionsFeature)
export class GetMyPurchaseRequestOptionsHandler
    implements
        IFeatureHandler<
            GetMyPurchaseRequestOptionsFeature,
            GetMyPurchaseRequestOptionsFeatureResponse
        >
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(
        f: GetMyPurchaseRequestOptionsFeature,
    ): Promise<GetMyPurchaseRequestOptionsFeatureResponse> {
        const { workspace, member } = await loadBuyer(this.prisma, f)
        if (!member) return { available: false, plans: [], request: null }

        const now = new Date()
        const [latest, online] = await Promise.all([
            this.prisma.subscriptionPurchaseRequest.findFirst({
                where: { workspaceId: f.workspaceId, userId: f.userId },
                orderBy: { createdAt: 'desc' },
                include: purchaseRequestDtoInclude,
            }),
            clubTakesOnlinePayments(this.prisma, f.workspaceId),
        ])
        const shown = visiblePurchaseRequest(latest, now)
        const request = shown ? serializePurchaseRequest(shown) : null

        if (!workspace.subscriptionEnabled || online) {
            return { available: false, plans: [], request }
        }
        const plans = await loadCashPurchasePlans(this.prisma, f)
        const vocabulary = vocabularyForWorkspaceType(workspace.type)
        return {
            available: true,
            plans: plans.map(({ directions, ...p }) => ({
                ...p,
                directions: directions.map((d) => d.direction),
                blockedReason: cashPurchaseBlockedReason({
                    plan: { directions },
                    current: member.subscriptions,
                    timezone: workspace.timezone,
                    now,
                    vocabulary,
                }),
            })),
            request,
        }
    }
}
