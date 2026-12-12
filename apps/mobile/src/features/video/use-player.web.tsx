/// <reference lib="dom" />
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { isOfflineUrl } from "../offline/offline-media-cache"
import { isIosBrowser } from "../notifications/web-push"
import { installIosResumeCorrection } from "./ios-resume"
import { OfflineCacheLoader } from "./offline-hls-loader"
import { PLAYBACK_RATES } from "./player-math"
import { fetchSubtitleText } from "./subtitle-source"
import type {
  PlayerHandle,
  PlayerSurfaceProps,
  UsePlayerResult,
} from "./player-types"

// Plyr's stylesheet, bundled locally by scripts/build-pwa.mjs (no CDN — works
// offline and can't be blocked), plus a few rules so the player fills our
// fixed-size container and letterboxes portrait clips. Injected once, lazily.
let assetsInjected = false
const ensurePlyrAssets = () => {
  if (assetsInjected || typeof document === "undefined") return
  assetsInjected = true
  const link = document.createElement("link")
  link.rel = "stylesheet"
  link.href = "/vendor/plyr.css"
  document.head.appendChild(link)
  const style = document.createElement("style")
  style.textContent = [
    ".plyr{width:100%;height:100%;}",
    ".plyr__video-wrapper{height:100%;background:#000;}",
    ".plyr--video{height:100%;background:#000;}",
    ".plyr video{width:100%;height:100%;object-fit:contain;}",
    "[data-player-frame].plyr--fullscreen-fallback{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-height:none!important;margin:0!important;overflow:hidden!important;z-index:2147483647!important;}",
    "[data-player-frame].plyr--fullscreen-fallback .plyr{width:100%!important;height:100%!important;}",
    "[data-player-frame].plyr--fullscreen-fallback .plyr__video-wrapper{height:100%!important;}",
  ].join("")
  document.head.appendChild(style)
}

// Where SubtitleOverlay can't be seen — the iPhone's own fullscreen player and
// Safari's picture-in-picture — the browser draws the cues itself from a
// <track>. Everywhere else the track stays hidden and the overlay draws them,
// element fullscreen included (Plyr takes the overlay's frame fullscreen, see
// PLAYER_FRAME). The track's file is a blob: copy, so the cross-origin VTT
// needs no `crossorigin` on the <video> (which would make the media itself need
// CORS). Chromium's picture-in-picture draws no text tracks at all.
const SYSTEM_PLAYER_EVENTS = [
  "webkitbeginfullscreen",
  "webkitendfullscreen",
  "enterpictureinpicture",
  "leavepictureinpicture",
] as const

const systemPlayerShowing = (video: HTMLVideoElement): boolean =>
  (video as { webkitDisplayingFullscreen?: boolean }).webkitDisplayingFullscreen === true ||
  document.pictureInPictureElement === video

// The element Plyr takes fullscreen: the <video>'s own parent (the screen's
// picture frame), so whatever the screen draws over the picture —
// SubtitleOverlay, the up-next card — goes fullscreen with it.
const PLAYER_FRAME = "data-player-frame"

// A dblclick this soon after a finger lifted off the player is a double tap.
const TOUCH_DBLCLICK_MS = 500
// After the iPhone's fullscreen player closes, a resize this soon is the
// rotation back from it (see the scroll reset below).
const ROTATION_WAIT_MS = 1000


