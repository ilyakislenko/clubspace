import { randomUUID } from 'crypto'

import { Feature, IFeatureHandler } from '@shelfjs/features'

import { FilesService } from '../../infrastructure/files/services/files.service'
import { PrismaService } from '../../infrastructure/prisma'
import { BadRequestError, NotFoundError } from '../../shared/errors/shared.errors'
import { resolveJournalLinks } from '../training-journal/schemas'
import {
    loadOwnPersonalClip,
    type PersonalClipRow,
    serializeMyReviewClipDetail,
} from './my-review-clips-schemas'
import {
    AddMyReviewNoteFeature,
    AddMyReviewNoteToJournalFeature,
    DeleteMyReviewNoteFeature,
    type MyReviewNoteFeatureResponse,
    UpdateMyReviewNoteFeature,
} from './my-review-note.feature'
import { isValidCommentRange, reviewNoteJournalBody } from './video-reviews-utils'

type NoteAccess = { userId: string; workspaceId: string; clipId: string }

// Notes go on the caller's own playable clip.
async function loadForNotes(prisma: PrismaService, f: NoteAccess): Promise<PersonalClipRow> {
    const clip = await loadOwnPersonalClip(prisma, f)
    if (clip.status !== 'ready') {
        throw new BadRequestError({ message: 'Видео ещё обрабатывается' })
    }
    return clip
}

function assertRange(clip: PersonalClipRow, atSec: number, endSec: number | null) {
    if (!isValidCommentRange(atSec, endSec)) {
        throw new BadRequestError({ message: 'Конец отрезка должен быть позже начала' })
    }
    const { duration } = clip
    if (duration !== null && (atSec > duration || (endSec !== null && endSec > duration))) {
        throw new BadRequestError({ message: 'Момент за пределами видео' })
    }
}

// A note of this clip; the clip being the caller's, so is the note.
async function loadOwnNote(prisma: PrismaService, f: NoteAccess & { noteId: string }) {
    const note = await prisma.reviewNote.findUnique({ where: { id: f.noteId } })
    if (!note || note.clipId !== f.clipId || note.authorUserId !== f.userId) {
        throw new NotFoundError({ message: 'Заметка не найдена' })
    }
    return note
}

/**
 * The plan and step a note will point to: the caller's own in this club (the
 * journal's rule — a step sets its plan; someone else's plan or step is a
 * 404). The note keeps the step as `stepId`.
 */
async function resolveNoteLinks(
    prisma: PrismaService,
    f: NoteAccess,
    links: { planId: string | null; stepId: string | null },
): Promise<{ planId: string | null; stepId: string | null }> {
    const resolved = await resolveJournalLinks(
        prisma,
        { userId: f.userId, workspaceId: f.workspaceId },
        { planId: links.planId, planItemId: links.stepId },
    )
    return { planId: resolved.planId, stepId: resolved.planItemId }
}

@Feature(AddMyReviewNoteFeature)
export class AddMyReviewNoteHandler
    implements IFeatureHandler<AddMyReviewNoteFeature, MyReviewNoteFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute(f: AddMyReviewNoteFeature): Promise<MyReviewNoteFeatureResponse> {
        const clip = await loadForNotes(this.prisma, f)
        const { atSec, endSec, text, kind, planId, stepId } = f.payload
        assertRange(clip, atSec, endSec)
        const links = await resolveNoteLinks(this.prisma, f, { planId, stepId })
        await this.prisma.reviewNote.create({
            data: { clipId: clip.id, authorUserId: f.userId, atSec, endSec, text, kind, ...links },
        })
        return await serializeMyReviewClipDetail(this.prisma, this.files, clip, f.userId)
    }
}

