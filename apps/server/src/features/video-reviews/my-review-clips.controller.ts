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
    UseGuards,
} from '@nestjs/common'
import { FeaturesBus } from '@shelfjs/features'
import { createZodDto, ZodResponse } from 'nestjs-zod'

import {
    CurrentUser,
    type CurrentUserPayload,
} from '../../shared/decorators/current-user.decorator'
import { RequiresFeature } from '../../shared/decorators/requires-feature.decorator'
import { AuthGuard } from '../../shared/guards/auth.guard'
import { FeatureEnabledGuard } from '../../shared/guards/feature-enabled.guard'
import { RoleGuard } from '../../shared/guards/role.guard'
import { WorkspaceMemberGuard } from '../../shared/guards/workspace-member.guard'
import {
    CompleteMyReviewClipUploadFeature,
    CompleteMyReviewClipUploadFeatureOutputSchema,
    type CompleteMyReviewClipUploadFeatureResponse,
} from './complete-my-review-clip-upload.feature'
import {
    CreateMyReviewClipFeature,
    CreateMyReviewClipFeatureInputSchema,
    CreateMyReviewClipFeatureOutputSchema,
    type CreateMyReviewClipFeatureResponse,
} from './create-my-review-clip.feature'
import {
    DeleteMyReviewClipFeature,
    DeleteMyReviewClipFeatureOutputSchema,
    type DeleteMyReviewClipFeatureResponse,
} from './delete-my-review-clip.feature'
import {
    GetMyReviewClipFeature,
    GetMyReviewClipFeatureOutputSchema,
    type GetMyReviewClipFeatureResponse,
    GetMyReviewClipPlaybackFeature,
    GetMyReviewClipPlaybackFeatureOutputSchema,
    type GetMyReviewClipPlaybackFeatureResponse,
} from './get-my-review-clip.feature'
import {
    ListMyReviewClipsFeature,
    ListMyReviewClipsFeatureOutputSchema,
    type ListMyReviewClipsFeatureResponse,
} from './list-my-review-clips.feature'
import {
    AddMyReviewNoteFeature,
    AddMyReviewNoteFeatureInputSchema,
    AddMyReviewNoteToJournalFeature,
    DeleteMyReviewNoteFeature,
    MyReviewNoteFeatureOutputSchema,
    type MyReviewNoteFeatureResponse,
    UpdateMyReviewNoteFeature,
    UpdateMyReviewNoteFeatureInputSchema,
} from './my-review-note.feature'

class ListMyReviewClipsOutput extends createZodDto(ListMyReviewClipsFeatureOutputSchema) {}
class CreateMyReviewClipInput extends createZodDto(CreateMyReviewClipFeatureInputSchema) {}
class CreateMyReviewClipOutput extends createZodDto(CreateMyReviewClipFeatureOutputSchema) {}
class CompleteMyReviewClipUploadOutput extends createZodDto(
    CompleteMyReviewClipUploadFeatureOutputSchema,
) {}
class GetMyReviewClipOutput extends createZodDto(GetMyReviewClipFeatureOutputSchema) {}
class GetMyReviewClipPlaybackOutput extends createZodDto(
    GetMyReviewClipPlaybackFeatureOutputSchema,
) {}
class DeleteMyReviewClipOutput extends createZodDto(DeleteMyReviewClipFeatureOutputSchema) {}
class AddMyReviewNoteInput extends createZodDto(AddMyReviewNoteFeatureInputSchema) {}
class UpdateMyReviewNoteInput extends createZodDto(UpdateMyReviewNoteFeatureInputSchema) {}
class MyReviewNoteOutput extends createZodDto(MyReviewNoteFeatureOutputSchema) {}

// «Мои разборы» in the journal: the member's own sparring clips and their own
// timestamped notes — self-review, no coach. Member routes of the journal
// section (no @Roles; a guardian's X-Act-As works); each handler checks the
// caller owns the clip, and staff never reach it.
@Controller('workspaces/:workspaceId/me/review-clips')
@UseGuards(AuthGuard, WorkspaceMemberGuard, FeatureEnabledGuard, RoleGuard)
@RequiresFeature('journal')
export class MyReviewClipsController {
    constructor(private bus: FeaturesBus) {}

