import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { Prisma, PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { BadRequestError, ConflictError } from '../../shared/errors/shared.errors'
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

// Postgres gave up on one of two concurrent serializable transactions.
const isSerializationFailure = (e: unknown) => (e as { code?: string }).code === 'P2034'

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
        const data = newReviewClipData(this.files, {
            workspaceId,
            ownerUserId: userId,
            title: payload.title,
        })
        // The cap and the create in one serializable transaction: two uploads
        // started at once can't both slip past the last free place.
        const createWithinCap = () =>
            this.prisma.$transaction(
                async (tx) => {
                    const kept = await tx.reviewClip.count({
                        where: { ownerUserId: userId, workspaceId, ...personalClipWhere },
                    })
                    if (kept >= MAX_PERSONAL_CLIPS) {
                        throw new BadRequestError({
                            message: `Не больше ${MAX_PERSONAL_CLIPS} своих видео — удалите старые`,
                        })
                    }
                    return await tx.reviewClip.create({ data, include: myReviewClipInclude })
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            )
        let clip
        try {
            clip = await createWithinCap()
        } catch (e) {
            if (!isSerializationFailure(e)) throw e
            try {
                clip = await createWithinCap()
            } catch (again) {
                if (!isSerializationFailure(again)) throw again
                throw new ConflictError({
                    message: 'Видео загружается с другого устройства — попробуйте ещё раз',
                })
            }
        }
        const upload = await signReviewClipUpload(this.files, clip, payload)
        return { clip: await serializeMyReviewClip(this.files, clip), upload }
    }
}
