// Runtime configuration of the public join/club pages and the app-link files.
// Read on the server at request time (these routes are dynamic), so a deploy
// changes them by recreating the container (`up -d client`; a plain restart
// keeps the old env) — no rebuild, unlike NEXT_PUBLIC_*.
// Unset or blank means "not configured": the matching button or file is left
// out rather than pointing somewhere wrong.

type Env = Record<string, string | undefined>

const value = (env: Env, name: string): string | null => {
  const v = env[name]?.trim()
  return v ? v : null
}

const list = (env: Env, name: string): string[] =>
  (env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

export type StoreLinks = {
  appStore: string | null
  googlePlay: string | null
  ruStore: string | null
  // A direct link to the Android .apk, for installs outside the stores.
  androidApk: string | null
  // The installable web app; the join link is opened there as /join/<code>.
  pwa: string | null
}

export const readStoreLinks = (env: Env = process.env): StoreLinks => ({
  appStore: value(env, "APP_STORE_URL"),
  googlePlay: value(env, "PLAY_STORE_URL"),
  ruStore: value(env, "RUSTORE_URL"),
  androidApk: value(env, "ANDROID_APK_URL"),
  pwa: value(env, "PWA_URL")?.replace(/\/+$/, "") ?? null,
})

export type StoreButton = { href: string; label: string }

// How to get the app on Android: the stores it is in; with none, the APK;
// with neither, the web app (it installs from the browser menu).
export type AndroidInstall =
  | { kind: "stores"; stores: StoreButton[] }
  | { kind: "apk"; href: string }
  | { kind: "pwa"; href: string }
  | null

export const androidInstall = (links: StoreLinks): AndroidInstall => {
  const stores = [
    { href: links.googlePlay, label: "Google Play" },
    { href: links.ruStore, label: "RuStore" },
  ].filter((s): s is StoreButton => !!s.href)
  if (stores.length > 0) return { kind: "stores", stores }
  if (links.androidApk) return { kind: "apk", href: links.androidApk }
  return links.pwa ? { kind: "pwa", href: links.pwa } : null
}

// How to get the app on iPhone: the App Store; without it, the web app added
// to the home screen.
export type IosInstall =
  | { kind: "store"; href: string }
  | { kind: "pwa"; href: string }
  | null

export const iosInstall = (links: StoreLinks): IosInstall => {
  if (links.appStore) return { kind: "store", href: links.appStore }
  return links.pwa ? { kind: "pwa", href: links.pwa } : null
}

// The custom scheme every ClubSpace build registers; the app holds the code
// until sign-in (apps/mobile/src/features/join/pending-join.ts).
export const appJoinUrl = (code: string) =>
  `clubspace://join/${encodeURIComponent(code)}`

export const pwaJoinUrl = (links: StoreLinks, code: string): string | null =>
  links.pwa ? `${links.pwa}/join/${encodeURIComponent(code)}` : null

// A lesson shared from the app («Поделиться», «Поделиться моментом»):
// `/video/<id>`, optionally `?startAt=<sec>&loopEndAt=<sec>`. Only the shapes
// the app builds survive; anything else is dropped rather than passed on.
export type SharedVideo = { id: string; startAt: number | null; loopEndAt: number | null }

const VIDEO_ID = /^[A-Za-z0-9-]{1,64}$/

const wholeSeconds = (raw: string | string[] | undefined): number | null => {
  const v = Array.isArray(raw) ? raw[0] : raw
  if (v == null || !/^\d{1,6}$/.test(v)) return null
  return Number(v)
}

export const parseSharedVideo = (
  id: string,
  query: Record<string, string | string[] | undefined>,
): SharedVideo | null => {
  if (!VIDEO_ID.test(id)) return null
  const startAt = wholeSeconds(query.startAt)
  const end = wholeSeconds(query.loopEndAt)
  return { id, startAt, loopEndAt: startAt != null && end != null && end > startAt ? end : null }
}

const videoPath = (v: SharedVideo) => {
  const query = v.startAt == null ? "" : `?startAt=${v.startAt}${v.loopEndAt == null ? "" : `&loopEndAt=${v.loopEndAt}`}`
  return `video/${encodeURIComponent(v.id)}${query}`
}

// The installed app reads it like a join link (pending-moment.ts).
export const appVideoUrl = (v: SharedVideo) => `clubspace://${videoPath(v)}`

export const pwaVideoUrl = (links: StoreLinks, v: SharedVideo): string | null =>
  links.pwa ? `${links.pwa}/${videoPath(v)}` : null

export type SiteLinks = {
  // This site's public address (canonical URLs, sitemap, Open Graph).
  site: string | null
  // The club admin, where «Попробовать» leads (<ADMIN_URL>/sign-up).
  admin: string | null
}

export const readSiteLinks = (env: Env = process.env): SiteLinks => ({
  site: value(env, "SITE_URL")?.replace(/\/+$/, "") ?? null,
  admin: value(env, "ADMIN_URL")?.replace(/\/+$/, "") ?? null,
})

// Where server-side rendering reaches the API: the compose-internal address
// when given (no trip through the public proxy), else the public one.
export const apiBaseUrl = (env: Env = process.env): string =>
  (
    value(env, "API_INTERNAL_URL") ??
    value(env, "NEXT_PUBLIC_API_URL") ??
    "http://localhost:3000"
  ).replace(/\/+$/, "")

// The paths the apps claim: join links and shared lessons open the app (a
// build without these claims gets the page's «Открыть в приложении» instead);
// everything else on this host (legal pages, club pages) stays in the browser.
export const APP_LINK_PATHS = ["/join/*", "/video/*"]

// apple-app-site-association: iOS Universal Links. APPLE_TEAM_ID plus one or
// more comma-separated IOS_BUNDLE_ID values (the canonical app and any
// branded build under the same team). Null when not configured.
export const buildAppleAppSiteAssociation = (env: Env = process.env) => {
  const team = value(env, "APPLE_TEAM_ID")
  const bundles = list(env, "IOS_BUNDLE_ID")
  if (!team || bundles.length === 0) return null
  const appIDs = bundles.map((b) => `${team}.${b}`)
  return {
    applinks: {
      // `details` with `components` is the iOS 13+ shape; `apps` + `paths`
      // keep older devices working.
      apps: [],
      details: [
        {
          appIDs,
          components: APP_LINK_PATHS.map((path) => ({ "/": path })),
        },
        ...appIDs.map((appID) => ({ appID, paths: APP_LINK_PATHS })),
      ],
    },
  }
}

// assetlinks.json: Android App Links. Comma-separated ANDROID_PACKAGE and
// ANDROID_CERT_SHA256 (e.g. the Play app-signing key and the upload key);
// every fingerprint is declared for every package. Null when not configured.
export const buildAssetLinks = (env: Env = process.env) => {
  const packages = list(env, "ANDROID_PACKAGE")
  const fingerprints = list(env, "ANDROID_CERT_SHA256").map((f) =>
    f.toUpperCase(),
  )
  if (packages.length === 0 || fingerprints.length === 0) return null
  return packages.map((pkg) => ({
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: pkg,
      sha256_cert_fingerprints: fingerprints,
    },
  }))
}
