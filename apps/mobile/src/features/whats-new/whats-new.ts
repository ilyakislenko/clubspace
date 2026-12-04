import type { ClubVocabulary } from "@clubspace/ui-kit/brand"

import { formatRuDay } from "../../shared/format-ru"
import type { Release, ReleaseItem } from "./releases"

/** kv key of the newest release this device has already shown or skipped. */
export const WHATS_NEW_SEEN_KEY = "whatsNewSeenRelease"

/**
 * Whether to show the newest release at launch: yes unless this device has
 * already seen it. Nothing stored (a fresh install, or a device that had the
 * app before «Что нового» existed) shows it too — existing members must see
 * the release that introduces it. Ids are `YYYY-MM-DD[suffix]`, so string
 * order is release order.
 */
export const shouldShowWhatsNew = (
  lastSeenId: string | null,
  newestId: string,
): boolean => lastSeenId === null || lastSeenId < newestId

/** «4 декабря 2026». */
export const formatReleaseDate = (release: Pick<Release, "date">): string =>
  `${formatRuDay(release.date)} ${release.date.slice(0, 4)}`

export const releaseItemText = (item: ReleaseItem, words: ClubVocabulary): string =>
  typeof item === "string" ? item : item(words)
