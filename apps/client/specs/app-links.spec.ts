import {
  androidInstall,
  apiBaseUrl,
  appJoinUrl,
  appVideoUrl,
  buildAppleAppSiteAssociation,
  buildAssetLinks,
  iosInstall,
  parseSharedVideo,
  pwaJoinUrl,
  pwaVideoUrl,
  readStoreLinks,
} from "../src/shared/lib/app-links"

describe("shared video links", () => {
  const ID = "4f8a2c1e-0b7d-4e3a-9c55-1d2e3f4a5b6c"
  const links = readStoreLinks({ PWA_URL: "https://app.club.test/" })

  it("hands a moment on to the app and the web app unchanged", () => {
    const v = parseSharedVideo(ID, { startAt: "221", loopEndAt: "245" })!
    expect(appVideoUrl(v)).toBe(`clubspace://video/${ID}?startAt=221&loopEndAt=245`)
    expect(pwaVideoUrl(links, v)).toBe(`https://app.club.test/video/${ID}?startAt=221&loopEndAt=245`)
  })

  it("passes a plain lesson link without a moment", () => {
    const v = parseSharedVideo(ID, {})!
    expect(appVideoUrl(v)).toBe(`clubspace://video/${ID}`)
    expect(pwaVideoUrl(links, v)).toBe(`https://app.club.test/video/${ID}`)
  })

  it("drops a malformed moment and a loop end not after the start", () => {
    expect(parseSharedVideo(ID, { startAt: "1e3", loopEndAt: "50" })).toEqual({ id: ID, startAt: null, loopEndAt: null })
    expect(parseSharedVideo(ID, { startAt: "60", loopEndAt: "60" })).toEqual({ id: ID, startAt: 60, loopEndAt: null })
  })

  it("refuses an id that isn't one", () => {
    expect(parseSharedVideo("../admin", {})).toBeNull()
    expect(parseSharedVideo("a".repeat(65), {})).toBeNull()
  })

  it("has no web link without a PWA", () => {
    expect(pwaVideoUrl(readStoreLinks({}), parseSharedVideo(ID, {})!)).toBeNull()
  })
})

describe("readStoreLinks", () => {
  it("treats unset and blank values as not configured", () => {
    expect(readStoreLinks({ APP_STORE_URL: "  ", PLAY_STORE_URL: "" })).toEqual({
      appStore: null,
      googlePlay: null,
      ruStore: null,
      androidApk: null,
      pwa: null,
    })
  })

  it("passes configured links through and trims the PWA slash", () => {
    const links = readStoreLinks({
      APP_STORE_URL: "https://apps.apple.com/app/id1",
      RUSTORE_URL: "https://rustore.ru/x",
      PWA_URL: "https://pwa.club.example/",
    })
    expect(links.appStore).toBe("https://apps.apple.com/app/id1")
    expect(links.ruStore).toBe("https://rustore.ru/x")
    expect(pwaJoinUrl(links, "ABCD2345")).toBe(
      "https://pwa.club.example/join/ABCD2345",
    )
  })

  it("has no browser link without a PWA", () => {
    expect(pwaJoinUrl(readStoreLinks({}), "ABCD2345")).toBeNull()
  })
})

describe("androidInstall", () => {
  const apk = "https://media.club.example/clubspace/downloads/clubspace.apk"

  it("offers the stores the app is in, and not the APK beside them", () => {
    const links = readStoreLinks({
      PLAY_STORE_URL: "https://play.google.com/x",
      RUSTORE_URL: "https://rustore.ru/x",
      ANDROID_APK_URL: apk,
    })
    expect(androidInstall(links)).toEqual({
      kind: "stores",
      stores: [
        { href: "https://play.google.com/x", label: "Google Play" },
        { href: "https://rustore.ru/x", label: "RuStore" },
      ],
    })
  })

  it("offers a single store on its own", () => {
    const links = readStoreLinks({
      RUSTORE_URL: "https://rustore.ru/x",
      ANDROID_APK_URL: apk,
      PWA_URL: "https://pwa.club.example",
    })
    expect(androidInstall(links)).toEqual({
      kind: "stores",
      stores: [{ href: "https://rustore.ru/x", label: "RuStore" }],
    })
  })

  it("falls back to the APK without a store, before the web app", () => {
    const links = readStoreLinks({
      ANDROID_APK_URL: apk,
      PWA_URL: "https://pwa.club.example",
    })
    expect(androidInstall(links)).toEqual({ kind: "apk", href: apk })
  })

  it("falls back to the web app without a store or an APK", () => {
    expect(
      androidInstall(readStoreLinks({ PWA_URL: "https://pwa.club.example/" })),
    ).toEqual({ kind: "pwa", href: "https://pwa.club.example" })
  })

  it("is null with none of them", () => {
    expect(androidInstall(readStoreLinks({}))).toBeNull()
  })
})

