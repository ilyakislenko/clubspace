import { installIosResumeCorrection } from "./ios-resume"

class FakeVideo extends EventTarget {
  paused = true
  ended = false
  seeking = false
  trace: string[] = []
  rejectNextPlay = false
  private time = 0

  get currentTime() {
    return this.time
  }

  set currentTime(value: number) {
    this.time = value
    this.trace.push(`seek:${value}`)
    this.seeking = true
    this.dispatchEvent(new Event("seeking"))
    this.seeking = false
    this.dispatchEvent(new Event("seeked"))
  }

  play() {
    if (this.rejectNextPlay) {
      this.rejectNextPlay = false
      return Promise.reject(new Error("play blocked"))
    }
    this.paused = false
    this.trace.push(`play:${this.time}`)
    this.dispatchEvent(new Event("play"))
    return Promise.resolve()
  }

  pause() {
    this.paused = true
    this.trace.push("pause")
    this.dispatchEvent(new Event("pause"))
  }
}

const install = (video: FakeVideo) =>
  installIosResumeCorrection(video as unknown as HTMLVideoElement)

describe("installIosResumeCorrection", () => {
  it("seeks before the original play call, without pausing or replaying", () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const nativePlay = video.play
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))

    void video.play()

    expect(video.trace.slice(-2)).toEqual(["seek:12", "play:12"])
    expect(video.paused).toBe(false)
    cleanup()
    expect(video.play).toBe(nativePlay)
  })

  it("seeks to a position changed while paused", () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.currentTime = 20

    void video.play()

    expect(video.trace.slice(-2)).toEqual(["seek:20", "play:20"])
    expect(video.paused).toBe(false)
    cleanup()
  })

  it("clears a stale target when play is rejected before a later native seek", async () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.rejectNextPlay = true

    await expect(video.play()).rejects.toThrow("play blocked")
    video.currentTime = 13
    void FakeVideo.prototype.play.call(video)

    expect(video.currentTime).toBe(13)
    expect(video.trace.at(-1)).toBe("play:13")
    cleanup()
  })

  it("clears stored positions when the source changes", async () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.rejectNextPlay = true
    await expect(video.play()).rejects.toThrow("play blocked")

    video.dispatchEvent(new Event("loadstart"))
    video.currentTime = 30
    void FakeVideo.prototype.play.call(video)

    expect(video.currentTime).toBe(30)
    expect(video.trace.at(-1)).toBe("play:30")
    cleanup()
  })

  it("does not replace a seek that is still in progress when play starts", () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.seeking = true
    video.time = 12.5

    void video.play()

    expect(video.trace.slice(1)).toEqual(["play:12.5"])
    expect(video.paused).toBe(false)
    cleanup()
  })

  it("ignores a rejected play from an old source after a later seek", async () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const firstPlay = Promise.withResolvers<void>()
    let calls = 0
    video.play = () => {
      calls += 1
      return calls === 1 ? firstPlay.promise : Promise.resolve()
    }
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    const first = video.play()

    video.dispatchEvent(new Event("loadstart"))
    video.currentTime = 12
    video.dispatchEvent(new Event("pause"))
    void video.play()
    video.currentTime = 12.4
    firstPlay.reject(new Error("old source blocked"))
    await expect(first).rejects.toThrow("old source blocked")

    video.paused = false
    video.time = 12.4
    video.dispatchEvent(new Event("play"))

    expect(video.currentTime).toBe(12.4)
    cleanup()
  })

  it("keeps a one-frame seek made while a play attempt is pending", async () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const delayedPlay = Promise.withResolvers<void>()
    let calls = 0
    video.play = () => {
      calls += 1
      return calls === 1 ? delayedPlay.promise : Promise.resolve()
    }
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    const first = video.play()

    video.currentTime = 12.02
    delayedPlay.reject(new Error("play blocked"))
    await expect(first).rejects.toThrow("play blocked")
    void video.play()

    expect(video.currentTime).toBe(12.02)
    cleanup()
  })
})
