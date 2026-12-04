import { Feature, IFeatureHandler } from '@shelfjs/features'

import { purchaseRequestScopeWhere } from '../../domains/requests/open-requests'
import { PrismaService } from '../../infrastructure/prisma'
import { RbacService } from '../../shared/services/rbac.service'
import { displayName } from '../attendance/schemas'
import {
    ListPendingPurchaseRequestsFeature,
    ListPendingPurchaseRequestsFeatureResponse,
} from './list-pending-purchase-requests.feature'
import { purchaseRequestDtoInclude, serializePurchaseRequest } from './schemas'

const LIMIT = 100

@Feature(ListPendingPurchaseRequestsFeature)
export class ListPendingPurchaseRequestsHandler
    implements
        IFeatureHandler<
            ListPendingPurchaseRequestsFeature,
            ListPendingPurchaseRequestsFeatureResponse
        >
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
    ) {}

    async execute(f: ListPendingPurchaseRequestsFeature) {
        const ctx = await this.rbac.resolveCoachScope({
            userId: f.invokerUserId,
            workspaceId: f.workspaceId,
            roleName: f.roleName,
            isSuperAdmin: f.isSuperAdmin,
        })
        // The inbox's purchase rule (domains/requests), without the section
        // gate: a request filed before «Абонемент» went off is still decided
        // here.
        const where = purchaseRequestScopeWhere({
            workspaceId: f.workspaceId,
            userId: ctx.userId,
            clubWide: this.rbac.canWriteAllGroups(ctx),
        })
        const [rows, total] = await Promise.all([
            this.prisma.subscriptionPurchaseRequest.findMany({
                where,
                orderBy: { createdAt: 'asc' },
                take: LIMIT,
                include: {
                    ...purchaseRequestDtoInclude,
                    user: {
                        select: { firstname: true, lastname: true, email: true },
                    },
                },
            }),
            // The list stops at LIMIT; the count does not.
            this.prisma.subscriptionPurchaseRequest.count({ where }),
        ])
        return {
            data: rows.map((r) => ({
                ...serializePurchaseRequest(r),
                memberName: displayName(r.user),
            })),
            total,
        }
    }
}