describe("iosInstall", () => {
  it("prefers the App Store over the web app", () => {
    const links = readStoreLinks({
      APP_STORE_URL: "https://apps.apple.com/app/id1",
      PWA_URL: "https://pwa.club.example",
    })
    expect(iosInstall(links)).toEqual({
      kind: "store",
      href: "https://apps.apple.com/app/id1",
    })
  })

  it("falls back to the web app", () => {
    expect(
      iosInstall(readStoreLinks({ PWA_URL: "https://pwa.club.example/" })),
    ).toEqual({ kind: "pwa", href: "https://pwa.club.example" })
  })

  it("is null with neither", () => {
    expect(iosInstall(readStoreLinks({}))).toBeNull()
  })
})

describe("appJoinUrl", () => {
  it("uses the clubspace scheme", () => {
    expect(appJoinUrl("ABCD2345")).toBe("clubspace://join/ABCD2345")
  })
})

describe("apiBaseUrl", () => {
  it("prefers the internal address", () => {
    expect(
      apiBaseUrl({
        API_INTERNAL_URL: "http://server:3000/",
        NEXT_PUBLIC_API_URL: "https://api.x",
      }),
    ).toBe("http://server:3000")
  })

  it("falls back to the public address", () => {
    expect(apiBaseUrl({ NEXT_PUBLIC_API_URL: "https://api.x" })).toBe(
      "https://api.x",
    )
  })
})

describe("buildAppleAppSiteAssociation", () => {
  it("is null until the team and a bundle are set", () => {
    expect(buildAppleAppSiteAssociation({ APPLE_TEAM_ID: "TEAM" })).toBeNull()
    expect(
      buildAppleAppSiteAssociation({ IOS_BUNDLE_ID: "com.clubspace.app" }),
    ).toBeNull()
  })

  it("claims /join/* and /video/* for every bundle in both formats", () => {
    const aasa = buildAppleAppSiteAssociation({
      APPLE_TEAM_ID: "ABCDE12345",
      IOS_BUNDLE_ID: "com.clubspace.app, com.myclub.app",
    })
    expect(aasa).toEqual({
      applinks: {
        apps: [],
        details: [
          {
            appIDs: [
              "ABCDE12345.com.clubspace.app",
              "ABCDE12345.com.myclub.app",
            ],
            components: [{ "/": "/join/*" }, { "/": "/video/*" }],
          },
          { appID: "ABCDE12345.com.clubspace.app", paths: ["/join/*", "/video/*"] },
          { appID: "ABCDE12345.com.myclub.app", paths: ["/join/*", "/video/*"] },
        ],
      },
    })
  })
})

describe("buildAssetLinks", () => {
  it("is null until a package and a fingerprint are set", () => {
    expect(buildAssetLinks({ ANDROID_PACKAGE: "com.clubspace.app" })).toBeNull()
  })

  it("declares every fingerprint for every package", () => {
    expect(
      buildAssetLinks({
        ANDROID_PACKAGE: "com.clubspace.app,com.myclub.app",
        ANDROID_CERT_SHA256: "aa:bb,CC:DD",
      }),
    ).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.clubspace.app",
          sha256_cert_fingerprints: ["AA:BB", "CC:DD"],
        },
      },
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.myclub.app",
          sha256_cert_fingerprints: ["AA:BB", "CC:DD"],
        },
      },
    ])
  })
})
