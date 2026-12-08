jest.mock('../../domains/video/services/video.service', () => ({
    tooLargeMessage: (max: number) => `too large ${max}`,
}))

import {
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import { verifyPlaybackToken } from '../../shared/utils/playback-token.util'
import { CompleteMyReviewClipUploadFeature } from './complete-my-review-clip-upload.feature'
import { CompleteMyReviewClipUploadHandler } from './complete-my-review-clip-upload.handler'
import { CreateMyReviewClipFeature } from './create-my-review-clip.feature'
import { CreateMyReviewClipHandler } from './create-my-review-clip.handler'
import { DeleteMyReviewClipFeature } from './delete-my-review-clip.feature'
import { DeleteMyReviewClipHandler } from './delete-my-review-clip.handler'
import {
    GetMyReviewClipFeature,
    GetMyReviewClipPlaybackFeature,
} from './get-my-review-clip.feature'
import { GetMyReviewClipHandler, GetMyReviewClipPlaybackHandler } from './get-my-review-clip.handler'
import { ListMyReviewClipsFeature } from './list-my-review-clips.feature'
import { ListMyReviewClipsHandler } from './list-my-review-clips.handler'
import {
    AddMyReviewNoteFeature,
    AddMyReviewNoteToJournalFeature,
    DeleteMyReviewNoteFeature,
    UpdateMyReviewNoteFeature,
} from './my-review-note.feature'
import {
    AddMyReviewNoteHandler,
    AddMyReviewNoteToJournalHandler,
    DeleteMyReviewNoteHandler,
    UpdateMyReviewNoteHandler,
} from './my-review-note.handler'
import { MAX_PERSONAL_CLIPS } from './video-reviews-utils'

// ---- an in-memory club -------------------------------------------------

const W = 'w1'
const OWNER = 'owner'
const A = 'member-a'
const B = 'member-b'
const COACH = 'coach'

const CLIP = '00000000-0000-4000-8000-00000000c001'
const PLAN_A = '00000000-0000-4000-8000-0000000000a1'
const STEP_A = '00000000-0000-4000-8000-0000000000a2'
const PLAN_A2 = '00000000-0000-4000-8000-0000000000a3'
const PLAN_B = '00000000-0000-4000-8000-0000000000b1'
const STEP_B = '00000000-0000-4000-8000-0000000000b2'

const day = (n: number) => new Date(`2026-06-${String(n).padStart(2, '0')}T10:00:00Z`)

type Clip = {
    id: string
    workspaceId: string
    ownerUserId: string
    title: string | null
    status: string
    errorMessage: string | null
    rawBucket: string
    rawKey: string
    hlsBucket: string
    hlsMasterKey: string | null
    thumbnailKey: string | null
    duration: number | null
    sizeBytes: bigint | null
    createdAt: Date
    // Sent to coaches (a VideoReviewRequest exists).
    requested?: boolean
}
type Note = {
    id: string
    clipId: string
    authorUserId: string
    atSec: number
    endSec: number | null
    text: string
    kind: string | null
    planId: string | null
    stepId: string | null
    journalEntryId: string | null
    createdAt: Date
    updatedAt: Date
}

const clip = (id: string, over: Partial<Clip> = {}): Clip => ({
    id,
    workspaceId: W,
    ownerUserId: A,
    title: 'Спарринг с Петей',
    status: 'ready',
    errorMessage: null,
    rawBucket: 'bucket',
    rawKey: `raw/review/${id}/source`,
    hlsBucket: 'bucket',
    hlsMasterKey: `hls/review/${id}/master.m3u8`,
    thumbnailKey: null,
    duration: 300,
    sizeBytes: null,
    createdAt: day(1),
    ...over,
})

const note = (id: string, over: Partial<Note> = {}): Note => ({
    id,
    clipId: CLIP,
    authorUserId: A,
    atSec: 65,
    endSec: null,
    text: 'тут поймал свип',
    kind: null,
    planId: null,
    stepId: null,
    journalEntryId: null,
    createdAt: day(2),
    updatedAt: day(2),
    ...over,
})

// Each member's own plans and steps.
const plans = [
    { id: PLAN_A, userId: A, workspaceId: W, title: 'Гард' },
    { id: PLAN_A2, userId: A, workspaceId: W, title: 'Проходы' },
    { id: PLAN_B, userId: B, workspaceId: W, title: 'Чужой план' },
]
const steps = [
    { id: STEP_A, planId: PLAN_A, title: 'Свип ножницами' },
    { id: STEP_B, planId: PLAN_B, title: 'Чужой шаг' },
]

const build = (o: { clips?: Clip[]; notes?: Note[]; objectSize?: number } = {}) => {
    const clips = o.clips ?? [clip(CLIP)]
    const notes = o.notes ?? []
    const entries: Record<string, unknown>[] = []
    const members: Record<string, { status: string; accessUntil: Date | null }> = {
        [A]: { status: 'ACTIVE', accessUntil: null },
        [B]: { status: 'ACTIVE', accessUntil: null },
        [COACH]: { status: 'ACTIVE', accessUntil: null },
    }
    let seq = 0
    const withRelations = (c: Clip) => {
        const { requested, ...row } = c
        return {
            ...row,
            request: requested ? { id: `req-${c.id}` } : null,
            _count: { notes: notes.filter((n) => n.clipId === c.id).length },
        }
    }
    type ClipWhere = { ownerUserId: string; workspaceId: string; request: { is: null } }
    const matches = (c: Clip, w: ClipWhere) =>
        c.ownerUserId === w.ownerUserId &&
        c.workspaceId === w.workspaceId &&
        (w.request.is === null ? !c.requested : true)
    const prisma = {
        workspace: { findUnique: jest.fn(async () => ({ ownerId: OWNER })) },
        workspaceMember: {
            findUnique: jest.fn(
                async (args: { where: { userId_workspaceId: { userId: string } } }) =>
                    members[args.where.userId_workspaceId.userId] ?? null,
            ),
        },
        reviewClip: {
            count: jest.fn(
                async ({ where }: { where: ClipWhere }) =>
                    clips.filter((c) => matches(c, where)).length,
            ),
            create: jest.fn(async ({ data }: { data: Partial<Clip> }) => {
                const row = clip(data.id!, {
                    ...data,
                    hlsMasterKey: null,
                    duration: null,
                    createdAt: day(9),
                })
                clips.push(row)
                return withRelations(row)
            }),
            findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
                const c = clips.find((x) => x.id === where.id)
                return c ? withRelations(c) : null
            }),
            findMany: jest.fn(async ({ where }: { where: ClipWhere }) =>
                clips
                    .filter((c) => matches(c, where))
                    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                    .map(withRelations),
            ),
            update: jest.fn(
                async ({ where, data }: { where: { id: string }; data: Partial<Clip> }) => {
                    Object.assign(clips.find((c) => c.id === where.id)!, data)
                },
            ),
            // Only a clip still in the status asked for moves.
            updateMany: jest.fn(
                async ({
                    where,
                    data,
                }: {
                    where: { id: string; status: string }
                    data: Partial<Clip>
                }) => {
                    const row = clips.find((c) => c.id === where.id && c.status === where.status)
                    if (row) Object.assign(row, data)
                    return { count: row ? 1 : 0 }
                },
            ),
            delete: jest.fn(async ({ where }: { where: { id: string } }) => {
                clips.splice(clips.findIndex((c) => c.id === where.id), 1)
                // FK cascade.
                for (const n of notes.filter((x) => x.clipId === where.id)) {
                    notes.splice(notes.indexOf(n), 1)
                }
            }),
        },
        reviewNote: {
            findMany: jest.fn(
                async ({ where }: { where: { clipId: string; authorUserId: string } }) =>
                    notes
                        .filter(
                            (n) => n.clipId === where.clipId && n.authorUserId === where.authorUserId,
                        )
                        .sort((a, b) => a.atSec - b.atSec)
                        .map((n) => {
                            const plan = plans.find((x) => x.id === n.planId)
                            const step = steps.find((x) => x.id === n.stepId)
                            return {
                                ...n,
                                plan: plan ? { title: plan.title } : null,
                                step: step ? { title: step.title } : null,
                            }
                        }),
            ),
            findUnique: jest.fn(
                async ({ where }: { where: { id: string } }) =>
                    notes.find((n) => n.id === where.id) ?? null,
            ),
            create: jest.fn(async ({ data }: { data: Partial<Note> }) => {
                const row = note(`n-new-${++seq}`, data)
                notes.push(row)
                return row
            }),
            update: jest.fn(
                async ({ where, data }: { where: { id: string }; data: Partial<Note> }) => {
                    const row = notes.find((n) => n.id === where.id)!
                    Object.assign(row, data)
                    return row
                },
            ),
            // The claim: only a note not yet in the journal.
            updateMany: jest.fn(
                async ({ where }: { where: { id: string; journalEntryId: null } }) => ({
                    count: notes.some((n) => n.id === where.id && n.journalEntryId === null)
                        ? 1
                        : 0,
                }),
            ),
            delete: jest.fn(async ({ where }: { where: { id: string } }) => {
                notes.splice(notes.findIndex((n) => n.id === where.id), 1)
            }),
        },
        // resolveJournalLinks: only the caller's own plans and steps in this club.
        studyPlanItem: {
            findFirst: jest.fn(
                async ({
                    where,
                }: {
                    where: { id: string; plan: { userId: string; workspaceId: string } }
                }) => {
                    const step = steps.find((s) => s.id === where.id)
                    const plan = plans.find((x) => x.id === step?.planId)
                    return step &&
                        plan?.userId === where.plan.userId &&
                        plan.workspaceId === where.plan.workspaceId
                        ? { planId: step.planId }
                        : null
                },
            ),
        },
        studyPlan: {
            findFirst: jest.fn(
                async ({ where }: { where: { id: string; userId: string; workspaceId: string } }) =>
                    plans.some(
                        (x) =>
                            x.id === where.id &&
                            x.userId === where.userId &&
                            x.workspaceId === where.workspaceId,
                    )
                        ? { id: where.id }
                        : null,
            ),
        },
        trainingJournalEntry: {
            create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
                entries.push(data)
                return data
            }),
        },
        // Interactive transactions run on the same in-memory club.
        $transaction: jest.fn(
            async (fn: (tx: never) => Promise<unknown>, _options?: unknown): Promise<unknown> =>
                fn(prisma as never),
        ),
    }
    const files = {
        getMaxVideoUploadBytes: jest.fn(() => 2 * 1024 ** 3),
        getDefaultBucketName: jest.fn(() => 'bucket'),
        getPresignedPutUrl: jest.fn(async (p: { key: string }) => ({
            url: `put:${p.key}`,
            method: 'PUT' as const,
        })),
        getPresignedGetUrl: jest.fn(async (p: { key: string }) => `get:${p.key}`),
        getObjectSize: jest.fn(async () => o.objectSize ?? 1000),
        deleteObject: jest.fn(async () => undefined),
        deleteObjectsByPrefix: jest.fn(async () => undefined),
    }
    const transcode = { enqueueReviewClip: jest.fn(async () => undefined) }
    return { prisma, files, transcode, clips, notes, entries }
}

