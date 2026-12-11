const MAX_RESUME_DRIFT_SEC = 1.5
const MIN_RESUME_DRIFT_SEC = 0.05

/**
 * Safari can advance the playhead slightly on resume. A seek made immediately
 * before the original play() resets it without requiring a second, potentially
 * gesture-blocked play() call. The play event remains a fallback for native
 * iOS fullscreen controls, which do not call the element's JS play method.
 */
type PendingPlay = { at: number; source: number }

export function installIosResumeCorrection(video: HTMLVideoElement): () => void {
  let pausedAt: number | null = null
  let pendingPlay: PendingPlay | null = null
  let preparingPlay: PendingPlay | null = null
  let sourceGeneration = 0
  const nativePlay = video.play.bind(video)
  const ownPlay = Object.getOwnPropertyDescriptor(video, "play")

  const remember = () => {
    if (pendingPlay && Math.abs(video.currentTime - pendingPlay.at) > 0.001) {
      pendingPlay = null
    }
    if (video.paused && !video.ended) pausedAt = video.currentTime
  }
  const forget = () => {
    pausedAt = null
    if (preparingPlay && pendingPlay === preparingPlay) {
      preparingPlay = null
      return
    }
    pendingPlay = null
  }
  const onSourceChange = () => {
    sourceGeneration += 1
    pausedAt = null
    pendingPlay = null
    preparingPlay = null
  }
  const onPlay = () => {
    const at = pendingPlay?.at ?? pausedAt
    pendingPlay = null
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
    let attempt: PendingPlay | null = null
    if (at != null && video.paused && !video.ended && !video.seeking) {
      const ahead = video.currentTime - at
      if (ahead >= 0 && ahead <= MAX_RESUME_DRIFT_SEC) {
        attempt = { at, source: sourceGeneration }
        pendingPlay = attempt
        preparingPlay = attempt
        pausedAt = null
        try {
          // Run before nativePlay(), in the original user-activated call stack.
          video.currentTime = at
          if (!video.seeking && preparingPlay === attempt) preparingPlay = null
        } catch {
          if (pendingPlay === attempt) pendingPlay = null
          if (preparingPlay === attempt) preparingPlay = null
        }
      }
    }
    const result = nativePlay()
    if (attempt) {
      void result.catch(() => {
        if (pendingPlay === attempt && sourceGeneration === attempt.source) {
          pendingPlay = null
          pausedAt = attempt.at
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
