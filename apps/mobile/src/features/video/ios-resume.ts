const MAX_RESUME_DRIFT_SEC = 1.5
const MIN_RESUME_DRIFT_SEC = 0.05

/**
 * Safari can advance the playhead slightly before painting the paused frame on
 * resume. Correct before letting that first resumed frame render: pause inside
 * the `play` event, seek, then call play synchronously to keep user activation.
 */
export function installIosResumeCorrection(video: HTMLVideoElement): () => void {
  let pausedAt: number | null = null

  const remember = () => {
    if (video.paused && !video.ended) pausedAt = video.currentTime
  }
  const forget = () => {
    pausedAt = null
  }
  const onPlay = () => {
    const at = pausedAt
    pausedAt = null
    if (at == null || video.seeking) return
    const ahead = video.currentTime - at
    if (ahead < MIN_RESUME_DRIFT_SEC || ahead > MAX_RESUME_DRIFT_SEC) return

    // Seeking while already playing shows the wrong frame before snapping back.
    // Pause and seek first, then resume within this user-initiated play event.
    video.pause()
    try {
      video.currentTime = at
    } catch {
      /* seek rejected — resume from the current point */
    }
    void video.play().catch(() => undefined)
  }

  video.addEventListener("pause", remember)
  video.addEventListener("seeking", forget)
  video.addEventListener("seeked", remember)
  video.addEventListener("play", onPlay)
  video.addEventListener("loadstart", forget)

  return () => {
    video.removeEventListener("pause", remember)
    video.removeEventListener("seeking", forget)
    video.removeEventListener("seeked", remember)
    video.removeEventListener("play", onPlay)
    video.removeEventListener("loadstart", forget)
  }
}
