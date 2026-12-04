import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Put,
    UseGuards,
} from '@nestjs/common'
import { FeaturesBus } from '@shelfjs/features'
import { createZodDto, ZodResponse } from 'nestjs-zod'

import {
    CurrentUser,
    type CurrentUserPayload,
} from '../../shared/decorators/current-user.decorator'
import { COACHING_ROLES, Roles } from '../../shared/decorators/roles.decorator'
import { AuthGuard } from '../../shared/guards/auth.guard'
import { RoleGuard } from '../../shared/guards/role.guard'
import { WorkspaceMemberGuard } from '../../shared/guards/workspace-member.guard'
import {
    AddPlanTemplateToMyPlansFeature,
    AddPlanTemplateToMyPlansFeatureOutputSchema,
    AddPlanTemplateToMyPlansFeatureResponse,
} from './add-plan-template-to-my-plans.feature'
import {
    AssignPlanTemplatesFeature,
    AssignPlanTemplatesFeatureInputSchema,
    AssignPlanTemplatesFeatureOutputSchema,
    AssignPlanTemplatesFeatureResponse,
} from './assign-plan-templates.feature'
import {
    CreatePlanTemplateFeature,
    CreatePlanTemplateFeatureInputSchema,
    CreatePlanTemplateFeatureOutputSchema,
    CreatePlanTemplateFeatureResponse,
} from './create-plan-template.feature'
import {
    DeletePlanTemplateFeature,
    DeletePlanTemplateFeatureOutputSchema,
    DeletePlanTemplateFeatureResponse,
} from './delete-plan-template.feature'
import {
    GetPlanTemplateFeature,
    GetPlanTemplateFeatureOutputSchema,
    GetPlanTemplateFeatureResponse,
} from './get-plan-template.feature'
import {
    ListPlanTemplatesFeature,
    ListPlanTemplatesFeatureOutputSchema,
    ListPlanTemplatesFeatureResponse,
} from './list-plan-templates.feature'
import {
    PublishStudyPlanTemplateFeature,
    PublishStudyPlanTemplateFeatureInputSchema,
    PublishStudyPlanTemplateFeatureOutputSchema,
    PublishStudyPlanTemplateFeatureResponse,
} from './publish-study-plan-template.feature'
import {
    ReorderPlanTemplatesFeature,
    ReorderPlanTemplatesFeatureInputSchema,
    ReorderPlanTemplatesFeatureOutputSchema,
    ReorderPlanTemplatesFeatureResponse,
} from './reorder-plan-templates.feature'
import {
    ReplacePlanTemplateItemsFeature,
    ReplacePlanTemplateItemsFeatureInputSchema,
    ReplacePlanTemplateItemsFeatureOutputSchema,
    ReplacePlanTemplateItemsFeatureResponse,
} from './replace-plan-template-items.feature'
import {
    UpdatePlanTemplateFeature,
    UpdatePlanTemplateFeatureInputSchema,
    UpdatePlanTemplateFeatureOutputSchema,
    UpdatePlanTemplateFeatureResponse,
} from './update-plan-template.feature'

class ListPlanTemplatesOutput extends createZodDto(ListPlanTemplatesFeatureOutputSchema) {}
class GetPlanTemplateOutput extends createZodDto(GetPlanTemplateFeatureOutputSchema) {}
class CreatePlanTemplateInput extends createZodDto(CreatePlanTemplateFeatureInputSchema) {}
class CreatePlanTemplateOutput extends createZodDto(CreatePlanTemplateFeatureOutputSchema) {}
class UpdatePlanTemplateInput extends createZodDto(UpdatePlanTemplateFeatureInputSchema) {}
class UpdatePlanTemplateOutput extends createZodDto(UpdatePlanTemplateFeatureOutputSchema) {}
class ReplacePlanTemplateItemsInput extends createZodDto(
    ReplacePlanTemplateItemsFeatureInputSchema,
) {}
class ReplacePlanTemplateItemsOutput extends createZodDto(
    ReplacePlanTemplateItemsFeatureOutputSchema,
) {}
class DeletePlanTemplateOutput extends createZodDto(DeletePlanTemplateFeatureOutputSchema) {}
class ReorderPlanTemplatesInput extends createZodDto(ReorderPlanTemplatesFeatureInputSchema) {}
class ReorderPlanTemplatesOutput extends createZodDto(
    ReorderPlanTemplatesFeatureOutputSchema,
) {}
class PublishStudyPlanTemplateInput extends createZodDto(
    PublishStudyPlanTemplateFeatureInputSchema,
) {}
class PublishStudyPlanTemplateOutput extends createZodDto(
    PublishStudyPlanTemplateFeatureOutputSchema,
) {}
class AssignPlanTemplatesInput extends createZodDto(AssignPlanTemplatesFeatureInputSchema) {}
class AssignPlanTemplatesOutput extends createZodDto(
    AssignPlanTemplatesFeatureOutputSchema,
) {}
class AddPlanTemplateToMyPlansOutput extends createZodDto(
    AddPlanTemplateToMyPlansFeatureOutputSchema,
) {}