type Deps = ReturnType<typeof build>
const p = (d: Deps) => d.prisma as never
const fl = (d: Deps) => d.files as never

const get = (d: Deps, userId = A, clipId = CLIP) =>
    new GetMyReviewClipHandler(p(d), fl(d)).execute(new GetMyReviewClipFeature(userId, W, clipId))

const addNote = (d: Deps, over: Record<string, unknown> = {}, userId = A, clipId = CLIP) =>
    new AddMyReviewNoteHandler(p(d), fl(d)).execute(
        new AddMyReviewNoteFeature(userId, W, clipId, {
            atSec: 65,
            endSec: null,
            text: 'тут поймал свип',
            kind: null,
            planId: null,
            stepId: null,
            ...over,
        } as never),
    )

const toJournal = (d: Deps, noteId: string, userId = A, clipId = CLIP) =>
    new AddMyReviewNoteToJournalHandler(p(d), fl(d)).execute(
        new AddMyReviewNoteToJournalFeature(userId, W, clipId, noteId),
    )

// ---- clips ---------------------------------------------------------------

describe('CreateMyReviewClipHandler', () => {
    const create = (d: Deps, over: Record<string, unknown> = {}, userId = A) =>
        new CreateMyReviewClipHandler(p(d), fl(d)).execute(
            new CreateMyReviewClipFeature(userId, W, {
                title: 'Спарринг',
                contentType: 'video/mp4',
                sizeBytes: 5000,
                ...over,
            } as never),
        )

    it('creates a titled clip with no request and signs the upload', async () => {
        const d = build({ clips: [] })
        const res = await create(d)
        const row = d.clips[0]
        expect(row).toMatchObject({
            workspaceId: W,
            ownerUserId: A,
            title: 'Спарринг',
            status: 'uploading',
            rawKey: `raw/review/${row.id}/source`,
        })
        // No request is ever created (the mock has no videoReviewRequest).
        expect(d.files.getPresignedPutUrl).toHaveBeenCalledWith({
            bucket: 'bucket',
            key: `raw/review/${row.id}/source`,
            contentType: 'video/mp4',
            contentLength: 5000,
        })
        expect(res).toMatchObject({
            clip: { id: row.id, title: 'Спарринг', status: 'uploading', notesCount: 0 },
            upload: { method: 'PUT' },
        })
    })

    it("refuses a user who isn't an active member", async () => {
        const d = build()
        await expect(create(d, {}, 'stranger')).rejects.toBeInstanceOf(ForbiddenError)
        expect(d.prisma.reviewClip.create).not.toHaveBeenCalled()
    })

    it("respects the server's smaller upload limit", async () => {
        const d = build()
        d.files.getMaxVideoUploadBytes.mockReturnValue(1000)
        await expect(create(d, { sizeBytes: 1001 })).rejects.toBeInstanceOf(BadRequestError)
        expect(d.prisma.reviewClip.create).not.toHaveBeenCalled()
    })

    it(`refuses a ${MAX_PERSONAL_CLIPS + 1}th personal clip; clips sent to coaches don't count`, async () => {
        const kept = Array.from({ length: MAX_PERSONAL_CLIPS }, (_, i) => clip(`p${i}`))
        const full = build({ clips: kept })
        await expect(create(full)).rejects.toBeInstanceOf(BadRequestError)
        expect(full.prisma.reviewClip.create).not.toHaveBeenCalled()

        const requested = kept.map((c, i) => (i === 0 ? { ...c, requested: true } : c))
        await expect(create(build({ clips: requested }))).resolves.toMatchObject({
            clip: { status: 'uploading' },
        })
    })

    it('counts and creates in one serializable transaction, retrying a conflict once', async () => {
        const d = build({ clips: [] })
        d.prisma.$transaction.mockRejectedValueOnce({ code: 'P2034' })
        await expect(create(d)).resolves.toMatchObject({ clip: { status: 'uploading' } })
        expect(d.prisma.$transaction).toHaveBeenCalledTimes(2)
        expect(d.prisma.$transaction.mock.calls[1][1]).toEqual({ isolationLevel: 'Serializable' })
        expect(d.clips).toHaveLength(1)
    })

    it('answers 409 when the retry conflicts again', async () => {
        const d = build({ clips: [] })
        d.prisma.$transaction
            .mockRejectedValueOnce({ code: 'P2034' })
            .mockRejectedValueOnce({ code: 'P2034' })
        await expect(create(d)).rejects.toBeInstanceOf(ConflictError)
        expect(d.clips).toEqual([])
    })
})

