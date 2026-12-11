const MAX_RESUME_DRIFT_SEC = 1.5
const MIN_RESUME_DRIFT_SEC = 0.05

/**
 * Safari can advance the playhead slightly on resume. A seek made immediately
 * before the original play() resets it without requiring a second, potentially
 * gesture-blocked play() call. The play event remains a fallback for native
 * iOS fullscreen controls, which do not call the element's JS play method.
 */
export function installIosResumeCorrection(video: HTMLVideoElement): () => void {
  let pausedAt: number | null = null
  let pendingPlayAt: number | null = null
  const nativePlay = video.play.bind(video)
  const ownPlay = Object.getOwnPropertyDescriptor(video, "play")

  const remember = () => {
    if (video.paused && !video.ended) pausedAt = video.currentTime
  }
  const forget = () => {
    pausedAt = null
  }
  const onSourceChange = () => {
    pausedAt = null
    pendingPlayAt = null
  }
  const onPlay = () => {
    const at = pendingPlayAt ?? pausedAt
    pendingPlayAt = null
    pausedAt = null
    if (at == null || video.seeking) return
    const ahead = video.currentTime - at
    if (ahead < MIN_RESUME_DRIFT_SEC || ahead > MAX_RESUME_DRIFT_SEC) return
    try {
      video.currentTime = at
    } catch {
      /* seek rejected — keep playing */
    }
  }
  const wrappedPlay = (): Promise<void> => {
    const at = pausedAt
    if (at != null && video.paused && !video.ended && !video.seeking) {
      const ahead = video.currentTime - at
      if (ahead >= 0 && ahead <= MAX_RESUME_DRIFT_SEC) {
        pendingPlayAt = at
        pausedAt = null
        try {
          // Run before nativePlay(), in the original user-activated call stack.
          video.currentTime = at
        } catch {
          pendingPlayAt = null
        }
      }
    }
    const result = nativePlay()
    const target = pendingPlayAt
    if (target != null) {
      void result.catch(() => {
        if (pendingPlayAt === target) {
          pendingPlayAt = null
          pausedAt = target
        }
      })
    }
    return result
  }

  video.play = wrappedPlay
  video.addEventListener("pause", remember)
  video.addEventListener("seeking", forget)
  video.addEventListener("seeked", remember)
  video.addEventListener("play", onPlay)
  video.addEventListener("loadstart", onSourceChange)

  return () => {
    video.removeEventListener("pause", remember)
    video.removeEventListener("seeking", forget)
    video.removeEventListener("seeked", remember)
    video.removeEventListener("play", onPlay)
    video.removeEventListener("loadstart", onSourceChange)
    if (ownPlay) Object.defineProperty(video, "play", ownPlay)
    else Reflect.deleteProperty(video, "play")
  }
}
