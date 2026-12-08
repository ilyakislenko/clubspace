// «Позиция» for a journal note: the member's plans whose title or situations
// share words with the note, best first. Pure and deterministic: lower case,
// ё = е, a word matches a word with the same start (Russian endings), and a
// small table of position names treats spellings and synonyms as one word.

export type SuggestablePlan = {
  id: string
  title: string
  // The situations its items answer.
  branches: readonly string[]
}

// One position, several ways to write it. A word belongs to a group when it
// starts with one of its stems.
const SYNONYMS: readonly (readonly string[])[] = [
  ["rdlr", "рдлр", "реверс"],
  ["4/11", "4-11", "411", "санкаку"],
  ["маунт", "сайд", "сверху"],
  ["аши", "ашигарами", "ног"],
  ["халф", "полугард"],
  ["закрыт"],
  ["баттерфля", "бабочк"],
  ["беримбол"],
]

// Too common to say anything about the position.
const STOP_WORDS: Record<string, true> = {
  что: true,
  как: true,
  это: true,
  для: true,
  при: true,
  без: true,
  все: true,
  так: true,
  уже: true,
  еще: true,
  или: true,
  его: true,
  она: true,
  они: true,
  мне: true,
  меня: true,
  был: true,
  была: true,
  было: true,
  раз: true,
  надо: true,
  очень: true,
  когда: true,
  потом: true,
  после: true,
}

// Words of fewer letters are skipped. A plain word is compared without its
// last two letters (at least 4 kept, at most STEM), so «свип» meets «свипы»
// and «треугольник» meets «треугольником».
const MIN_WORD = 3
const STEM = 6
const stem = (word: string): string =>
  word.slice(0, Math.min(STEM, Math.max(4, word.length - 2)))
// A position name counts more than a shared ordinary word.
const SYNONYM_WEIGHT = 2

const normalize = (text: string): string => text.toLowerCase().replace(/ё/g, "е")

// Words: letters and digits, keeping «4/11» and «4-11» whole.
const words = (text: string): string[] =>
  normalize(text).match(/[\p{L}\p{N}]+(?:[/-][\p{L}\p{N}]+)*/gu) ?? []

/** The keys of a text: «s:<group>» for a position name, «w:<stem>» otherwise. */
const keys = (text: string): Set<string> => {
  const out = new Set<string>()
  for (const word of words(text)) {
    const group = SYNONYMS.findIndex((stems) => stems.some((s) => word.startsWith(s)))
    if (group !== -1) {
      out.add(`s:${group}`)
      continue
    }
    // «4-11» written another way still reaches the table above; other
    // hyphenated words are compared as their parts.
    for (const part of word.split(/[/-]/)) {
      if (part.length >= MIN_WORD && STOP_WORDS[part] !== true) out.add(`w:${stem(part)}`)
    }
  }
  return out
}

/**
 * The plans that match the note, best first (ties keep the given order);
 * plans with nothing in common are left out.
 */
export const suggestPlans = <T extends SuggestablePlan>(
  text: string,
  plans: readonly T[],
): T[] => {
  const note = keys(text)
  if (note.size === 0) return []
  return plans
    .map((plan, index) => {
      const own = keys([plan.title, ...plan.branches].join(" "))
      let score = 0
      for (const key of note) {
        if (own.has(key)) score += key.startsWith("s:") ? SYNONYM_WEIGHT : 1
      }
      return { plan, index, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((s) => s.plan)
}
