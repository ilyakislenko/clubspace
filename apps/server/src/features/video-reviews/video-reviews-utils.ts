// Pure rules of «Разбор видео»: upload limits, storage keys, statuses.

// A clip is a short piece of drilling or sparring, not a lesson.
export const MAX_REVIEW_CLIP_BYTES = 500 * 1024 * 1024
export const MAX_REVIEW_CLIP_DURATION_SEC = 10 * 60

/** Storage of a clip: the upload, and the HLS renditions + cover (private). */
export const reviewClipKeys = (clipId: string) => ({
    rawPrefix: `raw/review/${clipId}/`,
    rawKey: `raw/review/${clipId}/source`,
    hlsPrefix: `hls/review/${clipId}/`,
})

export type ClipStatus = 'uploading' | 'uploaded' | 'processing' | 'ready' | 'failed'
export type RequestStatus = 'open' | 'answered' | 'closed'
// What the member and the coach see.
export type ReviewDisplayStatus =
    | 'uploading'
    | 'processing'
    | 'failed'
    | RequestStatus

export const displayStatus = (
    clipStatus: string,
    requestStatus: string,
): ReviewDisplayStatus => {
    if (clipStatus === 'uploading') return 'uploading'
    if (clipStatus === 'failed') return 'failed'
    if (clipStatus !== 'ready') return 'processing'
    return requestStatus as RequestStatus
}

/**
 * Who may move a request where: staff answer, close or reopen; the member
 * closes their own request or reopens it to ask again. Nothing changes a
 * request whose clip never made it through the upload.
 */
export const canSetStatus = (
    actor: 'owner' | 'staff',
    next: RequestStatus,
): boolean => (actor === 'staff' ? true : next !== 'answered')

/** A moment (no end) or a segment ending after it starts. */
export const isValidCommentRange = (atSec: number, endSec: number | null): boolean =>
    endSec === null || endSec > atSec

/** Coaches see the waiting requests first, then answered, then closed. */
export const REQUEST_STATUS_ORDER: Record<RequestStatus, number> = {
    open: 0,
    answered: 1,
    closed: 2,
}

// A playback token's subject for a clip: never a bare uuid, so a clip token
// can't open a club video's manifest (or the other way round).
export const reviewClipTokenSubject = (clipId: string) => `review-${clipId}`

// ---- personal clips («Мои разборы»: self-review, no coach) ----

// Personal clips a member may keep in a club at once (each up to the clip
// limits above).
export const MAX_PERSONAL_CLIPS = 30

export type PersonalClipStatus = 'uploading' | 'processing' | 'ready' | 'failed'

/** What the member sees of a personal clip: uploaded = still processing. */
export const personalClipStatus = (clipStatus: string): PersonalClipStatus =>
    clipStatus === 'uploading' || clipStatus === 'ready' || clipStatus === 'failed'
        ? clipStatus
        : 'processing'

/** A moment of a clip as «m:ss» (clips are at most 10 minutes). */
export const clipMoment = (sec: number): string => {
    const whole = Math.max(0, Math.floor(sec))
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * The journal entry made from a clip note: the note, then where it came from —
 * «тут поймал свип (разбор Спарринг с Петей, 1:05)».
 */
export const reviewNoteJournalBody = (
    text: string,
    clipTitle: string | null,
    atSec: number,
): string => {
    const source = clipTitle?.trim() ? `разбор ${clipTitle.trim()}` : 'разбор'
    return `${text.trim()} (${source}, ${clipMoment(atSec)})`
}
