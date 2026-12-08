// «Дерево плана» labels. A technique's title is often a whole sentence —
// «Если он давит в найшилд → под него в SLX», «Контроль: колено высоко…» —
// so the tree shows a short form and the full title is one tap away.

const ARROW = "→"
// A one-word head («Вход:», «Контроль:») used by at least this many titles of
// a plan is a category, not the technique's name.
const CATEGORY_MIN = 3
// A title that states the opponent's move before «→».
const CONDITION = /^(если|когда)\s/i

const headOf = (title: string): string | null => {
  const at = title.indexOf(":")
  if (at <= 0) return null
  const head = title.slice(0, at).trim()
  return head && !/\s/.test(head) && !head.includes(ARROW) ? head : null
}

/** The one-word title heads a plan uses as categories («Вход», «Контроль»). */
export const categoryHeads = (titles: readonly string[]): ReadonlySet<string> => {
  const counts = new Map<string, number>()
  for (const title of titles) {
    const head = headOf(title)
    if (head) counts.set(head, (counts.get(head) ?? 0) + 1)
  }
  return new Set([...counts].flatMap(([head, n]) => (n >= CATEGORY_MIN ? [head] : [])))
}

/**
 * A technique's short label: without its category head (`categories`), and
 * for «Если он … → ответ» just the answer — the situation above it already
 * says what he does. Anything else stays whole (the row clamps it).
 */
export const techniqueLabel = (title: string, categories: ReadonlySet<string>): string => {
  let text = title.trim()
  const head = headOf(text)
  if (head && categories.has(head)) {
    const rest = text.slice(text.indexOf(":") + 1).trim()
    if (rest) text = rest
  }
  const arrow = text.indexOf(ARROW)
  if (arrow > 0 && CONDITION.test(text)) {
    const answer = text.slice(arrow + ARROW.length).trim()
    if (answer) text = answer
  }
  return text.charAt(0).toLocaleUpperCase("ru") + text.slice(1)
}
