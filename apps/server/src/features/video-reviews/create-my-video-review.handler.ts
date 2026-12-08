import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { BadRequestError } from '../../shared/errors/shared.errors'
import {
    CreateMyVideoReviewFeature,
    CreateMyVideoReviewFeatureResponse,
} from './create-my-video-review.feature'
import {
    assertClipSizeAllowed,
    newReviewClipData,
    signReviewClipUpload,
} from './review-clip-upload'
import { reviewSummaryInclude, serializeReviewSummary } from './schemas'

// Requests a member may have waiting (not closed) at once.
export const MAX_ACTIVE_REVIEWS = 10

@Feature(CreateMyVideoReviewFeature)
export class CreateMyVideoReviewHandler
    implements
        IFeatureHandler<CreateMyVideoReviewFeature, CreateMyVideoReviewFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute({
        userId,
        workspaceId,
        payload,
    }: CreateMyVideoReviewFeature): Promise<CreateMyVideoReviewFeatureResponse> {
        await assertActiveWorkspaceMembership(this.prisma, userId, workspaceId)

        assertClipSizeAllowed(this.files, payload.sizeBytes)
        const active = await this.prisma.videoReviewRequest.count({
            where: { memberUserId: userId, workspaceId, status: { not: 'closed' } },
        })
        if (active >= MAX_ACTIVE_REVIEWS) {
            throw new BadRequestError({
                message: `Не больше ${MAX_ACTIVE_REVIEWS} разборов одновременно — закройте или удалите старые`,
            })
        }

        const clip = newReviewClipData(this.files, { workspaceId, ownerUserId: userId })
        const [, request] = await this.prisma.$transaction([
            this.prisma.reviewClip.create({ data: clip }),
            this.prisma.videoReviewRequest.create({
                data: {
                    workspaceId,
                    clipId: clip.id,
                    memberUserId: userId,
                    title: payload.title,
                    message: payload.message || null,
                },
                include: reviewSummaryInclude,
            }),
        ])

        const upload = await signReviewClipUpload(this.files, clip, payload)
        return {
            request: await serializeReviewSummary(this.files, request),
            upload,
        }
    }
}
