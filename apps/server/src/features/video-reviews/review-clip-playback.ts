import { environment } from '../../environments/environment'
import { BadRequestError } from '../../shared/errors/shared.errors'
import { issuePlaybackToken } from '../../shared/utils/playback-token.util'
import { reviewClipTokenSubject } from './video-reviews-utils'

/**
 * The signed HLS link to a transcoded clip through the server's proxy
 * (review-clip-manifest.controller), for a viewer the caller already let in.
 * The token is bound to `review-<clipId>` and the viewer, so the proxy can
 * re-check who watches on every fetch.
 */
export function reviewClipPlaybackUrl(
    clip: { id: string; status: string; hlsMasterKey: string | null },
    userId: string,
): { hlsUrl: string } {
    if (clip.status !== 'ready' || !clip.hlsMasterKey) {
        throw new BadRequestError({ message: 'Видео ещё обрабатывается' })
    }
    const token = issuePlaybackToken({ videoId: reviewClipTokenSubject(clip.id), userId })
    const base = environment.rootUrl.replace(/\/$/, '')
    return {
        hlsUrl: `${base}/review-clips/${clip.id}/manifest.m3u8?token=${encodeURIComponent(token)}`,
    }
}