// «Планы клуба»: ready-made study plans of the club. Every member browses
// them and adds one to «Мои планы»; staff (COACHING_ROLES) write them and
// hand them out. Each handler re-checks the caller.
@Controller('workspaces/:workspaceId/plan-templates')
@UseGuards(AuthGuard, WorkspaceMemberGuard, RoleGuard)
export class PlanTemplatesController {
    constructor(private bus: FeaturesBus) {}

    @Get()
    @ZodResponse({ type: ListPlanTemplatesOutput })
    async listPlanTemplates(
        @Param('workspaceId') workspaceId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            ListPlanTemplatesFeature,
            ListPlanTemplatesFeatureResponse
        >(
            new ListPlanTemplatesFeature(
                workspaceId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Post()
    @HttpCode(HttpStatus.OK)
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: CreatePlanTemplateOutput })
    async createPlanTemplate(
        @Param('workspaceId') workspaceId: string,
        @Body() body: CreatePlanTemplateInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            CreatePlanTemplateFeature,
            CreatePlanTemplateFeatureResponse
        >(
            new CreatePlanTemplateFeature(
                body,
                workspaceId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Put('order')
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: ReorderPlanTemplatesOutput })
    async reorderPlanTemplates(
        @Param('workspaceId') workspaceId: string,
        @Body() body: ReorderPlanTemplatesInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            ReorderPlanTemplatesFeature,
            ReorderPlanTemplatesFeatureResponse
        >(
            new ReorderPlanTemplatesFeature(
                body,
                workspaceId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Post('assign')
    @HttpCode(HttpStatus.OK)
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: AssignPlanTemplatesOutput })
    async assignPlanTemplates(
        @Param('workspaceId') workspaceId: string,
        @Body() body: AssignPlanTemplatesInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            AssignPlanTemplatesFeature,
            AssignPlanTemplatesFeatureResponse
        >(
            new AssignPlanTemplatesFeature(
                body,
                workspaceId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Post('from-plan/:planId')
    @HttpCode(HttpStatus.OK)
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: PublishStudyPlanTemplateOutput })
    async publishStudyPlanTemplate(
        @Param('workspaceId') workspaceId: string,
        @Param('planId', ParseUUIDPipe) planId: string,
        @Body() body: PublishStudyPlanTemplateInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            PublishStudyPlanTemplateFeature,
            PublishStudyPlanTemplateFeatureResponse
        >(
            new PublishStudyPlanTemplateFeature(
                body,
                workspaceId,
                planId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Get(':templateId')
    @ZodResponse({ type: GetPlanTemplateOutput })
    async getPlanTemplate(
        @Param('workspaceId') workspaceId: string,
        @Param('templateId', ParseUUIDPipe) templateId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<GetPlanTemplateFeature, GetPlanTemplateFeatureResponse>(
            new GetPlanTemplateFeature(workspaceId, templateId, user.userId),
        )
    }

    @Patch(':templateId')
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: UpdatePlanTemplateOutput })
    async updatePlanTemplate(
        @Param('workspaceId') workspaceId: string,
        @Param('templateId', ParseUUIDPipe) templateId: string,
        @Body() body: UpdatePlanTemplateInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            UpdatePlanTemplateFeature,
            UpdatePlanTemplateFeatureResponse
        >(
            new UpdatePlanTemplateFeature(
                body,
                workspaceId,
                templateId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Put(':templateId/items')
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: ReplacePlanTemplateItemsOutput })
    async replacePlanTemplateItems(
        @Param('workspaceId') workspaceId: string,
        @Param('templateId', ParseUUIDPipe) templateId: string,
        @Body() body: ReplacePlanTemplateItemsInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            ReplacePlanTemplateItemsFeature,
            ReplacePlanTemplateItemsFeatureResponse
        >(
            new ReplacePlanTemplateItemsFeature(
                body,
                workspaceId,
                templateId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    @Delete(':templateId')
    @Roles(COACHING_ROLES)
    @ZodResponse({ type: DeletePlanTemplateOutput })
    async deletePlanTemplate(
        @Param('workspaceId') workspaceId: string,
        @Param('templateId', ParseUUIDPipe) templateId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            DeletePlanTemplateFeature,
            DeletePlanTemplateFeatureResponse
        >(
            new DeletePlanTemplateFeature(
                workspaceId,
                templateId,
                user.userId,
                user.role?.name ?? null,
                user.isSuperAdmin,
            ),
        )
    }

    // A member's own copy in «Мои планы» (X-Act-As: a guardian adds it for
    // the child, like the child's other plan routes).
    @Post(':templateId/add-to-my-plans')
    @HttpCode(HttpStatus.OK)
    @ZodResponse({ type: AddPlanTemplateToMyPlansOutput })
    async addPlanTemplateToMyPlans(
        @Param('workspaceId') workspaceId: string,
        @Param('templateId', ParseUUIDPipe) templateId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            AddPlanTemplateToMyPlansFeature,
            AddPlanTemplateToMyPlansFeatureResponse
        >(new AddPlanTemplateToMyPlansFeature(workspaceId, templateId, user.userId))
    }
}