describe('CompleteMyReviewClipUploadHandler', () => {
    const complete = (d: Deps, userId = A, clipId = CLIP) =>
        new CompleteMyReviewClipUploadHandler(p(d), fl(d), d.transcode as never).execute(
            new CompleteMyReviewClipUploadFeature(userId, W, clipId),
        )
    const uploading = (over: Partial<Clip> = {}) =>
        build({ clips: [clip(CLIP, { status: 'uploading', hlsMasterKey: null, ...over })] })

    it('measures the upload and queues the transcode', async () => {
        const d = uploading()
        const res = await complete(d)
        expect(d.clips[0]).toMatchObject({ status: 'uploaded', sizeBytes: BigInt(1000) })
        expect(d.transcode.enqueueReviewClip).toHaveBeenCalledWith(CLIP)
        expect(res.status).toBe('processing')
    })

    it('a concurrent «complete» that lost the move queues nothing', async () => {
        const d = uploading()
        d.prisma.reviewClip.updateMany.mockResolvedValueOnce({ count: 0 })
        await complete(d)
        expect(d.transcode.enqueueReviewClip).not.toHaveBeenCalled()
    })

    it('fails and removes an upload over the limit', async () => {
        const d = uploading()
        d.files.getMaxVideoUploadBytes.mockReturnValue(500)
        await expect(complete(d)).rejects.toBeInstanceOf(BadRequestError)
        expect(d.clips[0].status).toBe('failed')
        expect(d.files.deleteObject).toHaveBeenCalled()
        expect(d.transcode.enqueueReviewClip).not.toHaveBeenCalled()
    })

    it.each([
        ['another member', uploading(), B],
        ['a clip sent to coaches', uploading({ requested: true }), A],
    ])('is a 404 for %s', async (_, d, userId) => {
        await expect(complete(d, userId)).rejects.toBeInstanceOf(NotFoundError)
        expect(d.transcode.enqueueReviewClip).not.toHaveBeenCalled()
    })
})

