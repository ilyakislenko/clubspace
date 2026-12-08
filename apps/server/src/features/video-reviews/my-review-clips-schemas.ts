import { z } from 'zod'

import type { FilesService } from '../../infrastructure/files/services/files.service'
import type { Prisma, PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { NotFoundError } from '../../shared/errors/shared.errors'
import { type JournalKind, JournalKindSchema } from '../training-journal/schemas'
import { clipThumbnailUrl } from './schemas'
import { personalClipStatus } from './video-reviews-utils'

// «Мои разборы»: the member's own clips (a ReviewClip with no request) and
// their own notes on them. Served only from the member's /me routes — never
// part of the request DTOs staff read.

export const MyReviewClipSchema = z.object({
    id: z.string().uuid(),
    title: z.string(),
    status: z.enum(['uploading', 'processing', 'ready', 'failed']),
    duration: z.number().int().nullable(),
    // Short-lived link to the private cover; null until transcoded.
    thumbnailUrl: z.string().nullable(),
    errorMessage: z.string().nullable(),
    notesCount: z.number().int(),
    createdAt: z.iso.datetime(),
})

export const ReviewNoteSchema = z.object({
    id: z.string().uuid(),
    atSec: z.number().int(),
    endSec: z.number().int().nullable(),
    text: z.string(),
    // The journal's kinds; null = untyped.
    kind: JournalKindSchema.nullable(),
    // The member's own plan and step the note is about.
    planId: z.string().uuid().nullable(),
    planTitle: z.string().nullable(),
    stepId: z.string().uuid().nullable(),
    stepTitle: z.string().nullable(),
    // Set once the note went to the journal («В дневник»).
    journalEntryId: z.string().uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
})

export const MyReviewClipDetailSchema = MyReviewClipSchema.extend({
    // Notes in time order.
    notes: z.array(ReviewNoteSchema),
})

export type MyReviewClip = z.infer<typeof MyReviewClipSchema>
export type MyReviewClipDetail = z.infer<typeof MyReviewClipDetailSchema>

// A clip that was never sent to coaches.
export const personalClipWhere = { request: { is: null } } as const

export const myReviewClipInclude = {
    request: { select: { id: true } },
    _count: { select: { notes: true } },
} as const

export type PersonalClipRow = Prisma.ReviewClipGetPayload<{
    include: typeof myReviewClipInclude
}>

/**
 * The caller's own personal clip in this club (after the membership gate).
 * Anyone else's clip, a clip sent for review, another club's — all the same
 * 404: staff never reach a member's self-review.
 */
export async function loadOwnPersonalClip(
    prisma: PrismaService,
    p: { userId: string; workspaceId: string; clipId: string },
): Promise<PersonalClipRow> {
    await assertActiveWorkspaceMembership(prisma, p.userId, p.workspaceId)
    const clip = await prisma.reviewClip.findUnique({
        where: { id: p.clipId },
        include: myReviewClipInclude,
    })
    if (
        !clip ||
        clip.workspaceId !== p.workspaceId ||
        clip.ownerUserId !== p.userId ||
        clip.request !== null
    ) {
        throw new NotFoundError({ message: 'Видео не найдено' })
    }
    return clip
}

type ClipRow = {
    id: string
    title: string | null
    status: string
    duration: number | null
    thumbnailKey: string | null
    hlsBucket: string
    errorMessage: string | null
    createdAt: Date
    _count: { notes: number }
}

export async function serializeMyReviewClip(
    files: Pick<FilesService, 'getPresignedGetUrl'>,
    clip: ClipRow,
): Promise<MyReviewClip> {
    return {
        id: clip.id,
        title: clip.title ?? '',
        status: personalClipStatus(clip.status),
        duration: clip.duration,
        thumbnailUrl: await clipThumbnailUrl(files, clip),
        errorMessage: clip.status === 'failed' ? clip.errorMessage : null,
        notesCount: clip._count.notes,
        createdAt: clip.createdAt.toISOString(),
    }
}

/**
 * The clip with the caller's notes, in time order. The notes are re-read so a
 * write's result is what the member sees.
 */
export async function serializeMyReviewClipDetail(
    prisma: PrismaService,
    files: Pick<FilesService, 'getPresignedGetUrl'>,
    clip: ClipRow,
    userId: string,
): Promise<MyReviewClipDetail> {
    const notes = await prisma.reviewNote.findMany({
        where: { clipId: clip.id, authorUserId: userId },
        orderBy: [{ atSec: 'asc' }, { createdAt: 'asc' }],
        include: {
            plan: { select: { title: true } },
            step: { select: { title: true } },
        },
    })
    const summary = await serializeMyReviewClip(files, {
        ...clip,
        _count: { notes: notes.length },
    })
    return {
        ...summary,
        notes: notes.map((n) => ({
            id: n.id,
            atSec: n.atSec,
            endSec: n.endSec,
            text: n.text,
            kind: (n.kind as JournalKind | null) ?? null,
            planId: n.planId,
            planTitle: n.plan?.title ?? null,
            stepId: n.stepId,
            stepTitle: n.step?.title ?? null,
            journalEntryId: n.journalEntryId,
            createdAt: n.createdAt.toISOString(),
            updatedAt: n.updatedAt.toISOString(),
        })),
    }
}
