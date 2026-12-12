import { Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'crypto'

import { environment } from '../../../environments/environment'
import { FilesService } from '../../../infrastructure/files/services/files.service'
import { Prisma, PrismaService } from '../../../infrastructure/prisma'
import { BadRequestError, NotFoundError } from '../../../shared/errors/shared.errors'
import {
    issuePlaybackToken,
    PLAYBACK_TOKEN_TTL_SECONDS,
} from '../../../shared/utils/playback-token.util'
import {
    buildSubtitleKey,
    buildVideoThumbnailKey,
    isSubtitleKey,
    isVideoThumbnailKey,
    keyFromPublicUrl,
} from '../../../shared/utils/storage-keys'
import { NotificationProducerService } from '../../notifications/services/notification-producer.service'
import { CourseAccessService } from '../../playlist/services/course-access.service'
import { TrialLimitsService } from '../../billing/services/trial-limits.service'
import { announceVideoIfLive } from './announce-video'
import {
    type CompletedUploadPart,
    isMultipartUpload,
    orderCompletedParts,
    planUploadParts,
    UPLOAD_PART_URL_TTL_SECONDS,
} from './multipart-upload'

// S3 answers NoSuchUpload for an upload id it no longer knows: completed or
// aborted already, or expired as stale.
const isNoSuchUpload = (err: unknown) =>
    (err as { name?: string } | null)?.name === 'NoSuchUpload'

const formatLimit = (bytes: number) =>
    bytes >= 1024 ** 3
        ? `${Number((bytes / 1024 ** 3).toFixed(1))} ГБ`
        : `${Math.round(bytes / 1024 ** 2)} МБ`

export const tooLargeMessage = (maxBytes: number) =>
    `Файл больше ${formatLimit(maxBytes)}. Сожмите видео или разделите его на части.`

const assertUploadSize = (sizeBytes: number | undefined, maxBytes: number) => {
    if (sizeBytes !== undefined && sizeBytes > maxBytes) {
        throw new BadRequestError({ message: tooLargeMessage(maxBytes) })
    }
}

// Offline links (MP4 download and the segment URLs of the offline manifest)
// are presigned S3 URLs anyone holding them can use, so they live just long
// enough to start and finish a download, not for hours.
export const OFFLINE_URL_TTL_SECONDS = 30 * 60

// Browser playback URLs and tokens must outlive the lesson. Progressive MP4
// gets duration + 30 min; HLS keeps its 4 h minimum and extends to this TTL.
// Both cap at 6 h. Unknown duration uses the cap.
export const WEB_PLAYBACK_MAX_TTL_SECONDS = 6 * 60 * 60
export const webPlaybackTtlSeconds = (duration: number | null): number =>
    duration && duration > 0
        ? Math.min(
              WEB_PLAYBACK_MAX_TTL_SECONDS,
              Math.ceil(duration) + 30 * 60,
          )
        : WEB_PLAYBACK_MAX_TTL_SECONDS

@Injectable()
export class VideoService {
    private readonly logger = new Logger(VideoService.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly filesService: FilesService,
        private readonly notifications: NotificationProducerService,
        private readonly courseAccess: CourseAccessService,
        private readonly trialLimits: TrialLimitsService,
    ) {}

    async createUpload(payload: {
        workspaceId: string
        title: string
        description?: string
        contentType: string
        sizeBytes?: number
        // The client can upload in parts; without it the answer is one PUT.
        multipart?: boolean
    }) {
        // Refuse before anything is written or signed; the declared size is
        // then signed into the URL(s), and completeUpload measures the object.
        assertUploadSize(payload.sizeBytes, this.filesService.getMaxVideoUploadBytes())

        const bucket = this.filesService.getDefaultBucketName()
        const videoId = randomUUID()
        const rawKey = `raw/${videoId}/source.mp4`
        // A file bigger than one part goes up in parts when the client can do
        // that: no single request to storage then carries more than a part
        // (Cloudflare refuses request bodies over 100 MB). Started first, so
        // the row records its id and how many parts complete must bring.
        const partBytes = this.filesService.getMultipartPartBytes()
        const partPlan = isMultipartUpload(payload.multipart, payload.sizeBytes, partBytes)
            ? planUploadParts(payload.sizeBytes, partBytes)
            : null
        const rawUploadId = partPlan
            ? await this.filesService.createMultipartUpload({
                  bucket,
                  key: rawKey,
                  contentType: payload.contentType,
              })
            : null
        let video: { id: string; rawKey: string | null }
        try {
            video = await this.prisma.video.create({
                data: {
                    id: videoId,
                    workspaceId: payload.workspaceId,
                    title: payload.title,
                    description: payload.description,
                    url: '',
                    status: 'uploading',
                    rawBucket: bucket,
                    rawKey,
                    rawUploadId,
                    rawUploadParts: partPlan?.length ?? null,
                    hlsBucket: bucket,
                },
                select: { id: true, rawKey: true },
            })
        } catch (err) {
            // No row records the upload, so nothing else would ever abort it.
            await this.abortPendingUpload({ bucket, key: rawKey, uploadId: rawUploadId })
            throw err
        }

        if (!video.rawKey) {
            throw new BadRequestError({ message: 'Не удалось подготовить загрузку файла' })
        }

        if (!partPlan || !rawUploadId) {
            const upload = await this.filesService.getPresignedPutUrl({
                bucket,
                key: video.rawKey,
                contentType: payload.contentType,
                contentLength: payload.sizeBytes,
            })
            return { videoId: video.id, rawKey: video.rawKey, upload }
        }

        const key = video.rawKey
        const parts = await Promise.all(
            partPlan.map(
                async ({ partNumber, contentLength }) => ({
                    partNumber,
                    url: await this.filesService.getPresignedUploadPartUrl({
                        bucket,
                        key,
                        uploadId: rawUploadId,
                        partNumber,
                        contentLength,
                        expiresInSeconds: UPLOAD_PART_URL_TTL_SECONDS,
                    }),
                }),
            ),
        )

        return {
            videoId: video.id,
            rawKey: key,
            upload: {
                method: 'MULTIPART' as const,
                uploadId: rawUploadId,
                partSize: partBytes,
                parts,
            },
        }
    }

    async completeUpload(payload: {
        videoId: string
        workspaceId: string
        // ETags of the parts of a multipart upload; ignored for a single PUT.
        parts?: CompletedUploadPart[]
    }) {
        const video = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
            select: {
                id: true,
                rawBucket: true,
                rawKey: true,
                rawUploadId: true,
                rawUploadParts: true,
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        if (!video.rawKey) {
            throw new BadRequestError({ message: 'Файл не загружен (нет rawKey)' })
        }

        const rawBucket = video.rawBucket ?? this.filesService.getDefaultBucketName()
        if (video.rawUploadId) {
            await this.completeMultipart(
                { bucket: rawBucket, key: video.rawKey, uploadId: video.rawUploadId },
                orderCompletedParts(payload.parts, video.rawUploadParts),
            )
        }
        // The upload id is spent once the parts are assembled (or refused).
        const clearUploadId = video.rawUploadId
            ? { rawUploadId: null, rawUploadParts: null }
            : {}

        const size = await this.filesService.getObjectSize({
            bucket: rawBucket,
            key: video.rawKey,
        })

        if (size === null) {
            throw new BadRequestError({ message: 'Загруженный файл не найден' })
        }

        // Backstop for a client that declared no size (an older admin): drop
        // the object rather than keep it on the disk. Fail the video FIRST, so
        // a delete that errors can't leave it stuck in "uploading". The same
        // for a trial club whose upload did not fit the trial's storage cap
        // after all (no declared size, or two uploads at once).
        const maxBytes = this.filesService.getMaxVideoUploadBytes()
        const trial = await this.trialLimits.trialStorage(payload.workspaceId)
        const rejection =
            size > maxBytes
                ? new BadRequestError({ message: tooLargeMessage(maxBytes) })
                : trial && size > trial.remainingBytes
                  ? this.trialLimits.storageExceededError(trial.storedBytes)
                  : null
        if (rejection) {
            await this.prisma.video.update({
                where: { id: video.id },
                data: { status: 'failed', errorMessage: rejection.message, ...clearUploadId },
            })
            try {
                await this.filesService.deleteObject({ bucket: rawBucket, key: video.rawKey })
            } catch (err) {
                this.logger.error(
                    `could not delete rejected upload ${video.rawKey}: ${String(err)}`,
                )
            }
            throw rejection
        }

        // The measured size is what the club's storage usage sums.
        await this.prisma.video.update({
            where: { id: video.id },
            data: { status: 'uploaded', sizeBytes: BigInt(size), ...clearUploadId },
        })
    }

    // Assembles the uploaded parts into the object. An upload storage no
    // longer knows was most likely completed by an earlier try of this same
    // request: fall through, and the size check finds the object or not.
    private async completeMultipart(
        upload: { bucket: string; key: string; uploadId: string },
        ordered: CompletedUploadPart[],
    ) {
        try {
            await this.filesService.completeMultipartUpload({ ...upload, parts: ordered })
        } catch (err) {
            if (isNoSuchUpload(err)) return
            this.logger.error(`could not complete multipart upload ${upload.key}: ${String(err)}`)
            throw new BadRequestError({
                message: 'Не удалось собрать видео из загруженных частей. Загрузите его ещё раз.',
            })
        }
    }

    // Drops an upload that never reached transcoding — cancelled or failed in
    // the client, or refused at completion — with the parts or object it left
    // in storage. A video the pipeline already owns is deleted from the
    // library instead.
    async abortUpload(payload: { videoId: string; workspaceId: string }) {
        const video = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
            select: {
                id: true,
                status: true,
                rawBucket: true,
                rawKey: true,
                rawUploadId: true,
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        if (video.status !== 'uploading' && video.status !== 'failed') {
            throw new BadRequestError({
                message: 'Видео уже загружено — удалите его из библиотеки',
            })
        }

        const rawBucket = video.rawBucket ?? this.filesService.getDefaultBucketName()
        if (video.rawKey) {
            await this.abortPendingUpload({
                bucket: rawBucket,
                key: video.rawKey,
                uploadId: video.rawUploadId,
            })
            try {
                await this.filesService.deleteObject({ bucket: rawBucket, key: video.rawKey })
            } catch (err) {
                this.logger.error(
                    `could not delete aborted upload ${video.rawKey}: ${String(err)}`,
                )
            }
        }

        await this.prisma.video.delete({ where: { id: video.id } })

        return { status: 'aborted' as const }
    }

    // Best effort: a failed abort only leaves parts that storage expires on
    // its own (MinIO after 24 h; an AWS bucket needs an
    // AbortIncompleteMultipartUpload lifecycle rule) — never a stuck video.
    private async abortPendingUpload(upload: {
        bucket: string
        key: string
        uploadId: string | null
    }) {
        if (!upload.uploadId) return
        try {
            await this.filesService.abortMultipartUpload({
                bucket: upload.bucket,
                key: upload.key,
                uploadId: upload.uploadId,
            })
        } catch (err) {
            if (isNoSuchUpload(err)) return
            this.logger.error(
                `could not abort multipart upload ${upload.key}: ${String(err)}`,
            )
        }
    }

    async getVideo(payload: { videoId: string; workspaceId: string }) {
        const video = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
            include: {
                tags: {
                    include: { primary: true },
                },
                categories: {
                    include: { category: true },
                    orderBy: { order: 'asc' },
                },
                courses: {
                    include: { course: true },
                    orderBy: { order: 'asc' },
                },
                timestamps: {
                    orderBy: { positionSec: 'asc' },
                },
                subtitles: {
                    orderBy: [{ isDefault: 'desc' }, { language: 'asc' }],
                },
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        return serializeVideo(video)
    }

    async listVideos(payload: {
        workspaceId: string
        curPage?: number
        perPage?: number
        q?: string
        tagId?: string
        categoryId?: string
    }) {
        const perPage = payload.perPage ?? 24
        const curPage = payload.curPage ?? 1
        const skip = Math.max(curPage - 1, 0) * perPage

        const term = payload.q?.trim()
        const where: Prisma.VideoWhereInput = {
            workspaceId: payload.workspaceId,
            ...(term && {
                OR: [
                    { title: { contains: term, mode: 'insensitive' } },
                    { description: { contains: term, mode: 'insensitive' } },
                ],
            }),
            // The tag relation uses VideoTag.primaryId; categories live on
            // VideoCategory.categoryId. `some` keeps the join cheap and works
            // when the user combines several filters at once.
            ...(payload.tagId && {
                tags: { some: { primaryId: payload.tagId } },
            }),
            ...(payload.categoryId && {
                categories: { some: { categoryId: payload.categoryId } },
            }),
        }

        const [data, total] = await this.prisma.$transaction([
            this.prisma.video.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip,
                take: perPage,
                include: {
                    tags: {
                        include: { primary: true },
                    },
                    categories: {
                        include: { category: true },
                        orderBy: { order: 'asc' },
                    },
                    courses: {
                        include: { course: true },
                        orderBy: { order: 'asc' },
                    },
                },
            }),
            this.prisma.video.count({ where }),
        ])

        return {
            data: data.map(serializeVideo),
            total,
            curPage,
            perPage,
        }
    }

    async createThumbnailUpload(payload: {
        workspaceId: string
        videoId: string
        contentType: string
    }) {
        const video = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
            select: { id: true },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        const bucket = this.filesService.getDefaultBucketName()
        const key = buildVideoThumbnailKey(payload.videoId)
        const upload = await this.filesService.getPresignedPutUrl({
            bucket,
            key,
            contentType: payload.contentType,
        })
        const publicUrl = this.filesService.getPublicObjectUrl({ bucket, key })

        return {
            upload,
            key,
            publicUrl,
        }
    }

    // ---- Subtitles ----

    async createSubtitleUpload(payload: {
        workspaceId: string
        videoId: string
        language: string
        contentType: string
    }) {
        const video = await this.prisma.video.findFirst({
            where: { id: payload.videoId, workspaceId: payload.workspaceId },
            select: { id: true },
        })
        if (!video) throw new NotFoundError({ message: 'Видео не найдено' })

        const bucket = this.filesService.getDefaultBucketName()
        // The unique constraint on (videoId, language) at the DB layer
        // reinforces the one-track-per-language rule the key path encodes.
        const key = buildSubtitleKey(payload.videoId, payload.language)
        const upload = await this.filesService.getPresignedPutUrl({
            bucket,
            key,
            contentType: payload.contentType,
        })
        const publicUrl = this.filesService.getPublicObjectUrl({ bucket, key })
        return { upload, key, publicUrl }
    }

    async createSubtitle(payload: {
        workspaceId: string
        videoId: string
        language: string
        label: string
        storageKey: string
        isDefault?: boolean
    }) {
        const video = await this.prisma.video.findFirst({
            where: { id: payload.videoId, workspaceId: payload.workspaceId },
            select: { id: true },
        })
        if (!video) throw new NotFoundError({ message: 'Видео не найдено' })

        // The key is stored and later deleted from the bucket every club
        // shares, so only a key the upload-url endpoint issues for THIS video
        // and language is accepted; the public URL is derived from it rather
        // than taken from the client.
        if (!isSubtitleKey(payload.storageKey, payload.videoId, payload.language)) {
            throw new BadRequestError({
                message: 'Файл субтитров не найден. Загрузите его заново.',
            })
        }
        const bucket = this.filesService.getDefaultBucketName()
        const publicUrl = this.filesService.getPublicObjectUrl({
            bucket,
            key: payload.storageKey,
        })

        // Replace any existing track for this language atomically — the
        // unique index enforces it and the prior storageKey may already be
        // orphaned in S3 (best-effort cleanup before swap).
        const existing = await this.prisma.videoSubtitle.findUnique({
            where: {
                videoId_language: {
                    videoId: payload.videoId,
                    language: payload.language,
                },
            },
            select: { id: true, storageKey: true },
        })
        if (existing) {
            // Re-checked before deleting: rows written before keys were
            // validated may hold a key outside this video's subtitles/ prefix.
            // Re-posting the same key must not delete the file just uploaded.
            if (
                existing.storageKey !== payload.storageKey &&
                isSubtitleKey(existing.storageKey, payload.videoId)
            ) {
                await this.filesService
                    .deleteObject({ bucket, key: existing.storageKey })
                    .catch(() => {
                        /* deleting the orphan is best-effort; the row is what
                           drives serving, and an S3 leftover is harmless. */
                    })
            } else if (existing.storageKey !== payload.storageKey) {
                this.logger.warn(
                    `subtitle ${existing.id}: not deleting foreign key ${existing.storageKey}`,
                )
            }
            await this.prisma.videoSubtitle.delete({
                where: { id: existing.id },
            })
        }

        const created = await this.prisma.videoSubtitle.create({
            data: {
                videoId: payload.videoId,
                language: payload.language,
                label: payload.label,
                storageKey: payload.storageKey,
                publicUrl,
                isDefault: payload.isDefault ?? false,
            },
        })

        if (created.isDefault) {
            // Only one default per video. Clear the flag on every other row
            // in the same shot.
            await this.prisma.videoSubtitle.updateMany({
                where: {
                    videoId: payload.videoId,
                    id: { not: created.id },
                },
                data: { isDefault: false },
            })
        }

        return {
            id: created.id,
            language: created.language,
            label: created.label,
            publicUrl: created.publicUrl,
            isDefault: created.isDefault,
            source: created.source,
        }
    }

    async deleteSubtitle(payload: {
        workspaceId: string
        videoId: string
        subtitleId: string
    }) {
        const subtitle = await this.prisma.videoSubtitle.findFirst({
            where: {
                id: payload.subtitleId,
                videoId: payload.videoId,
                video: { workspaceId: payload.workspaceId },
            },
            select: { id: true, storageKey: true },
        })
        if (!subtitle) {
            throw new NotFoundError({ message: 'Субтитры не найдены' })
        }

        await this.prisma.videoSubtitle.delete({ where: { id: subtitle.id } })
        // Re-checked before deleting: rows written before keys were validated
        // may hold any key in the shared bucket.
        if (isSubtitleKey(subtitle.storageKey, payload.videoId)) {
            await this.filesService
                .deleteObject({
                    bucket: this.filesService.getDefaultBucketName(),
                    key: subtitle.storageKey,
                })
                .catch(() => {
                    /* row already removed; S3 leftover is acceptable */
                })
        } else {
            this.logger.warn(
                `subtitle ${subtitle.id}: not deleting foreign key ${subtitle.storageKey}`,
            )
        }

        return { status: 'deleted' as const }
    }

    async updateVideo(payload: {
        workspaceId: string
        videoId: string
        // The staff member performing the update — excluded from the
        // "new video" announcement (you don't get notified about your own).
        actorId?: string
        data: {
            title?: string
            description?: string | null
            thumbnailUrl?: string | null
            isPublic?: boolean
            tagIds?: string[]
            categoryIds?: string[]
            playlistIds?: string[]
            playlistId?: string | null
        }
    }) {
        const video = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
            select: { id: true },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        // Only a cover uploaded for this video into our own bucket: an
        // arbitrary URL would be a tracking pixel in every member's app.
        if (typeof payload.data.thumbnailUrl === 'string') {
            const key = keyFromPublicUrl(
                payload.data.thumbnailUrl,
                this.filesService.getPublicObjectUrl({
                    bucket: this.filesService.getDefaultBucketName(),
                    key: '',
                }),
            )
            if (!key || !isVideoThumbnailKey(key, payload.videoId)) {
                throw new BadRequestError({
                    message: 'Обложку нужно загрузить файлом. Загрузите изображение заново.',
                })
            }
        }

        if (payload.data.tagIds) {
            const tags = await this.prisma.tagEntity.findMany({
                where: {
                    id: { in: payload.data.tagIds },
                    workspaceId: payload.workspaceId,
                },
                select: { id: true },
            })

            if (tags.length !== payload.data.tagIds.length) {
                throw new BadRequestError({ message: 'Часть тегов не найдена' })
            }
        }

        if (payload.data.categoryIds) {
            const categories = await this.prisma.category.findMany({
                where: {
                    id: { in: payload.data.categoryIds },
                    workspaceId: payload.workspaceId,
                },
                select: { id: true },
            })

            if (categories.length !== payload.data.categoryIds.length) {
                throw new BadRequestError({ message: 'Часть категорий не найдена' })
            }
        }

        if (payload.data.playlistId) {
            const course = await this.prisma.course.findFirst({
                where: {
                    id: payload.data.playlistId,
                    workspaceId: payload.workspaceId,
                },
                select: { id: true },
            })

            if (!course) {
                throw new BadRequestError({ message: 'Курс не найден' })
            }
        }

        if (payload.data.playlistIds) {
            const courses = await this.prisma.course.findMany({
                where: {
                    id: { in: payload.data.playlistIds },
                    workspaceId: payload.workspaceId,
                },
                select: { id: true },
            })

            if (courses.length !== payload.data.playlistIds.length) {
                throw new BadRequestError({ message: 'Часть курсов не найдена' })
            }
        }

        await this.prisma.$transaction(async (tx) => {
            const updateData: VideoUpdateData = {
                title: payload.data.title,
                description: payload.data.description,
                thumbnailUrl: payload.data.thumbnailUrl,
            }

            if (payload.data.isPublic !== undefined) {
                updateData.isPublic = payload.data.isPublic
            }

            await tx.video.update({
                where: { id: payload.videoId },
                data: updateData,
            })

            if (payload.data.tagIds) {
                await tx.videoTag.deleteMany({
                    where: { videoId: payload.videoId },
                })

                if (payload.data.tagIds.length) {
                    await tx.videoTag.createMany({
                        data: payload.data.tagIds.map((tagId) => ({
                            videoId: payload.videoId,
                            primaryId: tagId,
                        })),
                    })
                }
            }

            if (payload.data.categoryIds) {
                await tx.videoCategory.deleteMany({
                    where: { videoId: payload.videoId },
                })

                if (payload.data.categoryIds.length) {
                    await tx.videoCategory.createMany({
                        data: payload.data.categoryIds.map((categoryId, index) => ({
                            videoId: payload.videoId,
                            categoryId,
                            order: index + 1,
                        })),
                    })
                }
            }

            // Append after the current last item of THAT playlist.
            const appendToCourse = async (courseId: string) => {
                const last = await tx.courseVideo.findFirst({
                    where: { courseId },
                    orderBy: { order: 'desc' },
                    select: { order: true },
                })
                await tx.courseVideo.create({
                    data: {
                        courseId,
                        videoId: payload.videoId,
                        order: (last?.order ?? -1) + 1,
                    },
                })
            }

            if (payload.data.playlistIds) {
                await tx.courseVideo.deleteMany({
                    where: { videoId: payload.videoId },
                })
                for (const courseId of payload.data.playlistIds) {
                    await appendToCourse(courseId)
                }
            } else if (payload.data.playlistId !== undefined) {
                await tx.courseVideo.deleteMany({
                    where: { videoId: payload.videoId },
                })
                if (payload.data.playlistId) {
                    await appendToCourse(payload.data.playlistId)
                }
            }
        })

        // If this edit moved the video into a course it may now be visible to
        // members — fire a best-effort "new video" alert (a notification hiccup
        // must not fail the edit). Publishing a course itself sends its own
        // course-level push; this covers a video added to an already-live one.
        if (
            payload.data.playlistIds !== undefined ||
            payload.data.playlistId !== undefined
        ) {
            try {
                await announceVideoIfLive(this.prisma, this.notifications, {
                    workspaceId: payload.workspaceId,
                    videoId: payload.videoId,
                    actorId: payload.actorId,
                })
            } catch (err) {
                this.logger.warn(
                    `Failed to announce video ${payload.videoId}: ${
                        err instanceof Error ? err.message : String(err)
                    }`,
                )
            }
        }

        const updated = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
            include: {
                tags: {
                    include: { primary: true },
                },
                categories: {
                    include: { category: true },
                    orderBy: { order: 'asc' },
                },
                courses: {
                    include: { course: true },
                    orderBy: { order: 'asc' },
                },
            },
        })

        if (!updated) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        return serializeVideo(updated)
    }

    async getPlaybackUrl(payload: { videoId: string; userId: string }) {
        const video = await this.prisma.video.findUnique({
            where: { id: payload.videoId },
            select: {
                id: true,
                workspaceId: true,
                status: true,
                hlsMasterKey: true,
                duration: true,
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        const { isStaff } = await this.courseAccess.assertCanWatchVideo(video, payload.userId)
        await this.trialLimits.assertCanPlayVideo(video.workspaceId, isStaff)

        if (video.status !== 'ready' || !video.hlsMasterKey) {
            throw new BadRequestError({ message: 'Видео ещё обрабатывается' })
        }

        const token = issuePlaybackToken(
            {
                videoId: video.id,
                userId: payload.userId,
            },
            Math.max(
                PLAYBACK_TOKEN_TTL_SECONDS,
                webPlaybackTtlSeconds(video.duration),
            ),
        )

        const base = environment.rootUrl.replace(/\/$/, '')
        return {
            hlsUrl: `${base}/videos/${video.id}/manifest.m3u8?token=${token}`,
        }
    }

    // Flat, downloadable HLS media playlist for offline use: one rung (720p,
    // falling back to the lowest if absent) with ABSOLUTE presigned segment
    // URLs, so the mobile client can fetch each segment directly without
    // walking the master/variant tree. Same gate as playback.
    async getOfflineManifest(payload: {
        videoId: string
        userId: string
    }): Promise<{ manifest: string }> {
        const video = await this.prisma.video.findUnique({
            where: { id: payload.videoId },
            select: {
                id: true,
                workspaceId: true,
                status: true,
                hlsBucket: true,
                hlsMasterKey: true,
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        const { isStaff } = await this.courseAccess.assertCanWatchVideo(video, payload.userId)
        await this.trialLimits.assertCanPlayVideo(video.workspaceId, isStaff)

        if (video.status !== 'ready' || !video.hlsMasterKey) {
            throw new BadRequestError({ message: 'Видео ещё обрабатывается' })
        }

        const bucket =
            video.hlsBucket ?? this.filesService.getDefaultBucketName()
        const masterDir = video.hlsMasterKey.split('/').slice(0, -1).join('/')

        // Prefer the 720p rung (v1); fall back to the lowest (v0) if the
        // ladder ever produced fewer variants.
        let variantKey = `${masterDir}/v1/playlist.m3u8`
        let mediaPlaylist: string
        try {
            mediaPlaylist = await this.filesService.getObjectText({
                bucket,
                key: variantKey,
            })
        } catch {
            variantKey = `${masterDir}/v0/playlist.m3u8`
            mediaPlaylist = await this.filesService.getObjectText({
                bucket,
                key: variantKey,
            })
        }

        const variantDir = variantKey.split('/').slice(0, -1).join('/')
        const lines = mediaPlaylist.split(/\r?\n/)
        const rewritten = await Promise.all(
            lines.map(async (line) => {
                const trimmed = line.trim()
                if (!trimmed || trimmed.startsWith('#')) return line
                if (
                    trimmed.startsWith('http://') ||
                    trimmed.startsWith('https://')
                ) {
                    return line
                }
                // Same short window as the MP4 download: enough to fetch the
                // segments now, useless as a link passed around later.
                return await this.filesService.getPresignedGetUrl({
                    bucket,
                    key: `${variantDir}/${trimmed}`,
                    expiresInSeconds: OFFLINE_URL_TTL_SECONDS,
                })
            }),
        )

        return { manifest: rewritten.join('\n') }
    }

    // A single presigned, progressive-MP4 URL for offline download. The mobile
    // client stores one file and plays it from file://, which works on iOS and
    // Android — unlike the HLS renditions, which AVPlayer cannot play from a
    // local file. Sourced from the uploaded original; a transcoded 720p MP4 rung
    // would be a smaller/safer source long-term, but the pipeline only emits HLS.
    async getOfflineDownload(payload: {
        videoId: string
        userId: string
    }): Promise<{ url: string; mimeType: string }> {
        const { url } = await this.presignOriginal(
            payload,
            () => OFFLINE_URL_TTL_SECONDS,
        )
        return { url, mimeType: 'video/mp4' }
    }

    // The same original MP4 for the web player, under the same access gate,
    // but signed for the length of the lesson (see webPlaybackTtlSeconds) so
    // late seeks in a long video don't hit an expired link.
    async getWebPlayback(payload: {
        videoId: string
        userId: string
    }): Promise<{ url: string; mimeType: string; expiresInSeconds: number }> {
        const { url, expiresInSeconds } = await this.presignOriginal(
            payload,
            webPlaybackTtlSeconds,
        )
        return { url, mimeType: 'video/mp4', expiresInSeconds }
    }

    private async presignOriginal(
        payload: { videoId: string; userId: string },
        ttlFor: (duration: number | null) => number,
    ): Promise<{ url: string; expiresInSeconds: number }> {
        const video = await this.prisma.video.findUnique({
            where: { id: payload.videoId },
            select: {
                id: true,
                workspaceId: true,
                status: true,
                rawBucket: true,
                rawKey: true,
                duration: true,
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        const { isStaff } = await this.courseAccess.assertCanWatchVideo(video, payload.userId)
        await this.trialLimits.assertCanPlayVideo(video.workspaceId, isStaff)

        if (video.status !== 'ready' || !video.rawKey) {
            throw new BadRequestError({ message: 'Видео ещё обрабатывается' })
        }

        const bucket =
            video.rawBucket ?? this.filesService.getDefaultBucketName()
        const expiresInSeconds = ttlFor(video.duration)
        const url = await this.filesService.getPresignedGetUrl({
            bucket,
            key: video.rawKey,
            expiresInSeconds,
        })

        return { url, expiresInSeconds }
    }

    async deleteVideo(payload: { videoId: string; workspaceId: string }) {
        const video = await this.prisma.video.findFirst({
            where: {
                id: payload.videoId,
                workspaceId: payload.workspaceId,
            },
        })

        if (!video) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }

        const rawBucket = video.rawBucket ?? this.filesService.getDefaultBucketName()
        if (video.rawKey) {
            // A video deleted while still uploading in parts: drop the parts.
            await this.abortPendingUpload({
                bucket: rawBucket,
                key: video.rawKey,
                uploadId: video.rawUploadId,
            })
            await this.filesService.deleteObject({
                bucket: rawBucket,
                key: video.rawKey,
            })
        }

        const hlsBucket = video.hlsBucket ?? this.filesService.getDefaultBucketName()
        const hlsPrefix = video.hlsMasterKey
            ? video.hlsMasterKey.split('/').slice(0, -1).join('/')
            : `hls/${video.id}`

        if (hlsPrefix) {
            await this.filesService.deleteObjectsByPrefix({
                bucket: hlsBucket,
                prefix: hlsPrefix,
            })
        }

        await this.prisma.video.delete({
            where: { id: video.id },
        })

        return { status: 'deleted' as const }
    }
}

const serializeVideo = (video: {
    id: string
    workspaceId: string
    title: string
    description: string | null
    status: string
    isPublic?: boolean
    url: string
    duration: number | null
    thumbnailUrl: string | null
    errorMessage?: string | null
    createdAt: Date
    updatedAt: Date
    tags?: Array<{
        id: string
        primary: {
            id: string
            workspaceId: string
            type: string
            name: string
            slug: string
            description: string | null
            createdAt: Date
            updatedAt: Date
        }
    }>
    categories?: Array<{
        category: {
            id: string
            workspaceId: string
            name: string
            slug: string
            parentId: string | null
            order: number
            createdAt: Date
            updatedAt: Date
        }
    }>
    courses?: Array<{
        course: {
            id: string
            workspaceId: string
            title: string
            slug: string
            description: string | null
            thumbnailUrl: string | null
            status: string | null
            level: string | null
            lockedProgression: boolean
            tags: string[]
            createdAt: Date
            updatedAt: Date
        }
    }>
    timestamps?: Array<{
        id: string
        positionSec: number
        title: string
        source: string
    }>
    subtitles?: Array<{
        id: string
        language: string
        label: string
        publicUrl: string
        isDefault: boolean
        source: string
    }>
}) => ({
    id: video.id,
    workspaceId: video.workspaceId,
    title: video.title,
    description: video.description,
    status: video.status,
    isPublic: video.isPublic ?? false,
    url: video.url,
    duration: video.duration,
    thumbnailUrl: video.thumbnailUrl,
    errorMessage: video.errorMessage,
    tags: video.tags?.map((tag) => ({
        id: tag.primary.id,
        workspaceId: tag.primary.workspaceId,
        type: tag.primary.type,
        name: tag.primary.name,
        slug: tag.primary.slug,
        description: tag.primary.description,
        createdAt: tag.primary.createdAt.toISOString(),
        updatedAt: tag.primary.updatedAt.toISOString(),
    })) ?? [],
    categories:
        video.categories?.map((category) => ({
            id: category.category.id,
            workspaceId: category.category.workspaceId,
            name: category.category.name,
            slug: category.category.slug,
            parentId: category.category.parentId,
            order: category.category.order,
            createdAt: category.category.createdAt.toISOString(),
            updatedAt: category.category.updatedAt.toISOString(),
        })) ?? [],
    playlists:
        video.courses?.map((course) => ({
            id: course.course.id,
            workspaceId: course.course.workspaceId,
            title: course.course.title,
            slug: course.course.slug,
            description: course.course.description,
            thumbnailUrl: course.course.thumbnailUrl,
            status: course.course.status,
            level: course.course.level,
            lockedProgression: course.course.lockedProgression,
            tags: course.course.tags,
            createdAt: course.course.createdAt.toISOString(),
            updatedAt: course.course.updatedAt.toISOString(),
        })) ?? [],
    timestamps: video.timestamps?.map((ts) => ({
        id: ts.id,
        positionSec: ts.positionSec,
        title: ts.title,
        source: ts.source,
    })) ?? [],
    subtitles: video.subtitles?.map((s) => ({
        id: s.id,
        language: s.language,
        label: s.label,
        publicUrl: s.publicUrl,
        isDefault: s.isDefault,
        source: s.source,
    })) ?? [],
    createdAt: video.createdAt.toISOString(),
    updatedAt: video.updatedAt.toISOString(),
})

type VideoUpdateData = {
    title?: string
    description?: string | null
    thumbnailUrl?: string | null
    isPublic?: boolean
}
