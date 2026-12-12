import type { GestureResponderEvent } from "react-native"
import type { PlayerHandle } from "./player-types"
import { usePlayerGestures } from "./use-player-gestures"

const mockStateUpdates: unknown[] = []
let mockCleanup: (() => void) | undefined
const mockUseRef = jest.fn((current: unknown) => ({ current }))
const mockUseState = jest.fn((initial: unknown) => [
  initial,
  (next: unknown) => mockStateUpdates.push(next),
])
const mockUseEffect = jest.fn((effect: () => void | (() => void)) => {
  const cleanup = effect()
  if (typeof cleanup === "function") mockCleanup = cleanup
})

jest.mock("react", () => ({
  useRef: (current: unknown) => mockUseRef(current),
  useState: (initial: unknown) => mockUseState(initial),
  useEffect: (effect: () => void | (() => void)) => mockUseEffect(effect),
}))
jest.mock("react-native", () => ({ Platform: { OS: "web" } }))
jest.mock("../../shared/haptics", () => ({ haptics: { light: jest.fn() } }))


describe("usePlayerGestures hold speed", () => {
  beforeEach(() => {
    jest.useFakeTimers()
    mockCleanup = undefined
    mockStateUpdates.length = 0
    mockUseRef.mockClear()
    mockUseState.mockClear()
    mockUseEffect.mockClear()
  })

  afterEach(() => {
    mockCleanup?.()
    jest.useRealTimers()
  })

  it("boosts a held video to 2x and restores its previous rate on release", () => {
    const player = {
      currentTime: 8,
      duration: 30,
      frameRate: 30,
      videoSize: { width: 640, height: 360 },
      playbackRate: 1.5,
      playing: true,
      muted: false,
      play: () => undefined,
      pause: () => undefined,
      addListener: () => ({ remove: () => undefined }),
    } as PlayerHandle
    const gestures = usePlayerGestures({ player })
    const event = {
      target: { closest: () => null },
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      nativeEvent: {
        touches: [{ clientX: 100, clientY: 50 }],
        changedTouches: [{ clientX: 100, clientY: 50 }],
      },
    } as unknown as GestureResponderEvent

    gestures.passiveProps.onTouchStart(event)
    jest.advanceTimersByTime(450)
    expect(player.playbackRate).toBe(2)
    expect(mockStateUpdates).toEqual([true])

    gestures.passiveProps.onTouchEnd()
    expect(player.playbackRate).toBe(1.5)
    expect(mockStateUpdates).toEqual([true, false])
  })
})
