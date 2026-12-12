import {
  clampSeek,
  continuesSeekRun,
  continuesTapRun,
  DOUBLE_TAP_MS,
  frameStepTarget,
  INITIAL_TAP_STATE,
  positionOnTrack,
  registerTap,
  tapZone,
} from "./player-math"

describe("clampSeek", () => {
  it("never seeks before the start", () => {
    expect(clampSeek(-7)).toBe(0)
  })

  it("stops at the end when the duration is known", () => {
    expect(clampSeek(130, 120)).toBe(120)
  })

  it("leaves the target alone when the duration is unknown", () => {
    expect(clampSeek(130, undefined)).toBe(130)
    expect(clampSeek(130, 0)).toBe(130)
  })

  it("treats a non-finite target as the start", () => {
    expect(clampSeek(Number.NaN, 60)).toBe(0)
  })
})

describe("frameStepTarget", () => {
  it("lands mid-way into the next frame", () => {
    // 1.0 s at 25 fps is frame 25; the next is frame 26 → (26 + 0.5) / 25.
    expect(frameStepTarget(1, 1, 25)).toBeCloseTo(26.5 / 25, 9)
  })

  it("lands mid-way into the previous frame", () => {
    expect(frameStepTarget(1, -1, 25)).toBeCloseTo(24.5 / 25, 9)
  })

  it("moves exactly one frame per press when chained", () => {
    let t = 2
    for (let i = 0; i < 5; i++) t = frameStepTarget(t, 1, 30)
    expect(Math.floor(t * 30)).toBe(60 + 5)
    for (let i = 0; i < 3; i++) t = frameStepTarget(t, -1, 30)
    expect(Math.floor(t * 30)).toBe(60 + 2)
  })

  it("survives a currentTime read back with millisecond rounding", () => {
    const target = frameStepTarget(10, 1, 29.97)
    const readBack = Math.round(target * 1000) / 1000
    const frame = Math.floor(target * 29.97)
    expect(Math.floor(frameStepTarget(readBack, 1, 29.97) * 29.97)).toBe(
      frame + 1,
    )
  })

  it("falls back to 30 fps when the rate is unknown", () => {
    expect(frameStepTarget(1, 1, null)).toBeCloseTo(31.5 / 30, 9)
    expect(frameStepTarget(1, 1, 0)).toBeCloseTo(31.5 / 30, 9)
  })

  it("stays on the first frame when stepping back from the start", () => {
    expect(frameStepTarget(0, -1, 25)).toBeCloseTo(0.5 / 25, 9)
  })

  it("does not step past the end", () => {
    expect(frameStepTarget(9.99, 1, 25, 10)).toBe(10)
  })
})

describe("positionOnTrack", () => {
  it("maps the touch to the matching share of the duration", () => {
    expect(positionOnTrack(50, 200, 120)).toBe(30)
  })

  it("clamps touches dragged beyond either end of the track", () => {
    expect(positionOnTrack(-20, 200, 120)).toBe(0)
    expect(positionOnTrack(260, 200, 120)).toBe(120)
  })

  it("is 0 before the layout or the duration is known", () => {
    expect(positionOnTrack(50, 0, 120)).toBe(0)
    expect(positionOnTrack(50, 200, undefined)).toBe(0)
  })
})

describe("tapZone", () => {
  it("counts a tap just left or right of the centre as a side tap", () => {
    expect(tapZone(10, 300)).toBe("left")
    expect(tapZone(110, 300)).toBe("left")
    expect(tapZone(190, 300)).toBe("right")
    expect(tapZone(290, 300)).toBe("right")
  })

  it("keeps a narrow strip around the play button as the center", () => {
    expect(tapZone(150, 300)).toBe("center")
    expect(tapZone(125, 300)).toBe("center")
    expect(tapZone(175, 300)).toBe("center")
  })

  it("treats an unmeasured surface as the center", () => {
    expect(tapZone(10, 0)).toBe("center")
  })
})