describe('ListMyReviewClipsHandler', () => {
    it("lists only the caller's personal clips in this club, newest first", async () => {
        const d = build({
            clips: [
                clip('old', { createdAt: day(1) }),
                clip('new', { createdAt: day(5), status: 'uploaded' }),
                clip('sent', { requested: true }),
                clip('theirs', { ownerUserId: B }),
                clip('elsewhere', { workspaceId: 'w2' }),
            ],
            notes: [note('n1', { clipId: 'old' })],
        })
        const res = await new ListMyReviewClipsHandler(p(d), fl(d)).execute(
            new ListMyReviewClipsFeature(A, W),
        )
        expect(d.prisma.reviewClip.findMany.mock.calls[0][0].where).toEqual({
            ownerUserId: A,
            workspaceId: W,
            request: { is: null },
        })
        expect(res.items.map((i) => [i.id, i.status, i.notesCount])).toEqual([
            ['new', 'processing', 0],
            ['old', 'ready', 1],
        ])
    })
})

describe('GetMyReviewClipHandler', () => {
    it('returns the clip with its notes in time order and the plan/step titles', async () => {
        const d = build({
            notes: [
                note('late', { atSec: 200, text: 'тут прошли', kind: 'mistake' }),
                note('early', { atSec: 5, planId: PLAN_A, stepId: STEP_A, kind: 'worked' }),
            ],
        })
        const res = await get(d)
        expect(res).toMatchObject({ id: CLIP, title: 'Спарринг с Петей', notesCount: 2 })
        expect(res.notes.map((n) => n.id)).toEqual(['early', 'late'])
        expect(res.notes[0]).toMatchObject({
            kind: 'worked',
            planTitle: 'Гард',
            stepTitle: 'Свип ножницами',
            journalEntryId: null,
        })
    })

    it.each([
        ['another member', B],
        ["the member's coach", COACH],
        ['the club owner', OWNER],
    ])('is a 404 for %s — nobody else reads the notes', async (_, userId) => {
        const d = build({ notes: [note('n1')] })
        await expect(get(d, userId)).rejects.toBeInstanceOf(NotFoundError)
        expect(d.prisma.reviewNote.findMany).not.toHaveBeenCalled()
    })

    it('is a 404 for a clip sent to coaches (that is a request, not a personal clip)', async () => {
        const d = build({ clips: [clip(CLIP, { requested: true })] })
        await expect(get(d)).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe('GetMyReviewClipPlaybackHandler', () => {
    const playback = (d: Deps, userId = A) =>
        new GetMyReviewClipPlaybackHandler(p(d)).execute(
            new GetMyReviewClipPlaybackFeature(userId, W, CLIP),
        )

    it('signs a link bound to the clip and the member', async () => {
        const { hlsUrl } = await playback(build())
        expect(hlsUrl).toContain(`/review-clips/${CLIP}/manifest.m3u8?token=`)
        const token = decodeURIComponent(hlsUrl.split('token=')[1])
        expect(verifyPlaybackToken(token)).toMatchObject({
            videoId: `review-${CLIP}`,
            userId: A,
        })
    })

    it('refuses a clip still processing', async () => {
        const d = build({ clips: [clip(CLIP, { status: 'processing', hlsMasterKey: null })] })
        await expect(playback(d)).rejects.toBeInstanceOf(BadRequestError)
    })

    it('is a 404 for a coach', async () => {
        await expect(playback(build(), COACH)).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe('DeleteMyReviewClipHandler', () => {
    const remove = (d: Deps, userId = A) =>
        new DeleteMyReviewClipHandler(p(d), fl(d)).execute(
            new DeleteMyReviewClipFeature(userId, W, CLIP),
        )

    it('removes the files, the clip and its notes', async () => {
        const d = build({ notes: [note('n1')] })
        await expect(remove(d)).resolves.toEqual({ status: 'deleted' })
        expect(d.files.deleteObjectsByPrefix.mock.calls.map((c) => c[0])).toEqual([
            { bucket: 'bucket', prefix: `raw/review/${CLIP}/` },
            { bucket: 'bucket', prefix: `hls/review/${CLIP}/` },
        ])
        expect(d.clips).toEqual([])
        expect(d.notes).toEqual([])
    })

    it("is a 404 for another member's clip", async () => {
        const d = build()
        await expect(remove(d, B)).rejects.toBeInstanceOf(NotFoundError)
        expect(d.prisma.reviewClip.delete).not.toHaveBeenCalled()
    })
})

// ---- notes -----------------------------------------------------------------

describe('AddMyReviewNoteHandler', () => {
    it('adds a typed note on a step of the member’s plan (the step sets the plan)', async () => {
        const d = build()
        const res = await addNote(d, { kind: 'worked', stepId: STEP_A })
        expect(d.notes[0]).toMatchObject({
            clipId: CLIP,
            authorUserId: A,
            atSec: 65,
            kind: 'worked',
            planId: PLAN_A,
            stepId: STEP_A,
        })
        expect(res.notes).toHaveLength(1)
        expect(res.notes[0]).toMatchObject({ planTitle: 'Гард', stepTitle: 'Свип ножницами' })
    })

    it.each([
        ["another member's step", { stepId: STEP_B }],
        ["another member's plan", { planId: PLAN_B }],
    ])('refuses %s', async (_, links) => {
        const d = build()
        await expect(addNote(d, links)).rejects.toBeInstanceOf(NotFoundError)
        expect(d.prisma.reviewNote.create).not.toHaveBeenCalled()
    })

    it('refuses a step of a different plan than the one sent', async () => {
        const d = build()
        await expect(addNote(d, { planId: PLAN_A2, stepId: STEP_A })).rejects.toBeInstanceOf(
            BadRequestError,
        )
    })

    it.each([
        ['a clip still processing', build({ clips: [clip(CLIP, { status: 'processing' })] }), {}],
        ['a moment past the end', build(), { atSec: 301 }],
        ['a segment ending before it starts', build(), { atSec: 10, endSec: 10 }],
    ])('refuses %s', async (_, d, over) => {
        await expect(addNote(d, over)).rejects.toBeInstanceOf(BadRequestError)
        expect(d.prisma.reviewNote.create).not.toHaveBeenCalled()
    })

    it("is a 404 on another member's clip", async () => {
        const d = build()
        await expect(addNote(d, {}, B)).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe('UpdateMyReviewNoteHandler', () => {
    const update = (d: Deps, noteId: string, payload: Record<string, unknown>, clipId = CLIP) =>
        new UpdateMyReviewNoteHandler(p(d), fl(d)).execute(
            new UpdateMyReviewNoteFeature(A, W, clipId, noteId, payload as never),
        )

    it('changes only the fields sent', async () => {
        const d = build({ notes: [note('n1', { planId: PLAN_A, stepId: STEP_A })] })
        await update(d, 'n1', { text: 'тут прошли', kind: 'mistake' })
        expect(d.notes[0]).toMatchObject({
            text: 'тут прошли',
            kind: 'mistake',
            atSec: 65,
            planId: PLAN_A,
            stepId: STEP_A,
        })
    })

    it('a new plan without a step drops the old step', async () => {
        const d = build({ notes: [note('n1', { planId: PLAN_A, stepId: STEP_A })] })
        await update(d, 'n1', { planId: PLAN_A2 })
        expect(d.notes[0]).toMatchObject({ planId: PLAN_A2, stepId: null })
    })

    it("refuses another member's step", async () => {
        const d = build({ notes: [note('n1')] })
        await expect(update(d, 'n1', { stepId: STEP_B })).rejects.toBeInstanceOf(NotFoundError)
        expect(d.prisma.reviewNote.update).not.toHaveBeenCalled()
    })

    it('is a 404 for a note of another clip', async () => {
        const d = build({
            clips: [clip(CLIP), clip('other')],
            notes: [note('n1', { clipId: 'other' })],
        })
        await expect(update(d, 'n1', { text: 'x' })).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe('DeleteMyReviewNoteHandler', () => {
    it('removes the note', async () => {
        const d = build({ notes: [note('n1'), note('n2', { atSec: 100 })] })
        const res = await new DeleteMyReviewNoteHandler(p(d), fl(d)).execute(
            new DeleteMyReviewNoteFeature(A, W, CLIP, 'n1'),
        )
        expect(res.notes.map((n) => n.id)).toEqual(['n2'])
    })

    it("is a 404 on another member's clip", async () => {
        const d = build({ notes: [note('n1')] })
        await expect(
            new DeleteMyReviewNoteHandler(p(d), fl(d)).execute(
                new DeleteMyReviewNoteFeature(B, W, CLIP, 'n1'),
            ),
        ).rejects.toBeInstanceOf(NotFoundError)
        expect(d.notes).toHaveLength(1)
    })
})

describe('AddMyReviewNoteToJournalHandler', () => {
    it('makes a journal entry for today from the note and marks the note', async () => {
        const d = build({
            notes: [note('n1', { kind: 'worked', planId: PLAN_A, stepId: STEP_A })],
        })
        const today = new Date().toISOString().slice(0, 10)
        const res = await toJournal(d, 'n1')
        expect(d.entries).toHaveLength(1)
        const entry = d.entries[0]
        expect(entry).toMatchObject({
            workspaceId: W,
            userId: A,
            body: 'тут поймал свип (разбор Спарринг с Петей, 1:05)',
            kind: 'worked',
            planId: PLAN_A,
            planItemId: STEP_A,
            entryDate: new Date(`${today}T00:00:00.000Z`),
        })
        expect(res.notes[0].journalEntryId).toBe(entry.id)
    })

    it('an untyped note with no plan makes an untyped entry', async () => {
        const d = build({ notes: [note('n1', { atSec: 7 })] })
        await toJournal(d, 'n1')
        expect(d.entries[0]).toMatchObject({
            body: 'тут поймал свип (разбор Спарринг с Петей, 0:07)',
            kind: null,
            planId: null,
            planItemId: null,
        })
    })

    it('a second «В дневник» makes no second entry', async () => {
        const d = build({ notes: [note('n1')] })
        await toJournal(d, 'n1')
        const again = await toJournal(d, 'n1')
        expect(d.entries).toHaveLength(1)
        expect(again.notes[0].journalEntryId).toBe(d.entries[0].id)
    })

    it('a concurrent «В дневник» that lost the claim makes no entry', async () => {
        const d = build({ notes: [note('n1')] })
        // The other request claimed the note after we read it.
        d.prisma.reviewNote.updateMany.mockResolvedValueOnce({ count: 0 })
        await toJournal(d, 'n1')
        expect(d.prisma.trainingJournalEntry.create).not.toHaveBeenCalled()
        expect(d.prisma.reviewNote.update).not.toHaveBeenCalled()
    })

    it.each([
        ['another member', B],
        ['a coach', COACH],
    ])('is a 404 for %s', async (_, userId) => {
        const d = build({ notes: [note('n1')] })
        await expect(toJournal(d, 'n1', userId)).rejects.toBeInstanceOf(NotFoundError)
        expect(d.prisma.trainingJournalEntry.create).not.toHaveBeenCalled()
    })
})
