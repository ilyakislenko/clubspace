import { installIosResumeCorrection } from "./ios-resume"

class FakeVideo extends EventTarget {
  paused = true
  ended = false
  seeking = false
  trace: string[] = []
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
})
