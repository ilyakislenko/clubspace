import type { ComponentType } from "react"
import type { StyleProp, ViewStyle } from "react-native"

// A tiny player interface shared by the native (expo-video) and web (Plyr)
// implementations, resolved per-platform via `use-player.tsx` /
// `use-player.web.tsx`. It exposes only what VideoScreen and the player
// overlay actually drive: read/seek position, read duration and frame rate,
// set speed, play/pause, and a "reached the end" event (mapped to the DOM
// `ended` event on web).
export type PlayerHandle = {
  currentTime: number
  readonly duration: number | undefined
  // Frames per second of the current video track; null when unknown.
  readonly frameRate: number | null
  // Pixel size of the current video track (places drawings on the picture
  // inside its letterbox); null until known.
  readonly videoSize: { width: number; height: number } | null
  playbackRate: number
  readonly playing: boolean
  // Sound off (the compare screen plays one side's audio only).
  muted: boolean
  play: () => void
  pause: () => void
  addListener: (event: "playToEnd", cb: () => void) => { remove: () => void }
}

export type PlayerSurfaceProps = {
  style?: StyleProp<ViewStyle>
  contentFit?: "contain" | "cover" | "fill"
  // Flip the picture horizontally (only the picture, never any controls).
  mirrored?: boolean
  // The lesson's active subtitle track, for when the browser's own player
  // takes the picture over (iPhone fullscreen, element fullscreen,
  // picture-in-picture) and SubtitleOverlay can't be seen. Native ignores it:
  // its fullscreen keeps the overlay.
  subtitle?: { url: string; language: string; label: string } | null
}

export type UsePlayerResult = {
  player: PlayerHandle
  // The element that actually renders the video (expo VideoView / Plyr <video>).
  PlayerSurface: ComponentType<PlayerSurfaceProps>
  // The current source failed to load or decode (player error state).
  failed: boolean
  // true = the surface brings its own controls (Plyr on web); false = the
  // bare picture (native), which VideoScreen covers with PlayerOverlay.
  builtInControls: boolean
}
