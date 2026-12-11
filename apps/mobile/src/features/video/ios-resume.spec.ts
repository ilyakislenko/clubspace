import { installIosResumeCorrection } from "./ios-resume"

class FakeVideo extends EventTarget {
  paused = true
  ended = false
  seeking = false
  trace: string[] = []
  jumpOnNextPlay = false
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
    if (this.jumpOnNextPlay) {
      this.time += 0.5
      this.jumpOnNextPlay = false
    }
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
  it("pauses before correcting Safari's forward jump, then resumes at the pause point", () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.jumpOnNextPlay = true

    void video.play()

    expect(video.trace.slice(-4)).toEqual([
      "play:12.5",
      "pause",
      "seek:12",
      "play:12",
    ])
    expect(video.currentTime).toBe(12)
    expect(video.paused).toBe(false)
    cleanup()
  })

  it("uses the position of a seek made while paused", () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.currentTime = 20
    video.jumpOnNextPlay = true

    void video.play()

    expect(video.currentTime).toBe(20)
    expect(video.paused).toBe(false)
    cleanup()
  })

  it("does not undo a seek that is still in progress when play starts", () => {
    const video = new FakeVideo()
    video.currentTime = 12
    const cleanup = install(video)
    video.dispatchEvent(new Event("pause"))
    video.seeking = true
    video.time = 12.5

    void video.play()

    expect(video.currentTime).toBe(12.5)
    expect(video.trace).not.toContain("pause")
    cleanup()
  })
})