describe("registerTap", () => {
  it("toggles controls immediately on a center tap", () => {
    expect(registerTap(INITIAL_TAP_STATE, "center", 0).decision).toEqual({
      kind: "single",
    })
  })

  it("holds a first side tap as pending", () => {
    expect(registerTap(INITIAL_TAP_STATE, "right", 0).decision).toEqual({
      kind: "pending",
    })
  })

  it("seeks forward on a quick double tap on the right", () => {
    const first = registerTap(INITIAL_TAP_STATE, "right", 1000)
    expect(registerTap(first.state, "right", 1000 + DOUBLE_TAP_MS).decision).toEqual({
      kind: "seek",
      delta: 10,
      total: 10,
    })
  })

  it("adds 10 s for every further quick tap on the same side", () => {
    let s = registerTap(INITIAL_TAP_STATE, "left", 0).state
    s = registerTap(s, "left", 200).state
    const third = registerTap(s, "left", 400)
    expect(third.decision).toEqual({ kind: "seek", delta: -10, total: -20 })
  })

  it("uses a configured 5-second seek interval", () => {
    const first = registerTap(INITIAL_TAP_STATE, "right", 0, 5)
    const second = registerTap(first.state, "right", 100, 5)
    expect(second.decision).toEqual({ kind: "seek", delta: 5, total: 5 })
    expect(registerTap(second.state, "right", 200, 5).decision).toEqual({
      kind: "seek",
      delta: 5,
      total: 10,
    })
    const left = registerTap(INITIAL_TAP_STATE, "left", 300, 5)
    expect(registerTap(left.state, "left", 400, 5).decision).toEqual({
      kind: "seek",
      delta: -5,
      total: -5,
    })
  })

  it("does not seek when the second tap is too slow", () => {
    const first = registerTap(INITIAL_TAP_STATE, "right", 0)
    expect(registerTap(first.state, "right", DOUBLE_TAP_MS + 1).decision).toEqual({
      kind: "pending",
    })
  })

  it("does not seek when the second tap is on the other side", () => {
    const first = registerTap(INITIAL_TAP_STATE, "left", 0)
    const second = registerTap(first.state, "right", 100)
    expect(second.decision).toEqual({ kind: "pending" })
    expect(second.state.streak).toBe(0)
  })

  it("ends a seek run on a center tap", () => {
    let s = registerTap(INITIAL_TAP_STATE, "right", 0).state
    s = registerTap(s, "right", 100).state
    const center = registerTap(s, "center", 200)
    expect(center.decision).toEqual({ kind: "single" })
    expect(registerTap(center.state, "right", 250).decision).toEqual({
      kind: "pending",
    })
  })
})

describe("continuesTapRun", () => {
  it("claims a quick second tap on the side of a pending tap", () => {
    const first = registerTap(INITIAL_TAP_STATE, "left", 1000)
    expect(continuesTapRun(first.state, "left", 1000 + DOUBLE_TAP_MS)).toBe(true)
  })

  it("keeps claiming taps while a seek run goes on", () => {
    let s = registerTap(INITIAL_TAP_STATE, "right", 0).state
    s = registerTap(s, "right", 200).state
    expect(continuesTapRun(s, "right", 450)).toBe(true)
  })

  it("leaves a slow tap to whatever is under the finger", () => {
    const first = registerTap(INITIAL_TAP_STATE, "left", 0)
    expect(continuesTapRun(first.state, "left", DOUBLE_TAP_MS + 1)).toBe(false)
  })

  it("leaves a tap on the other side or the center alone", () => {
    const first = registerTap(INITIAL_TAP_STATE, "left", 0)
    expect(continuesTapRun(first.state, "right", 100)).toBe(false)
    expect(continuesTapRun(first.state, "center", 100)).toBe(false)
  })

  it("claims nothing before the first tap", () => {
    expect(continuesTapRun(INITIAL_TAP_STATE, "left", 0)).toBe(false)
  })
})

describe("continuesSeekRun", () => {
  it("does not claim the second tap of a double tap", () => {
    const first = registerTap(INITIAL_TAP_STATE, "left", 0)
    expect(continuesSeekRun(first.state, "left", 100)).toBe(false)
  })

  it("claims further quick taps once a seek was made", () => {
    let s = registerTap(INITIAL_TAP_STATE, "left", 0).state
    s = registerTap(s, "left", 200).state
    expect(continuesSeekRun(s, "left", 450)).toBe(true)
  })

  it("lets go after a pause or on the other side", () => {
    let s = registerTap(INITIAL_TAP_STATE, "right", 0).state
    s = registerTap(s, "right", 200).state
    expect(continuesSeekRun(s, "right", 200 + DOUBLE_TAP_MS + 1)).toBe(false)
    expect(continuesSeekRun(s, "left", 300)).toBe(false)
  })
})
