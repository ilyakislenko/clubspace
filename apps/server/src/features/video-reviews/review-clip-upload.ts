import { randomUUID } from 'crypto'

import { z } from 'zod'

import type { VideoTranscodeProducer } from '../../domains/video/services/video-transcode.producer'
import { tooLargeMessage } from '../../domains/video/services/video.service'
import type { FilesService } from '../../infrastructure/files/services/files.service'
import type { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError } from '../../shared/errors/shared.errors'
import {
    MAX_REVIEW_CLIP_BYTES,
    MAX_REVIEW_CLIP_DURATION_SEC,
    reviewClipKeys,
} from './video-reviews-utils'

// The file a member is about to upload, as every clip create sends it (a
// request to coaches, a personal clip).
export const ReviewClipFileFields = {
    // Only video files; the worker vets the actual container too.
    contentType: z.string().regex(/^video\/[a-z0-9.+-]+$/i, 'Нужен видеофайл'),
    // Signed into the upload URL: storage refuses a body of another length.
    sizeBytes: z.number().int().min(1).max(MAX_REVIEW_CLIP_BYTES),
    // As the picker reports it; the worker re-checks the real length.
    durationSec: z.number().min(0).max(MAX_REVIEW_CLIP_DURATION_SEC).optional(),
}

const maxClipBytes = (files: Pick<FilesService, 'getMaxVideoUploadBytes'>) =>
    Math.min(MAX_REVIEW_CLIP_BYTES, files.getMaxVideoUploadBytes())

/** Refuses a file over the clip limit (or the server's smaller upload limit). */
export function assertClipSizeAllowed(
    files: Pick<FilesService, 'getMaxVideoUploadBytes'>,
    sizeBytes: number,
): void {
    const maxBytes = maxClipBytes(files)
    if (sizeBytes > maxBytes) {
        throw new BadRequestError({ message: tooLargeMessage(maxBytes) })
    }
}

/** A new clip row waiting for its upload, in the default bucket. */
export function newReviewClipData(
    files: Pick<FilesService, 'getDefaultBucketName'>,
    p: { workspaceId: string; ownerUserId: string; title?: string },
) {
    const id = randomUUID()
    const bucket = files.getDefaultBucketName()
    return {
        id,
        workspaceId: p.workspaceId,
        ownerUserId: p.ownerUserId,
        status: 'uploading',
        rawBucket: bucket,
        rawKey: reviewClipKeys(id).rawKey,
        hlsBucket: bucket,
        ...(p.title !== undefined && { title: p.title }),
    }
}

/** The presigned PUT for the clip's upload. */
export async function signReviewClipUpload(
    files: Pick<FilesService, 'getPresignedPutUrl'>,
    clip: { rawBucket: string; rawKey: string },
    file: { contentType: string; sizeBytes: number },
) {
    return await files.getPresignedPutUrl({
        bucket: clip.rawBucket,
        key: clip.rawKey,
        contentType: file.contentType,
        contentLength: file.sizeBytes,
    })
}

/**
 * «complete»: measures what arrived, refuses (and removes) a file over the
 * limit, otherwise moves the clip from `uploading` to `uploaded` and queues the
 * transcode. Returns whether this call made that move: of two concurrent
 * «complete»s only one queues (and the caller tells others) — the other gets
 * false and does nothing more.
 */
export async function receiveReviewClipUpload(
    deps: {
        prisma: PrismaService
        files: FilesService
        transcode: Pick<VideoTranscodeProducer, 'enqueueReviewClip'>
        log: (message: string) => void
    },
    clip: { id: string; rawBucket: string; rawKey: string },
): Promise<boolean> {
    const { prisma, files } = deps
    const size = await files.getObjectSize({ bucket: clip.rawBucket, key: clip.rawKey })
    if (size === null) {
        throw new BadRequestError({ message: 'Загруженный файл не найден' })
    }
    const maxBytes = maxClipBytes(files)
    if (size > maxBytes) {
        // Fail the clip first, so a delete that errors can't leave it
        // stuck in «uploading».
        const message = tooLargeMessage(maxBytes)
        await prisma.reviewClip.update({
            where: { id: clip.id },
            data: { status: 'failed', errorMessage: message },
        })
        await files
            .deleteObject({ bucket: clip.rawBucket, key: clip.rawKey })
            .catch((err: unknown) =>
                deps.log(`could not delete rejected clip ${clip.id}: ${String(err)}`),
            )
        throw new BadRequestError({ message })
    }
    const moved = await prisma.reviewClip.updateMany({
        where: { id: clip.id, status: 'uploading' },
        data: { status: 'uploaded', sizeBytes: BigInt(size) },
    })
    if (moved.count === 0) return false
    await deps.transcode.enqueueReviewClip(clip.id)
    return true
}
