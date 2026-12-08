// «Связка»: a step of a plan with a follow-up step of the same plan — when the
// partner answers this one (`comboReaction`), go to that one.

import { techniqueLabel } from "./plan-tree-label"

type ComboStep = {
  id: string
  title: string
  // Missing in a plan cached before «Связка» existed.
  comboItemId?: string | null
  comboReaction?: string | null
  video?: { title: string } | null
}

export type Combo = {
  // The follow-up's index in the plan.
  index: number
  // Its short label (techniqueLabel).
  label: string
  // How the partner answers; null = not said.
  reaction: string | null
}

/**
 * The «Связка» of `items[index]`: its follow-up step and the partner's answer;
 * null when it has none or the step is no longer in the plan.
 */
export const comboOf = (
  items: readonly ComboStep[],
  index: number,
  categories: ReadonlySet<string>,
): Combo | null => {
  const step = items[index]
  if (!step?.comboItemId) return null
  const target = items.findIndex((i) => i.id === step.comboItemId)
  if (target === -1 || target === index) return null
  const next = items[target]
  return {
    index: target,
    label: techniqueLabel(next.title || next.video?.title || "Без названия", categories),
    reaction: step.comboReaction?.trim() || null,
  }
}

/** «если встаёт → Подсечка»; «связка → Подсечка» when the answer isn't said. */
export const comboLine = ({ label, reaction }: Combo): string => {
  if (!reaction) return `связка → ${label}`
  // «Встаёт» reads «если встаёт»; «SLX» stays.
  const keep = reaction.length > 1 && reaction[1] !== reaction[1].toLocaleLowerCase("ru")
  const said = keep ? reaction : reaction.charAt(0).toLocaleLowerCase("ru") + reaction.slice(1)
  return `если ${said} → ${label}`
}
