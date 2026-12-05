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

import { AllowExpiredAccess } from '../../shared/decorators/allow-expired-access.decorator'
import {
    CurrentUser,
    type CurrentUserPayload,
} from '../../shared/decorators/current-user.decorator'
import { AuthGuard } from '../../shared/guards/auth.guard'
import { RoleGuard } from '../../shared/guards/role.guard'
import { WorkspaceMemberGuard } from '../../shared/guards/workspace-member.guard'
import {
    CancelSubscriptionPurchaseRequestFeature,
    type CancelSubscriptionPurchaseRequestFeatureResponse,
} from './cancel-subscription-purchase-request.feature'
import {
    GetMyPurchaseRequestOptionsFeature,
    GetMyPurchaseRequestOptionsOutputSchema,
    type GetMyPurchaseRequestOptionsFeatureResponse,
} from './get-my-purchase-request-options.feature'
import {
    RequestSubscriptionPurchaseFeature,
    RequestSubscriptionPurchaseFeatureOutputSchema,
    RequestSubscriptionPurchaseInputSchema,
    type RequestSubscriptionPurchaseFeatureResponse,
} from './request-subscription-purchase.feature'

class MyPurchaseRequestOptionsOutput extends createZodDto(
    GetMyPurchaseRequestOptionsOutputSchema,
) {}
class RequestSubscriptionPurchaseInput extends createZodDto(
    RequestSubscriptionPurchaseInputSchema,
) {}
class SubscriptionPurchaseRequestOutput extends createZodDto(
    RequestSubscriptionPurchaseFeatureOutputSchema,
) {}

// A member's own cash purchase requests — member-scoped, no @Roles. Like
// «Оплатить онлайн», open to a member whose access ran out (the lock screen
// offers it: buying is how access comes back) and act-as for a child. The
// section switch is checked in the handlers: the read answers empty, and
// withdrawing a request always works.
@Controller('workspaces/:workspaceId/me/purchase-requests')
@UseGuards(AuthGuard, WorkspaceMemberGuard, RoleGuard)
export class MyPurchaseRequestsController {
    constructor(private bus: FeaturesBus) {}

    @Get()
    @AllowExpiredAccess()
    @ZodResponse({ type: MyPurchaseRequestOptionsOutput })
    async getMyPurchaseRequestOptions(
        @Param('workspaceId') workspaceId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            GetMyPurchaseRequestOptionsFeature,
            GetMyPurchaseRequestOptionsFeatureResponse
        >(new GetMyPurchaseRequestOptionsFeature(workspaceId, user.userId))
    }

    @Post()
    @AllowExpiredAccess()
    @ZodResponse({ type: SubscriptionPurchaseRequestOutput })
    async requestSubscriptionPurchase(
        @Param('workspaceId') workspaceId: string,
        @Body() body: RequestSubscriptionPurchaseInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            RequestSubscriptionPurchaseFeature,
            RequestSubscriptionPurchaseFeatureResponse
        >(
            new RequestSubscriptionPurchaseFeature(
                body,
                workspaceId,
                user.userId,
                user.guardianId ?? null,
            ),
        )
    }

    @Post(':requestId/cancel')
    @AllowExpiredAccess()
    @ZodResponse({ type: SubscriptionPurchaseRequestOutput })
    async cancelSubscriptionPurchaseRequest(
        @Param('workspaceId') workspaceId: string,
        @Param('requestId', ParseUUIDPipe) requestId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            CancelSubscriptionPurchaseRequestFeature,
            CancelSubscriptionPurchaseRequestFeatureResponse
        >(
            new CancelSubscriptionPurchaseRequestFeature(
                workspaceId,
                requestId,
                user.userId,
            ),
        )
    }
}
