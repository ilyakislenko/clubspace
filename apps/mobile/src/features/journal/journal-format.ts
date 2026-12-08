import type { JournalCheckResult, JournalEntry, JournalKind } from "../../shared/api/journal"

// An open journal reloads on invalidateResource(JOURNAL_RESOURCE, workspaceId)
// — e.g. after a clip note went to the journal from another screen.
export const JOURNAL_RESOURCE = "journal"

/** A training day (`yyyy-mm-dd`) as «20 июля 2026 г.». */
export const fmtJournalDate = (ymd: string): string =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })

export const KIND_LABEL: Record<JournalKind, string> = {
  worked: "Сработало",
  mistake: "Ошибка",
  try: "Попробовать",
  game: "Специфика",
}
// The order the composer and the filter offer them.
export const KINDS: readonly JournalKind[] = ["worked", "mistake", "try", "game"]
// The filter names a group of notes: «Специфики», the rest as in the composer.
export const KIND_FILTER_LABEL: Record<JournalKind, string> = { ...KIND_LABEL, game: "Специфики" }

export const CHECK_LABEL: Record<JournalCheckResult, string> = {
  yes: "Да",
  partly: "Частично",
  no: "Нет",
}
export const CHECK_RESULTS: readonly JournalCheckResult[] = ["yes", "partly", "no"]

// «Проверил?» shows this long after the focus was chosen — by then the
// training has usually happened.
export const CHECK_AFTER_MS = 2 * 60 * 60 * 1000

/** Whether the focus card asks «Проверил?» now. */
export const canCheckFocus = (focus: JournalEntry, now: number): boolean =>
  !focus.checkedAt &&
  focus.focusedAt !== null &&
  now - Date.parse(focus.focusedAt) >= CHECK_AFTER_MS

// The plan (and step) a note is attached to.
export type JournalPosition = {
  planId: string
  planTitle: string
  planItemId: string | null
  planItemTitle: string | null
}

export const positionOf = (entry: JournalEntry): JournalPosition | null =>
  entry.planId
    ? {
        planId: entry.planId,
        planTitle: entry.planTitle ?? "",
        planItemId: entry.planItemId,
        planItemTitle: entry.planItemTitle,
      }
    : null

export const positionLabel = (p: JournalPosition): string =>
  p.planItemTitle ? `${p.planTitle} · ${p.planItemTitle}` : p.planTitle

/** An entry card's one muted line: type, plan, step — whichever are set. */
export const entryMetaLine = (entry: JournalEntry): string | null => {
  const position = positionOf(entry)
  const parts = [
    entry.kind ? KIND_LABEL[entry.kind] : null,
    position ? positionLabel(position) : null,
  ].filter((p): p is string => !!p)
  return parts.length > 0 ? parts.join(" · ") : null
}
