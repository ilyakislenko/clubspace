import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import { NotificationProducerService } from '../../domains/notifications/services/notification-producer.service'
import { RealtimeEmitter } from '../../domains/realtime/realtime-emitter.service'
import { VideoTranscodeProducer } from '../../domains/video/services/video-transcode.producer'
import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import {
    CompleteMyVideoReviewUploadFeature,
    CompleteMyVideoReviewUploadFeatureResponse,
} from './complete-my-video-review-upload.feature'
import { loadOwnReview } from './my-video-review-access'
import { receiveReviewClipUpload } from './review-clip-upload'
import { person, serializeReviewSummary } from './schemas'
import { notifyCoachesOfReview } from './video-review-notifications'

@Feature(CompleteMyVideoReviewUploadFeature)
export class CompleteMyVideoReviewUploadHandler
    implements
        IFeatureHandler<
            CompleteMyVideoReviewUploadFeature,
            CompleteMyVideoReviewUploadFeatureResponse
        >
{
    private readonly logger = new Logger(CompleteMyVideoReviewUploadHandler.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
        private readonly transcode: VideoTranscodeProducer,
        private readonly notifications: NotificationProducerService,
        private readonly realtime: RealtimeEmitter,
    ) {}

    async execute(
        f: CompleteMyVideoReviewUploadFeature,
    ): Promise<CompleteMyVideoReviewUploadFeatureResponse> {
        const request = await loadOwnReview(this.prisma, f)
        const { clip } = request
        // A retried «complete» after the first one went through: nothing to do.
        if (clip.status !== 'uploading') {
            return await serializeReviewSummary(this.files, request)
        }

        const moved = await receiveReviewClipUpload(
            {
                prisma: this.prisma,
                files: this.files,
                transcode: this.transcode,
                log: (m) => this.logger.error(m),
            },
            clip,
        )
        // A concurrent «complete» moved it first and told the coaches.
        if (moved) {
            await notifyCoachesOfReview(this.notifications, this.prisma, {
                workspaceId: f.workspaceId,
                requestId: request.id,
                memberUserId: f.userId,
                memberName: person(request.member).name,
                title: request.title,
            })
            // The clip is a request now: staff «Заявки» update live.
            this.realtime.invalidate(f.workspaceId, ['requests'])
        }
        return await serializeReviewSummary(this.files, {
            ...request,
            clip: { ...clip, status: 'uploaded' },
        })
    }
}
