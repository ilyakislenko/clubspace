import { sharedTitlePrefix } from "../study-plans/plan-map-layout"

type GroupableFocus = {
  planId: string | null
  planTitle: string | null
  focusedAt: string | null
}

export type FocusGroup<T> = {
  // The plan; null = notes with no «Позиция».
  planId: string | null
  // The plan's title without the prefix every group's title shares
  // («Система · »); «Без позиции» for the plan-less ones.
  title: string
  // Newest focus first.
  items: T[]
}

export const NO_POSITION = "Без позиции"

const newestFirst = (a: GroupableFocus, b: GroupableFocus) =>
  (b.focusedAt ?? "").localeCompare(a.focusedAt ?? "")

/**
 * Focuses grouped by plan: groups in the order of their newest focus, the
 * notes with no plan last; inside a group newest first. Pure; ties keep the
 * given order.
 */
export const groupFocuses = <T extends GroupableFocus>(focuses: readonly T[]): FocusGroup<T>[] => {
  const groups = new Map<string, { planId: string | null; title: string; items: T[] }>()
  for (const focus of [...focuses].sort(newestFirst)) {
    const key = focus.planId ?? ""
    const group = groups.get(key) ?? {
      planId: focus.planId,
      title: focus.planId ? (focus.planTitle ?? "") : NO_POSITION,
      items: [],
    }
    group.items.push(focus)
    groups.set(key, group)
  }
  const all = [...groups.values()]
  const planned = all.filter((g) => g.planId !== null)
  const prefix = sharedTitlePrefix(planned.map((g) => g.title))
  return [
    ...planned.map((g) => ({ ...g, title: g.title.slice(prefix.length) })),
    ...all.filter((g) => g.planId === null),
  ]
}
