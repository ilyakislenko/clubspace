// A plan as a tree of situations: items grouped by the situation they answer
// (`branch`), and the few to work on in today's training.

type TreeItem = {
  branch: string | null
  practicedAt: string | null
  accessible: boolean
}

export type PlanGroup<T> = {
  // null = items with no situation.
  branch: string | null
  // Each item with its index in play order.
  items: { item: T; index: number }[]
}

/**
 * Items grouped by situation, groups in the order they first appear, items in
 * play order. null when no item has a situation — the plan stays a plain list.
 */
export const groupPlanItems = <T extends TreeItem>(items: readonly T[]): PlanGroup<T>[] | null => {
  if (!items.some((i) => i.branch)) return null
  const groups = new Map<string | null, PlanGroup<T>>()
  items.forEach((item, index) => {
    const branch = item.branch || null
    const group = groups.get(branch) ?? { branch, items: [] }
    group.items.push({ item, index })
    groups.set(branch, group)
  })
  return [...groups.values()]
}

export const TODAY_COUNT = 3

/**
 * Today's training: the first watchable items not yet marked «получилось», in
 * play order; when fewer are left, the ones marked longest ago. Indexes into
 * `items`.
 */
export const todayItems = (items: readonly TreeItem[], count = TODAY_COUNT): number[] => {
  const watchable = items.flatMap((item, index) => (item.accessible ? [{ item, index }] : []))
  const fresh = watchable.filter(({ item }) => !item.practicedAt).map(({ index }) => index)
  if (fresh.length >= count) return fresh.slice(0, count)
  const oldest = watchable
    .flatMap(({ item, index }) => (item.practicedAt ? [{ at: item.practicedAt, index }] : []))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ index }) => index)
  return [...fresh, ...oldest].slice(0, count)
}
