import { Logger } from '@nestjs/common'
import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import {
    DeleteMyReviewClipFeature,
    DeleteMyReviewClipFeatureResponse,
} from './delete-my-review-clip.feature'
import { loadOwnPersonalClip } from './my-review-clips-schemas'
import { deleteReviewClipFiles } from './review-clip-storage'

@Feature(DeleteMyReviewClipFeature)
export class DeleteMyReviewClipHandler
    implements IFeatureHandler<DeleteMyReviewClipFeature, DeleteMyReviewClipFeatureResponse>
{
    private readonly logger = new Logger(DeleteMyReviewClipHandler.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute(f: DeleteMyReviewClipFeature): Promise<DeleteMyReviewClipFeatureResponse> {
        const clip = await loadOwnPersonalClip(this.prisma, f)
        await deleteReviewClipFiles(this.files, [clip], (m) => this.logger.error(m))
        // Its notes go with it (FK cascade); journal entries made from them stay.
        await this.prisma.reviewClip.delete({ where: { id: clip.id } })
        return { status: 'deleted' }
    }
}
