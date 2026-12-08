import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { BadRequestError } from '../../shared/errors/shared.errors'
import {
    CreateMyReviewClipFeature,
    CreateMyReviewClipFeatureResponse,
} from './create-my-review-clip.feature'
import {
    myReviewClipInclude,
    personalClipWhere,
    serializeMyReviewClip,
} from './my-review-clips-schemas'
import {
    assertClipSizeAllowed,
    newReviewClipData,
    signReviewClipUpload,
} from './review-clip-upload'
import { MAX_PERSONAL_CLIPS } from './video-reviews-utils'

// A personal clip: no request, so no coach ever hears of it.
@Feature(CreateMyReviewClipFeature)
export class CreateMyReviewClipHandler
    implements IFeatureHandler<CreateMyReviewClipFeature, CreateMyReviewClipFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute({
        userId,
        workspaceId,
        payload,
    }: CreateMyReviewClipFeature): Promise<CreateMyReviewClipFeatureResponse> {
        await assertActiveWorkspaceMembership(this.prisma, userId, workspaceId)
        assertClipSizeAllowed(this.files, payload.sizeBytes)
        const kept = await this.prisma.reviewClip.count({
            where: { ownerUserId: userId, workspaceId, ...personalClipWhere },
        })
        if (kept >= MAX_PERSONAL_CLIPS) {
            throw new BadRequestError({
                message: `Не больше ${MAX_PERSONAL_CLIPS} своих видео — удалите старые`,
            })
        }

        const clip = await this.prisma.reviewClip.create({
            data: newReviewClipData(this.files, {
                workspaceId,
                ownerUserId: userId,
                title: payload.title,
            }),
            include: myReviewClipInclude,
        })
        const upload = await signReviewClipUpload(this.files, clip, payload)
        return { clip: await serializeMyReviewClip(this.files, clip), upload }
    }
}
