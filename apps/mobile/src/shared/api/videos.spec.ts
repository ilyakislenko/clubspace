import { Platform } from "react-native"
import { getStreamingUri } from "./videos"

const mockRequest = jest.fn()

jest.mock("./client", () => ({
  getApiClient: () => ({ request: mockRequest }),
}))
jest.mock("react-native", () => ({ Platform: { OS: "web" } }))


const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document")
const exposeNativeHls = (supported: string) => {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      createElement: () => ({ canPlayType: () => supported }),
    },
  })
}

afterEach(() => {
  mockRequest.mockReset()
  Platform.OS = "web"
  if (originalDocument) {
    Object.defineProperty(globalThis, "document", originalDocument)
  } else {
    Reflect.deleteProperty(globalThis, "document")
  }
})

describe("getStreamingUri", () => {
  it("uses native HLS on Safari-like web browsers", async () => {
    exposeNativeHls("maybe")
    mockRequest.mockResolvedValue({ hlsUrl: "https://api.example/manifest.m3u8" })

    await expect(getStreamingUri({ videoId: "v1" })).resolves.toBe(
      "https://api.example/manifest.m3u8",
    )
    expect(mockRequest).toHaveBeenCalledWith({
      method: "get",
      url: "/videos/v1/playback",
    })
  })

  it("keeps progressive MP4 on web browsers without native HLS", async () => {
    exposeNativeHls("")
    mockRequest.mockResolvedValue({ url: "https://media.example/source.mp4" })

    await expect(getStreamingUri({ videoId: "v1" })).resolves.toBe(
      "https://media.example/source.mp4",
    )
    expect(mockRequest).toHaveBeenCalledWith({
      method: "get",
      url: "/videos/v1/web-playback",
    })
  })

  it("keeps HLS for native apps without checking browser capabilities", async () => {
    Platform.OS = "ios"
    mockRequest.mockResolvedValue({ hlsUrl: "https://api.example/manifest.m3u8" })

    await expect(getStreamingUri({ videoId: "v1" })).resolves.toBe(
      "https://api.example/manifest.m3u8",
    )
    expect(mockRequest).toHaveBeenCalledWith({
      method: "get",
      url: "/videos/v1/playback",
    })
  })
})
