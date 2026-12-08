import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import {
    GetMyReviewClipFeature,
    GetMyReviewClipFeatureResponse,
    GetMyReviewClipPlaybackFeature,
    GetMyReviewClipPlaybackFeatureResponse,
} from './get-my-review-clip.feature'
import { loadOwnPersonalClip, serializeMyReviewClipDetail } from './my-review-clips-schemas'
import { reviewClipPlaybackUrl } from './review-clip-playback'

@Feature(GetMyReviewClipFeature)
export class GetMyReviewClipHandler
    implements IFeatureHandler<GetMyReviewClipFeature, GetMyReviewClipFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute(f: GetMyReviewClipFeature): Promise<GetMyReviewClipFeatureResponse> {
        const clip = await loadOwnPersonalClip(this.prisma, f)
        return await serializeMyReviewClipDetail(this.prisma, this.files, clip, f.userId)
    }
}

@Feature(GetMyReviewClipPlaybackFeature)
export class GetMyReviewClipPlaybackHandler
    implements
        IFeatureHandler<GetMyReviewClipPlaybackFeature, GetMyReviewClipPlaybackFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(
        f: GetMyReviewClipPlaybackFeature,
    ): Promise<GetMyReviewClipPlaybackFeatureResponse> {
        const clip = await loadOwnPersonalClip(this.prisma, f)
        return reviewClipPlaybackUrl(clip, f.userId)
    }
}
