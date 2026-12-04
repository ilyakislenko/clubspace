// A club holds at most this many templates; one assignment hands out at most
// MAX_ASSIGN_TEMPLATES of them to at most MAX_ASSIGN_MEMBERS people.
export const MAX_PLAN_TEMPLATES = 500
export const MAX_ASSIGN_TEMPLATES = 20
export const MAX_ASSIGN_MEMBERS = 500

// A member's notification: staff handed them plans (opens metadata.planId).
export const STUDY_PLAN_ASSIGNED_KIND = 'studyPlan.assigned'

// Ready categories offered next to the club's own, by the kind of club
// (Workspace.type): free text, so a club may name its own.
const SUGGESTED_CATEGORIES: Record<string, readonly string[]> = {
    GRAPPLING: ['Новичку', 'Гард', 'Проход', 'Стойка', 'Защита'],
    FITNESS: ['Новичку', 'Разминка', 'Сила', 'Выносливость', 'Растяжка'],
    YOGA: ['Новичку', 'Разминка', 'Асаны', 'Дыхание', 'Растяжка'],
    DANCE: ['Новичку', 'Разминка', 'Связки', 'Техника', 'Растяжка'],
}
const DEFAULT_CATEGORIES: readonly string[] = ['Новичку', 'Разминка', 'Техника']

/**
 * Categories to offer when naming one: those the club already uses (in list
 * order), then the ready ones for its kind not used yet. Compared without
 * case, so «гард» and «Гард» are one.
 */
export const categorySuggestions = (
    workspaceType: string | null | undefined,
    used: ReadonlyArray<string | null>,
): string[] => {
    const seen = new Set<string>()
    const out: string[] = []
    const ready = SUGGESTED_CATEGORIES[(workspaceType ?? '').toUpperCase()] ?? DEFAULT_CATEGORIES
    for (const c of [...used, ...ready]) {
        const key = c?.trim().toLowerCase()
        if (!c || !key || seen.has(key)) continue
        seen.add(key)
        out.push(c.trim())
    }
    return out
}

/** Key an item keeps its «получилось» mark by when its plan is handed out again. */
export const practiceKey = (item: { videoId: string; startSec: number }): string =>
    `${item.videoId}:${item.startSec}`

/**
 * The template a member's plan stands for when a plan is published: one
 * published from it, else the template it is a copy of.
 */
export const templateOfPlan = (plan: {
    publishedAs: { id: string } | null
    templateId: string | null
}): string | null => plan.publishedAs?.id ?? plan.templateId

/** «Тренер выдал план «Гард»» / «… выдал планы: «Гард», «Проход»». */
export const assignedTopic = (coachNom: string, titles: readonly string[]): string =>
    titles.length === 1
        ? `${coachNom} выдал план «${titles[0]}»`
        : `${coachNom} выдал планы: ${titles.map((t) => `«${t}»`).join(', ')}`
