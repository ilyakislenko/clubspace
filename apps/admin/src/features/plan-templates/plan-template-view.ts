import { pluralRu } from "../../shared/lib/plural-ru"

export const NO_CATEGORY_LABEL = "Без категории"

type Sortable = { id: string; category: string | null; position: number }

export type CategoryGroup<T> = { category: string | null; label: string; items: T[] }

// The list as the club ordered it, cut into categories: a category where its
// first template stands, «Без категории» last.
export const groupByCategory = <T extends Sortable>(items: readonly T[]): CategoryGroup<T>[] => {
  const groups = new Map<string | null, T[]>()
  for (const item of [...items].sort((a, b) => a.position - b.position)) {
    const list = groups.get(item.category)
    if (list) list.push(item)
    else groups.set(item.category, [item])
  }
  const named = [...groups.entries()].filter(([category]) => category !== null)
  const uncategorized = groups.get(null)
  return [
    ...named.map(([category, list]) => ({ category, label: category ?? "", items: list })),
    ...(uncategorized ? [{ category: null, label: NO_CATEGORY_LABEL, items: uncategorized }] : []),
  ]
}

// «Выше» / «Ниже»: swaps the template with its neighbour of the same category
// and answers the order of every template (what PUT /order takes); null at
// the edge of its category.
export const moveWithinCategory = <T extends Sortable>(
  items: readonly T[],
  id: string,
  step: -1 | 1,
): string[] | null => {
  const ordered = [...items].sort((a, b) => a.position - b.position)
  const from = ordered.findIndex((t) => t.id === id)
  if (from < 0) return null
  let to = from + step
  while (to >= 0 && to < ordered.length && ordered[to].category !== ordered[from].category) {
    to += step
  }
  if (to < 0 || to >= ordered.length) return null
  const ids = ordered.map((t) => t.id)
  ;[ids[from], ids[to]] = [ids[to], ids[from]]
  return ids
}

// The list with `ids` as the new order (positions renumbered).
export const applyOrder = <T extends Sortable>(items: readonly T[], ids: readonly string[]): T[] => {
  const position = new Map(ids.map((id, i) => [id, i]))
  return items.map((t) => ({ ...t, position: position.get(t.id) ?? t.position }))
}

// 75 → «1:15».
export const formatTimecode = (seconds: number): string => {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

// «0:30–1:15», or «с 0:30» when the piece runs to the end of the video.
export const formatTimeRange = (startSec: number, endSec: number | null): string =>
  endSec === null
    ? `с ${formatTimecode(startSec)}`
    : `${formatTimecode(startSec)}–${formatTimecode(endSec)}`

export const itemCountLabel = (n: number): string =>
  `${n} ${pluralRu(n, "пункт", "пункта", "пунктов")}`

// «Выдано 12 участникам: новых планов — 9, обновлено — 3».
export const assignResultText = (result: {
  members: number
  created: number
  updated: number
}): string => {
  const who = `${result.members} ${pluralRu(result.members, "участнику", "участникам", "участникам")}`
  if (result.members === 0) return "Никому не выдано: в выбранных группах нет участников"
  return `Выдано ${who}: новых планов — ${result.created}, обновлено — ${result.updated}`
}
