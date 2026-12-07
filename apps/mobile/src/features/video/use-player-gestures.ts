import { useEffect, useRef, useState } from "react"
import { Platform, type GestureResponderEvent, type LayoutChangeEvent } from "react-native"

import { haptics } from "../../shared/haptics"
import {
  continuesSeekRun,
  continuesTapRun,
  DOUBLE_TAP_MS,
  INITIAL_TAP_STATE,
  registerTap,
  tapZone,
  type TapState,
} from "./player-math"
import type { PlayerHandle } from "./player-types"

// As on YouTube: a finger held on the picture plays at 2x until it lifts.
const BOOST_RATE = 2
const HOLD_MS = 450
// A finger that drifts further than this (px) is swiping, not holding/tapping.
const MOVE_TOLERANCE = 12
// Web: Plyr's controls (seek bar, time, settings menu) are scrubbing and
// menus, never a boost or a seek. Natively the overlay's own controls sit
// above the gesture layer and take those touches themselves.
const PLYR_CONTROLS = ".plyr__controls"
// How long the «+10 с» ripple stays after the last seek tap.
const SEEK_FEEDBACK_MS = 700

export type SeekFeedback = {
  side: "left" | "right"
  // Signed seconds seeked by the current run of taps.
  total: number
  // Changes on every seek tap, so the ripple restarts.
  key: number
}

type Options = {
  player: PlayerHandle
  // A single tap (native overlay only — on web Plyr owns single taps). Fired
  // after DOUBLE_TAP_MS left or right of the centre, where it might still
  // become a double tap.
  onTap?: () => void
  // A double tap left or right of the centre: seek by ±DOUBLE_TAP_SEEK_SEC.
  onSeekBy?: (seconds: number) => void
}

// A touch relative to the picture, plus its screen position (drift check).
type Point = { x: number; y: number; pageX: number; pageY: number }

// The parts of a DOM Touch and element read on web (no DOM lib here).
type DomTouch = { clientX: number; clientY: number }
type DomElement = { getBoundingClientRect: () => { left: number; top: number } }
type DomNode = { closest?: (selector: string) => unknown }

// Native events carry the touch's position in the view. On web the raw DOM
// TouchEvent comes through (no locationX/pageX), so it is measured against
// the view's own box.
const pointOf = (e: GestureResponderEvent): Point => {
  if (Platform.OS !== "web") {
    const { locationX, locationY, pageX, pageY } = e.nativeEvent
    return { x: locationX, y: locationY, pageX, pageY }
  }
  const { changedTouches, touches } = e.nativeEvent
  // react-native-web hands the DOM TouchEvent's Touch objects through.
  const touch = (changedTouches[0] ?? touches[0]) as unknown as DomTouch
  // …and the View's DOM node as the handler's currentTarget.
  const view = e.currentTarget as unknown as DomElement
  const box = view.getBoundingClientRect()
  return {
    x: touch.clientX - box.left,
    y: touch.clientY - box.top,
    pageX: touch.clientX,
    pageY: touch.clientY,
  }
}

// Web: the touch began on Plyr's control bar or its settings menu.
const onPlyrControls = (e: GestureResponderEvent): boolean => {
  // react-native-web passes the touched DOM node through as the target.
  const node = e.target as unknown as DomNode
  return typeof node.closest === "function" && node.closest(PLYR_CONTROLS) != null
}

