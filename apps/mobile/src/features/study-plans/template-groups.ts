export const NO_CATEGORY = "Без категории"

/**
 * «Планы клуба» grouped by category, groups in the order their first template
 * comes in the club's list; the uncategorised ones last as «Без категории».
 */
export const groupTemplatesByCategory = <T extends { category: string | null }>(
  items: readonly T[],
): { category: string; items: T[] }[] => {
  const named = new Map<string, T[]>()
  const none: T[] = []
  for (const item of items) {
    const key = item.category?.trim()
    if (!key) {
      none.push(item)
      continue
    }
    const list = named.get(key)
    if (list) list.push(item)
    else named.set(key, [item])
  }
  return [
    ...[...named].map(([category, list]) => ({ category, items: list })),
    ...(none.length > 0 ? [{ category: NO_CATEGORY, items: none }] : []),
  ]
}
