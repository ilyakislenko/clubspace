import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import {
    ListMyReviewClipsFeature,
    ListMyReviewClipsFeatureResponse,
} from './list-my-review-clips.feature'
import {
    myReviewClipInclude,
    personalClipWhere,
    serializeMyReviewClip,
} from './my-review-clips-schemas'

@Feature(ListMyReviewClipsFeature)
export class ListMyReviewClipsHandler
    implements IFeatureHandler<ListMyReviewClipsFeature, ListMyReviewClipsFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute({
        userId,
        workspaceId,
    }: ListMyReviewClipsFeature): Promise<ListMyReviewClipsFeatureResponse> {
        await assertActiveWorkspaceMembership(this.prisma, userId, workspaceId)
        const rows = await this.prisma.reviewClip.findMany({
            where: { ownerUserId: userId, workspaceId, ...personalClipWhere },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            include: myReviewClipInclude,
        })
        return {
            items: await Promise.all(rows.map((r) => serializeMyReviewClip(this.files, r))),
        }
    }
}
