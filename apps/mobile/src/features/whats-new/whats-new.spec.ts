import { vocabularyForWorkspaceType } from "@clubspace/ui-kit/brand"

import { RELEASES } from "./releases"
import { formatReleaseDate, releaseItemText, shouldShowWhatsNew } from "./whats-new"

describe("shouldShowWhatsNew", () => {
  it("shows the newest release when nothing was seen on this device", () => {
    expect(shouldShowWhatsNew(null, "2026-12-04")).toBe(true)
  })

  it("shows the newest release once an update brings a newer one", () => {
    expect(shouldShowWhatsNew("2026-12-03", "2026-12-04")).toBe(true)
    expect(shouldShowWhatsNew("2026-11-22", "2026-12-04")).toBe(true)
    expect(shouldShowWhatsNew("2026-12-04", "2026-12-04b")).toBe(true)
  })

  it("stays hidden once the newest release was seen", () => {
    expect(shouldShowWhatsNew("2026-12-04", "2026-12-04")).toBe(false)
    // A rolled-back update: never re-show an older release.
    expect(shouldShowWhatsNew("2026-12-05", "2026-12-04")).toBe(false)
  })
})

describe("formatReleaseDate", () => {
  it("reads as a calendar day with its year", () => {
    expect(formatReleaseDate({ date: "2026-12-04" })).toBe("4 декабря 2026")
    expect(formatReleaseDate({ date: "2027-01-15" })).toBe("15 января 2027")
  })
})

describe("RELEASES", () => {
  it("lists releases newest first under unique ids that start with their date", () => {
    const ids = RELEASES.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect([...ids].sort().reverse()).toEqual(ids)
    for (const release of RELEASES) {
      expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(release.id.startsWith(release.date)).toBe(true)
      expect(release.items.length).toBeGreaterThan(0)
    }
  })

  it("speaks a dance studio's words, not the academy's", () => {
    const dance = vocabularyForWorkspaceType("DANCE")
    const texts = RELEASES.flatMap((r) => r.items.map((item) => releaseItemText(item, dance)))
    expect(texts.filter((text) => /тренир|тренер/i.test(text))).toEqual([])
  })
})