@Feature(UpdateMyReviewNoteFeature)
export class UpdateMyReviewNoteHandler
    implements IFeatureHandler<UpdateMyReviewNoteFeature, MyReviewNoteFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute(f: UpdateMyReviewNoteFeature): Promise<MyReviewNoteFeatureResponse> {
        const clip = await loadForNotes(this.prisma, f)
        const note = await loadOwnNote(this.prisma, f)
        const { atSec, endSec, text, kind, planId, stepId } = f.payload
        const nextAt = atSec ?? note.atSec
        const nextEnd = endSec === undefined ? note.endSec : endSec
        assertRange(clip, nextAt, nextEnd)
        // As the journal's edit: a step alone takes its plan; a new plan
        // without a step drops a step of the old plan; clearing the step alone
        // keeps the plan.
        const links =
            planId !== undefined || stepId !== undefined
                ? await resolveNoteLinks(this.prisma, f, {
                      planId: planId !== undefined ? planId : stepId ? null : note.planId,
                      stepId:
                          stepId !== undefined
                              ? stepId
                              : planId === undefined || planId === note.planId
                                ? note.stepId
                                : null,
                  })
                : null
        await this.prisma.reviewNote.update({
            where: { id: note.id },
            data: {
                atSec: nextAt,
                endSec: nextEnd,
                ...(text !== undefined && { text }),
                ...(kind !== undefined && { kind }),
                ...links,
            },
        })
        return await serializeMyReviewClipDetail(this.prisma, this.files, clip, f.userId)
    }
}

@Feature(DeleteMyReviewNoteFeature)
export class DeleteMyReviewNoteHandler
    implements IFeatureHandler<DeleteMyReviewNoteFeature, MyReviewNoteFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute(f: DeleteMyReviewNoteFeature): Promise<MyReviewNoteFeatureResponse> {
        const clip = await loadOwnPersonalClip(this.prisma, f)
        const note = await loadOwnNote(this.prisma, f)
        // A journal entry made from it stays.
        await this.prisma.reviewNote.delete({ where: { id: note.id } })
        return await serializeMyReviewClipDetail(this.prisma, this.files, clip, f.userId)
    }
}

/**
 * «В дневник»: a journal entry for today with the note's text, where it came
 * from («(разбор <clip>, m:ss)»), its type and plan/step — so it counts in the
 * journal's summary and can become a focus. Once per note: the note is claimed
 * first, so a repeated or concurrent «В дневник» keeps the one entry made.
 */
@Feature(AddMyReviewNoteToJournalFeature)
export class AddMyReviewNoteToJournalHandler
    implements IFeatureHandler<AddMyReviewNoteToJournalFeature, MyReviewNoteFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly files: FilesService,
    ) {}

    async execute(f: AddMyReviewNoteToJournalFeature): Promise<MyReviewNoteFeatureResponse> {
        const clip = await loadOwnPersonalClip(this.prisma, f)
        const note = await loadOwnNote(this.prisma, f)
        if (!note.journalEntryId) {
            const links = await resolveJournalLinks(
                this.prisma,
                { userId: f.userId, workspaceId: f.workspaceId },
                { planId: note.planId, planItemId: note.stepId },
            )
            const entryId = randomUUID()
            // Date-only column: today at UTC midnight, as a new journal entry.
            const day = new Date().toISOString().slice(0, 10)
            await this.prisma.$transaction(async (tx) => {
                // The claim locks the note: a concurrent «В дневник» waits here,
                // then finds it taken and makes nothing.
                const claimed = await tx.reviewNote.updateMany({
                    where: { id: note.id, journalEntryId: null },
                    data: { updatedAt: new Date() },
                })
                if (claimed.count === 0) return
                await tx.trainingJournalEntry.create({
                    data: {
                        id: entryId,
                        workspaceId: f.workspaceId,
                        userId: f.userId,
                        entryDate: new Date(`${day}T00:00:00.000Z`),
                        body: reviewNoteJournalBody(note.text, clip.title, note.atSec),
                        kind: note.kind,
                        ...links,
                    },
                })
                await tx.reviewNote.update({
                    where: { id: note.id },
                    data: { journalEntryId: entryId },
                })
            })
        }
        return await serializeMyReviewClipDetail(this.prisma, this.files, clip, f.userId)
    }
}