function useSystemPlayerSubtitles(
  elRef: React.RefObject<HTMLVideoElement | null>,
  subtitle: PlayerSurfaceProps["subtitle"],
) {
  const url = subtitle?.url ?? null
  const language = subtitle?.language ?? ""
  const label = subtitle?.label ?? ""
  useEffect(() => {
    const video = elRef.current
    if (!video || !url) return
    let cancelled = false
    let objectUrl: string | null = null
    const trackEl = document.createElement("track")
    trackEl.kind = "subtitles"
    trackEl.srclang = language
    trackEl.label = label
    const sync = (event?: Event) => {
      const on =
        event?.type === "webkitbeginfullscreen" || event?.type === "enterpictureinpicture"
          ? true
          : systemPlayerShowing(video)
      trackEl.track.mode = on ? "showing" : "hidden"
    }
    void fetchSubtitleText(url)
      .then((text) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(new Blob([text], { type: "text/vtt" }))
        trackEl.src = objectUrl
        video.appendChild(trackEl)
        sync()
      })
      .catch(() => undefined)
    for (const name of SYSTEM_PLAYER_EVENTS) video.addEventListener(name, sync)
    return () => {
      cancelled = true
      for (const name of SYSTEM_PLAYER_EVENTS) video.removeEventListener(name, sync)
      trackEl.remove()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [elRef, url, language, label])
}

export function usePlayer(uri: string | null): UsePlayerResult {
  const elRef = useRef<HTMLVideoElement | null>(null)
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const endCbs = useRef(new Set<() => void>())
  const pendingSeek = useRef<number | null>(null)
  const [failed, setFailed] = useState(false)
  const rateRef = useRef(1)
  const mutedRef = useRef(false)

  const attachRef = useCallback((el: HTMLVideoElement | null) => {
    elRef.current = el
    if (el) el.muted = mutedRef.current
    setVideoEl(el)
  }, [])

  // Stable handle. Getters/setters proxy straight to the live <video>; seeks
  // before metadata is ready are queued and applied on `loadedmetadata`.
  const player = useMemo<PlayerHandle>(
    () => ({
      get currentTime() {
        return elRef.current?.currentTime ?? 0
      },
      set currentTime(t: number) {
        const v = elRef.current
        if (v && v.readyState >= 1 && Number.isFinite(v.duration)) {
          try {
            v.currentTime = t
          } catch {
            /* seek rejected — ignore */
          }
        } else {
          pendingSeek.current = t
        }
      },
      get duration() {
        const d = elRef.current?.duration
        return typeof d === "number" && Number.isFinite(d) && d > 0 ? d : undefined
      },
      // The DOM exposes no frame rate; the frame step falls back to 30 fps.
      frameRate: null,
      get videoSize() {
        const v = elRef.current
        return v && v.videoWidth > 0
          ? { width: v.videoWidth, height: v.videoHeight }
          : null
      },
      // The element's own rate: Plyr's speed menu changes it behind our back.
      get playbackRate() {
        return elRef.current?.playbackRate ?? rateRef.current
      },
      set playbackRate(r: number) {
        rateRef.current = r
        const v = elRef.current
        if (v) {
          try {
            v.playbackRate = r
          } catch {
            /* ignore */
          }
        }
      },
      get playing() {
        const v = elRef.current
        return !!v && !v.paused && !v.ended
      },
      // Kept for an element attached later (Plyr mounts it after the handle).
      get muted() {
        return elRef.current?.muted ?? mutedRef.current
      },
      set muted(m: boolean) {
        mutedRef.current = m
        if (elRef.current) elRef.current.muted = m
      },
      play() {
        void elRef.current?.play().catch(() => undefined)
      },
      pause() {
        elRef.current?.pause()
      },
      addListener(event, cb) {
        if (event !== "playToEnd") return { remove: () => undefined }
        endCbs.current.add(cb)
        return {
          remove: () => {
            endCbs.current.delete(cb)
          },
        }
      },
    }),
    [],
  )

  // Plyr once per <video>. Its destroy() puts back a clone of the element as
  // it was at setup, so a source change must not go through it: the clone
  // would stay on screen and the new source load into a detached element.
  useEffect(() => {
    const video = videoEl
    if (!video) return
    ensurePlyrAssets()
    let destroyed = false
    let plyr: { destroy: () => void } | null = null
    // When a finger last lifted off the player: a double-click right after
    // one is a double tap (a seek), not a fullscreen request.
    const frame = video.parentElement
    let lastTouchEnd = Number.NEGATIVE_INFINITY
    const onTouchEnd = () => {
      lastTouchEnd = Date.now()
    }
    frame?.addEventListener("touchend", onTouchEnd, { passive: true })

    // Plyr emits these events on its wrapper and bubbles them to the frame.
    // Lift each React Native Web stacking context while the CSS fullscreen
    // fallback is active, then restore its inline styles on exit.
    const lifted: Array<{
      element: HTMLElement
      position: string
      zIndex: string
      overflow: string
    }> = []
    const restoreFallbackStacking = () => {
      for (const saved of lifted) {
        saved.element.style.position = saved.position
        saved.element.style.zIndex = saved.zIndex
        saved.element.style.overflow = saved.overflow
      }
      lifted.length = 0
    }
    const liftFallbackStacking = () => {
      if (!frame?.classList.contains("plyr--fullscreen-fallback")) return
      restoreFallbackStacking()
      let ancestor = frame.parentElement
      while (ancestor && ancestor !== document.body) {
        lifted.push({
          element: ancestor,
          position: ancestor.style.position,
          zIndex: ancestor.style.zIndex,
          overflow: ancestor.style.overflow,
        })
        if (window.getComputedStyle(ancestor).position === "static") {
          ancestor.style.position = "relative"
        }
        ancestor.style.zIndex = "2147483647"
        ancestor.style.overflow = "visible"
        ancestor = ancestor.parentElement
      }
    }
    frame?.addEventListener("enterfullscreen", liftFallbackStacking)
    frame?.addEventListener("exitfullscreen", restoreFallbackStacking)
    void import("plyr")
      .then((mod) => {
        if (destroyed) return
        frame?.setAttribute(PLAYER_FRAME, "")
        const PlyrCtor = ((mod as { default?: unknown }).default ??
          mod) as new (
          el: unknown,
          opts?: Record<string, unknown>,
        ) => { destroy: () => void }
        plyr = new PlyrCtor(video, {
          controls: [
            "play-large",
            "play",
            "progress",
            "current-time",
            "mute",
            "volume",
            "settings",
            "pip",
            "fullscreen",
          ],
          settings: ["speed"],
          speed: { selected: 1, options: [...PLAYBACK_RATES] },
          keyboard: { focused: true, global: false, seekTime: 5 },
          // Keep the Plyr fullscreen controls on iOS too; never hand fullscreen
          // playback to the system video player.
          fullscreen: {
            enabled: true,
            fallback: true,
            iosNative: false,
            container: `[${PLAYER_FRAME}]`,
          },
          // A double tap left or right of the centre seeks (PlayerTouchArea),
          // so a double tap no longer goes fullscreen; a mouse double-click
          // (no touch just before it) still does.
          listeners: {
            fullscreen: (event: Event) =>
              !(event.type === "dblclick" && Date.now() - lastTouchEnd < TOUCH_DBLCLICK_MS),
          },
          // Local sprite (bundled) — no CDN. blankVideo is what destroy()
          // loads to cancel the stream; Plyr's default is on its CDN, which
          // the PWA's CSP (deploy/pwa.Caddyfile) does not allow.
          iconUrl: "/vendor/plyr.svg",
          blankVideo: "/blank.mp4",
        })
      })
      .catch(() => undefined)

    return () => {
      destroyed = true
      restoreFallbackStacking()
      frame?.removeEventListener("enterfullscreen", liftFallbackStacking)
      frame?.removeEventListener("exitfullscreen", restoreFallbackStacking)
      frame?.removeEventListener("touchend", onTouchEnd)
      try {
        plyr?.destroy()
      } catch {
        /* ignore */
      }
    }
  }, [videoEl])

  // The app's document never scrolls (every screen scrolls in its own
  // ScrollView), but coming back from the iPhone's own fullscreen player —
  // rotated to landscape in it especially — Safari can leave it scrolled,
  // the lesson's header and its back arrow pushed above the screen's top.
  // Put it back on leaving, and once more on the rotation right after.
  useEffect(() => {
    const video = videoEl
    if (!video) return
    let rotationWait: ReturnType<typeof setTimeout> | undefined
    const toTop = () => {
      const page = document.scrollingElement
      if (page && (page.scrollTop !== 0 || page.scrollLeft !== 0)) window.scrollTo(0, 0)
    }
    const stopWaiting = () => {
      clearTimeout(rotationWait)
      window.removeEventListener("resize", toTop)
    }
    const onEnd = () => {
      toTop()
      stopWaiting()
      window.addEventListener("resize", toTop, { once: true })
      rotationWait = setTimeout(stopWaiting, ROTATION_WAIT_MS)
    }
    video.addEventListener("webkitendfullscreen", onEnd)
    return () => {
      video.removeEventListener("webkitendfullscreen", onEnd)
      stopWaiting()
    }
  }, [videoEl])

  // iPhone Safari can resume a paused MP4 up to 1.5 seconds past the paused
  // frame. Correct inside the play event, before the advanced frame is shown.
  useEffect(() => {
    if (!videoEl || !isIosBrowser(navigator)) return
    return installIosResumeCorrection(videoEl)
  }, [videoEl])

  // The source, swapped in place on the same element whenever the uri changes.
  useEffect(() => {
    const video = videoEl
    if (!video || !uri) return
    setFailed(false)

    let destroyed = false
    let hls: { destroy: () => void } | null = null

    if (isOfflineUrl(uri)) {
      // A downloaded lesson: its HLS playlist and segments sit in Cache
      // Storage, and hls.js reads them through OfflineCacheLoader (no
      // network, no service worker needed). Streaming below is untouched.
      // iOS's ManagedMediaSource only plays when AirPlay is off for the element.
      video.disableRemotePlayback = true
      void import("hls.js")
        .then(({ default: Hls }) => {
          if (destroyed) return
          // No MediaSource / ManagedMediaSource (older iOS): hls.js would
          // attach nothing and never report it — say it failed, so the screen
          // can fall back to the stream.
          if (!Hls.isSupported()) {
            setFailed(true)
            return
          }
          const instance = new Hls({ loader: OfflineCacheLoader })
          hls = instance
          instance.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) {
              console.warn("[player] offline playback failed", data.details)
              setFailed(true)
            }
          })
          instance.loadSource(uri)
          instance.attachMedia(video)
        })
        .catch(() => {
          if (!destroyed) setFailed(true)
        })
    } else {
      video.disableRemotePlayback = false
      video.src = uri
    }

    const applyPending = () => {
      if (pendingSeek.current != null) {
        try {
          video.currentTime = pendingSeek.current
        } catch {
          /* ignore */
        }
        pendingSeek.current = null
      }
      try {
        video.playbackRate = rateRef.current
      } catch {
        /* ignore */
      }
    }
    const onEnded = () => {
      endCbs.current.forEach((cb) => cb())
    }
    const onError = () => setFailed(true)
    video.addEventListener("loadedmetadata", applyPending)
    video.addEventListener("ended", onEnded)
    video.addEventListener("error", onError)

    return () => {
      destroyed = true
      video.removeEventListener("loadedmetadata", applyPending)
      video.removeEventListener("ended", onEnded)
      video.removeEventListener("error", onError)
      hls?.destroy()
    }
  }, [videoEl, uri])

  const PlayerSurface = useMemo(
    () =>
      // Raw DOM <video> (react-native-web runs on ReactDOM, so host elements are
      // fine). No crossOrigin, so the presigned progressive MP4 needs no S3 CORS.
      function PlayerSurface({ mirrored = false, subtitle = null }: PlayerSurfaceProps) {
        useSystemPlayerSubtitles(elRef, subtitle)
        return (
          <video
            ref={attachRef}
            playsInline
            preload="metadata"
            style={{
              width: "100%",
              height: "100%",
              backgroundColor: "#000",
              display: "block",
              // Plyr's controls are siblings of the <video>, so only the
              // picture flips.
              transform: mirrored ? "scaleX(-1)" : undefined,
            }}
          />
        )
      },
    [attachRef],
  )

  return { player, PlayerSurface, failed, builtInControls: true }
}
