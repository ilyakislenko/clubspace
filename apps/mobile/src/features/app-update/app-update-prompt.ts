/** kv key: when (ms since epoch) the member last tapped «Позже». */
export const APP_UPDATE_SNOOZE_KEY = "appUpdateSnoozedAt"

/** «Позже» hides the prompt for this long. */
export const APP_UPDATE_SNOOZE_MS = 24 * 60 * 60 * 1000

/** What the «Доступна новая версия» sheet shows. */
export type AppUpdatePrompt = { url: string; title: string; notes: string[] }

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")

/**
 * The `android` entry of the public app-update JSON (`EXPO_PUBLIC_APP_UPDATE_URL`),
 * or null when the body is not that shape:
 * `{ "android": { "outdatedRuntimes": [..], "url": "https://…apk", "title": "…", "notes": [..] } }`.
 */
const parseAndroidEntry = (
  body: string,
): (AppUpdatePrompt & { outdatedRuntimes: string[] }) | null => {
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof json !== "object" || json === null || !("android" in json)) {
    return null
  }
  const android = json.android
  if (
    typeof android !== "object" ||
    android === null ||
    !("outdatedRuntimes" in android) ||
    !("url" in android) ||
    !("title" in android) ||
    !("notes" in android)
  ) {
    return null
  }
  const { outdatedRuntimes, url, title, notes } = android
  if (
    !isStringArray(outdatedRuntimes) ||
    typeof url !== "string" ||
    !url.startsWith("https://") ||
    typeof title !== "string" ||
    title.length === 0 ||
    !isStringArray(notes)
  ) {
    return null
  }
  return { outdatedRuntimes, url, title, notes }
}

/**
 * Whether to offer a newer APK: only on Android, when the running native
 * runtime is listed as outdated, the JSON is well-formed, and the member has
 * not tapped «Позже» in the last 24 h. Anything unknown → null (no prompt).
 */
export const appUpdatePrompt = ({
  body,
  platform,
  runtimeVersion,
  snoozedAt,
  now,
}: {
  body: string
  platform: string
  runtimeVersion: string | null
  snoozedAt: string | null
  now: number
}): AppUpdatePrompt | null => {
  if (platform !== "android" || !runtimeVersion) return null
  if (snoozedAt !== null) {
    const elapsed = now - Number(snoozedAt)
    if (elapsed >= 0 && elapsed < APP_UPDATE_SNOOZE_MS) return null
  }
  const entry = parseAndroidEntry(body)
  if (!entry || !entry.outdatedRuntimes.includes(runtimeVersion)) return null
  return { url: entry.url, title: entry.title, notes: entry.notes }
}
