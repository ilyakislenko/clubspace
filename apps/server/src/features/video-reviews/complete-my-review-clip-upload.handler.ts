import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import { VideoTranscodeProducer } from '../../domains/video/services/video-transcode.producer'
import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import {
    CompleteMyReviewClipUploadFeature,
    CompleteMyReviewClipUploadFeatureResponse,
} from './complete-my-review-clip-upload.feature'
import { loadOwnPersonalClip, serializeMyReviewClip } from './my-review-clips-schemas'
import { receiveReviewClipUpload } from './review-clip-upload'

// Upload done: queue the transcode. A personal clip tells no one — no coach
// notification, no «Заявки» refresh.
@Feature(CompleteMyReviewClipUploadFeature)
export class CompleteMyReviewClipUploadHandler
    implements
        IFeatureHandler<
            CompleteMyReviewClipUploadFeature,
            CompleteMyReviewClipUploadFeatureResponse
        >
{
    private readonly logger = new Logger(CompleteMyReviewClipUploadHandler.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
        private readonly transcode: VideoTranscodeProducer,
    ) {}

    async execute(
        f: CompleteMyReviewClipUploadFeature,
    ): Promise<CompleteMyReviewClipUploadFeatureResponse> {
        const clip = await loadOwnPersonalClip(this.prisma, f)
        // A retried «complete» after the first one went through: nothing to do.
        if (clip.status !== 'uploading') {
            return await serializeMyReviewClip(this.files, clip)
        }
        await receiveReviewClipUpload(
            {
                prisma: this.prisma,
                files: this.files,
                transcode: this.transcode,
                log: (m) => this.logger.error(m),
            },
            clip,
        )
        return await serializeMyReviewClip(this.files, { ...clip, status: 'uploaded' })
    }
}
