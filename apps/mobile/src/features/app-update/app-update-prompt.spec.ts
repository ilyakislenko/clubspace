import { APP_UPDATE_SNOOZE_MS, appUpdatePrompt } from "./app-update-prompt"

const NOW = Date.UTC(2026, 11, 7, 12)

const entry = {
  outdatedRuntimes: ["old-runtime", "older-runtime"],
  url: "https://media.example/app.apk",
  title: "Доступна новая версия",
  notes: ["Карта планов", "Быстрее запуск"],
}

const decide = (overrides: Partial<Parameters<typeof appUpdatePrompt>[0]> = {}) =>
  appUpdatePrompt({
    body: JSON.stringify({ android: entry }),
    platform: "android",
    runtimeVersion: "old-runtime",
    snoozedAt: null,
    now: NOW,
    ...overrides,
  })

describe("appUpdatePrompt", () => {
  it("offers the APK when the running runtime is outdated", () => {
    expect(decide()).toEqual({
      url: entry.url,
      title: entry.title,
      notes: entry.notes,
    })
  })

  it("stays hidden on the current runtime or with no runtime", () => {
    expect(decide({ runtimeVersion: "current-runtime" })).toBeNull()
    expect(decide({ runtimeVersion: null })).toBeNull()
  })

  it("stays hidden off Android", () => {
    expect(decide({ platform: "ios" })).toBeNull()
    expect(decide({ platform: "web" })).toBeNull()
  })

  it("stays hidden on a body that is not JSON", () => {
    expect(decide({ body: "<html>502</html>" })).toBeNull()
    expect(decide({ body: "" })).toBeNull()
    expect(decide({ body: "null" })).toBeNull()
  })

  it.each([
    ["no android entry", {}],
    ["no url", { android: { ...entry, url: undefined } }],
    ["a non-https url", { android: { ...entry, url: "javascript:alert(1)" } }],
    ["no title", { android: { ...entry, title: undefined } }],
    ["an empty title", { android: { ...entry, title: "" } }],
    ["notes not a list of strings", { android: { ...entry, notes: "Карта" } }],
    ["runtimes not a list", { android: { ...entry, outdatedRuntimes: "old-runtime" } }],
  ])("stays hidden on JSON with %s", (_, json) => {
    expect(decide({ body: JSON.stringify(json) })).toBeNull()
  })

  it("stays hidden within 24 h of «Позже»", () => {
    expect(decide({ snoozedAt: String(NOW - 60_000) })).toBeNull()
    expect(decide({ snoozedAt: String(NOW - APP_UPDATE_SNOOZE_MS + 1) })).toBeNull()
  })

  it("comes back once the 24 h snooze has passed", () => {
    expect(decide({ snoozedAt: String(NOW - APP_UPDATE_SNOOZE_MS) })).not.toBeNull()
    // An unreadable stored value does not hide the prompt for good.
    expect(decide({ snoozedAt: "garbage" })).not.toBeNull()
  })
})