    @Get()
    @ZodResponse({ type: ListMyReviewClipsOutput })
    async listMyReviewClips(
        @Param('workspaceId') workspaceId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<ListMyReviewClipsFeature, ListMyReviewClipsFeatureResponse>(
            new ListMyReviewClipsFeature(user.userId, workspaceId),
        )
    }

    @Post()
    @HttpCode(HttpStatus.OK)
    @ZodResponse({ type: CreateMyReviewClipOutput })
    async createMyReviewClip(
        @Param('workspaceId') workspaceId: string,
        @Body() body: CreateMyReviewClipInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            CreateMyReviewClipFeature,
            CreateMyReviewClipFeatureResponse
        >(new CreateMyReviewClipFeature(user.userId, workspaceId, body))
    }

    @Post(':clipId/complete')
    @HttpCode(HttpStatus.OK)
    @ZodResponse({ type: CompleteMyReviewClipUploadOutput })
    async completeMyReviewClipUpload(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            CompleteMyReviewClipUploadFeature,
            CompleteMyReviewClipUploadFeatureResponse
        >(new CompleteMyReviewClipUploadFeature(user.userId, workspaceId, clipId))
    }

    @Get(':clipId')
    @ZodResponse({ type: GetMyReviewClipOutput })
    async getMyReviewClip(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<GetMyReviewClipFeature, GetMyReviewClipFeatureResponse>(
            new GetMyReviewClipFeature(user.userId, workspaceId, clipId),
        )
    }

    @Get(':clipId/playback')
    @ZodResponse({ type: GetMyReviewClipPlaybackOutput })
    async getMyReviewClipPlayback(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            GetMyReviewClipPlaybackFeature,
            GetMyReviewClipPlaybackFeatureResponse
        >(new GetMyReviewClipPlaybackFeature(user.userId, workspaceId, clipId))
    }

    @Delete(':clipId')
    @ZodResponse({ type: DeleteMyReviewClipOutput })
    async deleteMyReviewClip(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            DeleteMyReviewClipFeature,
            DeleteMyReviewClipFeatureResponse
        >(new DeleteMyReviewClipFeature(user.userId, workspaceId, clipId))
    }

    @Post(':clipId/notes')
    @HttpCode(HttpStatus.OK)
    @ZodResponse({ type: MyReviewNoteOutput })
    async addMyReviewNote(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @Body() body: AddMyReviewNoteInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<AddMyReviewNoteFeature, MyReviewNoteFeatureResponse>(
            new AddMyReviewNoteFeature(user.userId, workspaceId, clipId, body),
        )
    }

    @Patch(':clipId/notes/:noteId')
    @ZodResponse({ type: MyReviewNoteOutput })
    async updateMyReviewNote(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @Param('noteId', ParseUUIDPipe) noteId: string,
        @Body() body: UpdateMyReviewNoteInput,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<UpdateMyReviewNoteFeature, MyReviewNoteFeatureResponse>(
            new UpdateMyReviewNoteFeature(user.userId, workspaceId, clipId, noteId, body),
        )
    }

    @Delete(':clipId/notes/:noteId')
    @ZodResponse({ type: MyReviewNoteOutput })
    async deleteMyReviewNote(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @Param('noteId', ParseUUIDPipe) noteId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<DeleteMyReviewNoteFeature, MyReviewNoteFeatureResponse>(
            new DeleteMyReviewNoteFeature(user.userId, workspaceId, clipId, noteId),
        )
    }

    @Post(':clipId/notes/:noteId/to-journal')
    @HttpCode(HttpStatus.OK)
    @ZodResponse({ type: MyReviewNoteOutput })
    async addMyReviewNoteToJournal(
        @Param('workspaceId') workspaceId: string,
        @Param('clipId', ParseUUIDPipe) clipId: string,
        @Param('noteId', ParseUUIDPipe) noteId: string,
        @CurrentUser() user: CurrentUserPayload,
    ) {
        return await this.bus.execute<
            AddMyReviewNoteToJournalFeature,
            MyReviewNoteFeatureResponse
        >(new AddMyReviewNoteToJournalFeature(user.userId, workspaceId, clipId, noteId))
    }
}
