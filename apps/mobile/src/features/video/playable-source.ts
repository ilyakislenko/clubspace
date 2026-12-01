import { getStreamingUri, getVideo, type VideoDetail } from "../../shared/api/videos"
import { getCachedVideo, getOfflineVideoState } from "../offline/offline-store"
import { lostReasonMessage } from "../offline/offline-types"

export type PlayableLesson = {
  video: VideoDetail
  uri: string
  // Playing the downloaded copy.
  offline: boolean
}

/**
 * A lesson's details and what to play, by VideoScreen's rules: the downloaded
 * copy whenever there is one (online too — it starts at once and spends no
 * traffic), else the stream, and the downloaded copy with its stored details
 * when the server can't be reached. `stream`: the copy failed to play — the
 * stream only.
 */
export const resolvePlayableLesson = async (
  workspaceId: string,
  videoId: string,
  opts?: { stream?: boolean },
): Promise<PlayableLesson> => {
  const local = await getOfflineVideoState(videoId, { revalidate: true })
  try {
    const video = await getVideo({ workspaceId, videoId })
    if (local.status === "ready" && !opts?.stream) {
      return { video, uri: local.uri, offline: true }
    }
    return { video, uri: await getStreamingUri({ videoId }), offline: false }
  } catch (err) {
    const cached = opts?.stream ? null : await getCachedVideo(videoId)
    if (cached) return { video: cached.video, uri: cached.videoUri, offline: true }
    if (local.status === "lost") throw new Error(lostReasonMessage(local.reason))
    throw err
  }
}