// Touch handling for the picture: hold → 2x, tap → onTap, double tap left or
// right of the centre → onSeekBy(∓10). The speed boost is set on the player
// directly and the speed it had when the hold began comes back on release —
// whoever set it (our speed sheet or Plyr's own menu on web), and its saved
// preference never changes.
export function usePlayerGestures({ player, onTap, onSeekBy }: Options) {
  const [boosted, setBoosted] = useState(false)
  const [seekFeedback, setSeekFeedback] = useState<SeekFeedback | null>(null)
  // The speed to restore on release; null = no boost running.
  const boostedFrom = useRef<number | null>(null)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  // The touch in progress; `held` = it outlasted HOLD_MS (so it's no tap).
  const touch = useRef<{
    x: number
    pageX: number
    pageY: number
    moved: boolean
    held: boolean
    // When the finger came down: a tap's place in a double tap counts from
    // here, however long the finger then stays.
    at: number
  } | null>(null)
  const size = useRef({ width: 0, height: 0 })
  // The picture's top-left corner on screen, learned from the gesture
  // layer's own touches: a tap captured over a control (see captureProps)
  // reports its position relative to that control.
  const origin = useRef({ x: 0, y: 0 })
  const tapState = useRef<TapState>(INITIAL_TAP_STATE)
  const latest = useRef({ onTap, onSeekBy })
  latest.current = { onTap, onSeekBy }

  useEffect(
    () => () => {
      clearTimeout(holdTimer.current)
      clearTimeout(tapTimer.current)
      clearTimeout(feedbackTimer.current)
    },
    [],
  )

  // Returns whether a boost was active (that touch was a hold, not a tap).
  const endBoost = (): boolean => {
    const restore = boostedFrom.current
    if (restore === null) return false
    boostedFrom.current = null
    setBoosted(false)
    player.playbackRate = restore
    return true
  }

  const cancel = () => {
    clearTimeout(holdTimer.current)
    touch.current = null
    endBoost()
  }

  const begin = (e: GestureResponderEvent, point: Point) => {
    // A second finger (pinch) is neither a hold nor a tap.
    if (e.nativeEvent.touches.length > 1) return cancel()
    const at = Date.now()
    touch.current = {
      x: point.x,
      pageX: point.pageX,
      pageY: point.pageY,
      moved: false,
      held: false,
      at,
    }
    // The next tap of a double tap is down: the first one's single-tap
    // action must not fire under it.
    if (continuesTapRun(tapState.current, tapZone(point.x, size.current.width), at)) {
      clearTimeout(tapTimer.current)
    }
    clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => {
      const current = touch.current
      if (!current) return
      current.held = true
      // Boosting a paused video would do nothing visible.
      if (!player.playing) return
      boostedFrom.current = player.playbackRate
      setBoosted(true)
      player.playbackRate = BOOST_RATE
      haptics.light()
    }, HOLD_MS)
  }

  // The gesture layer's own touch: also where the picture sits on screen.
  const beginOnPicture = (e: GestureResponderEvent) => {
    const point = pointOf(e)
    origin.current = { x: point.pageX - point.x, y: point.pageY - point.y }
    begin(e, point)
  }

  const move = (e: GestureResponderEvent) => {
    const current = touch.current
    // Once boosted the finger may wander; only an unconfirmed hold is cancelled.
    if (!current || current.moved || boostedFrom.current !== null) return
    const { pageX, pageY } = pointOf(e)
    if (Math.hypot(pageX - current.pageX, pageY - current.pageY) > MOVE_TOLERANCE) {
      current.moved = true
      clearTimeout(holdTimer.current)
    }
  }

  const end = () => {
    clearTimeout(holdTimer.current)
    const current = touch.current
    touch.current = null
    if (endBoost() || !current || current.moved || current.held) return
    const { onTap: tap, onSeekBy: seekBy } = latest.current
    if (!tap && !seekBy) return
    const { state, decision } = registerTap(
      tapState.current,
      tapZone(current.x, size.current.width),
      current.at,
    )
    tapState.current = state
    clearTimeout(tapTimer.current)
    if (decision.kind === "single") {
      tap?.()
    } else if (decision.kind === "pending") {
      if (tap) {
        tapTimer.current = setTimeout(() => latest.current.onTap?.(), DOUBLE_TAP_MS)
      }
    } else {
      seekBy?.(decision.delta)
      setSeekFeedback({
        side: decision.delta < 0 ? "left" : "right",
        total: decision.total,
        key: Date.now(),
      })
      clearTimeout(feedbackTimer.current)
      feedbackTimer.current = setTimeout(
        () => setSeekFeedback(null),
        SEEK_FEEDBACK_MS,
      )
    }
  }

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    size.current = { width, height }
  }

  // A touch anywhere in the overlay, by its screen position.
  const pointOnPicture = (e: GestureResponderEvent): Point => {
    const { pageX, pageY } = e.nativeEvent
    return {
      x: pageX - origin.current.x,
      y: pageY - origin.current.y,
      pageX,
      pageY,
    }
  }

  return {
    boosted,
    seekFeedback,
    // Native: spread on the overlay's gesture layer, which claims every touch
    // that reaches it (the controls above it take their own touches first).
    responderProps: {
      onStartShouldSetResponder: () => true,
      onResponderGrant: beginOnPicture,
      onResponderMove: move,
      onResponderRelease: end,
      onResponderTerminate: cancel,
      onLayout,
    },
    // Native: spread on the overlay's root, which holds the controls. Once a
    // double tap has seeked, every further quick tap on that side is the
    // seek's even when it lands on a control (a button in that spot would
    // otherwise swallow it). The second tap of a double tap is not claimed:
    // a near miss next to «Кадр назад» followed by the button stays a press.
    captureProps: {
      onStartShouldSetResponderCapture: (e: GestureResponderEvent) =>
        !!latest.current.onSeekBy &&
        e.nativeEvent.touches.length <= 1 &&
        continuesSeekRun(
          tapState.current,
          tapZone(pointOnPicture(e).x, size.current.width),
          Date.now(),
        ),
      onResponderGrant: (e: GestureResponderEvent) => begin(e, pointOnPicture(e)),
      onResponderMove: move,
      onResponderRelease: end,
      onResponderTerminate: cancel,
    },
    // Web: spread on the View wrapping Plyr. Raw touch props observe touches
    // without becoming the responder, so Plyr still gets every tap.
    passiveProps: {
      onTouchStart: (e: GestureResponderEvent) => {
        if (!onPlyrControls(e)) beginOnPicture(e)
      },
      onTouchMove: move,
      onTouchEnd: end,
      onTouchCancel: cancel,
      onLayout,
    },
  }
}
