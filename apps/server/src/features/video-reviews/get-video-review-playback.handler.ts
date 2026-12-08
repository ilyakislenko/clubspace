import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import { RbacService } from '../../shared/services/rbac.service'
import {
    GetVideoReviewPlaybackFeature,
    GetVideoReviewPlaybackFeatureResponse,
} from './get-video-review-playback.feature'
import { reviewClipPlaybackUrl } from './review-clip-playback'
import { loadReviewForViewer } from './schemas'

@Feature(GetVideoReviewPlaybackFeature)
export class GetVideoReviewPlaybackHandler
    implements
        IFeatureHandler<GetVideoReviewPlaybackFeature, GetVideoReviewPlaybackFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly rbac: RbacService,
    ) {}

    async execute(
        f: GetVideoReviewPlaybackFeature,
    ): Promise<GetVideoReviewPlaybackFeatureResponse> {
        const { request } = await loadReviewForViewer(this.prisma, this.rbac, f)
        return reviewClipPlaybackUrl(request.clip, f.userId)
    }
}
