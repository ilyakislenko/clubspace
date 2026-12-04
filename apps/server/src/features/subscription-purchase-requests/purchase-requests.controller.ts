import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Post,
    UseGuards,
} from '@nestjs/common'
import { FeaturesBus } from '@shelfjs/features'
import { createZodDto, ZodResponse } from 'nestjs-zod'

import {
    CurrentUser,
    type CurrentUserPayload,
} from '../../shared/decorators/current-user.decorator'
import { COACHING_ROLES, Roles, STAFF_ROLES } from '../../shared/decorators/roles.decorator'
import { AuthGuard } from '../../shared/guards/auth.guard'
import { RoleGuard } from '../../shared/guards/role.guard'
import { WorkspaceMemberGuard } from '../../shared/guards/workspace-member.guard'
import {
    ApproveSubscriptionPurchaseRequestFeature,
    ApproveSubscriptionPurchaseRequestFeatureOutputSchema,
    type ApproveSubscriptionPurchaseRequestFeatureResponse,
} from './approve-subscription-purchase-request.feature'
import {
    DeclineSubscriptionPurchaseRequestFeature,
    DeclineSubscriptionPurchaseRequestFeatureOutputSchema,
    DeclineSubscriptionPurchaseRequestInputSchema,
    type DeclineSubscriptionPurchaseRequestFeatureResponse,
} from './decline-subscription-purchase-request.feature'
import {
    ListPendingPurchaseRequestsFeature,
    ListPendingPurchaseRequestsFeatureOutputSchema,
    type ListPendingPurchaseRequestsFeatureResponse,
} from './list-pending-purchase-requests.feature'

class PendingPurchaseRequestsOutput extends createZodDto(
    ListPendingPurchaseRequestsFeatureOutputSchema,
) {}
class ApproveSubscriptionPurchaseRequestOutput extends createZodDto(
    ApproveSubscriptionPurchaseRequestFeatureOutputSchema,
) {}
class DeclineSubscriptionPurchaseRequestInput extends createZodDto(
    DeclineSubscriptionPurchaseRequestInputSchema,
) {}
class DecidedPurchaseRequestOutput extends createZodDto(
    DeclineSubscriptionPurchaseRequestFeatureOutputSchema,
) {}

// Staff side of cash purchase requests. Deciding is checked in the handlers
// (a coach decides only members they may sell an abonement to).
@Controller('workspaces/:workspaceId/purchase-requests')
@UseGuards(AuthGuard, WorkspaceMemberGuard, RoleGuard)
export class PurchaseRequestsController {
    constructor(private bus: FeaturesBus) {}

    @Get()
    @Roles(STAFF_ROLES)
    @ZodResponse({ type: PendingPurchaseRequestsOutput })
    async listPendingPurchaseRequests(
        @Param('workspaceId') workspaceId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            ListPendingPurchaseRequestsFeature,
            ListPendingPurchaseRequestsFeatureResponse
        >(
            new ListPendingPurchaseRequestsFeature(
                workspaceId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Post(':requestId/approve')
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: ApproveSubscriptionPurchaseRequestOutput })
    async approveSubscriptionPurchaseRequest(
        @Param('workspaceId') workspaceId: string,
        @Param('requestId', ParseUUIDPipe) requestId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            ApproveSubscriptionPurchaseRequestFeature,
            ApproveSubscriptionPurchaseRequestFeatureResponse
        >(
            new ApproveSubscriptionPurchaseRequestFeature(
                workspaceId,
                requestId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Post(':requestId/decline')
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: DecidedPurchaseRequestOutput })
    async declineSubscriptionPurchaseRequest(
        @Param('workspaceId') workspaceId: string,
        @Param('requestId', ParseUUIDPipe) requestId: string,
        @Body() body: DeclineSubscriptionPurchaseRequestInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            DeclineSubscriptionPurchaseRequestFeature,
            DeclineSubscriptionPurchaseRequestFeatureResponse
        >(
            new DeclineSubscriptionPurchaseRequestFeature(
                body,
                workspaceId,
                requestId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }
}
