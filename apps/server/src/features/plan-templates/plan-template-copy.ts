import { randomUUID } from 'crypto'

import type { PrismaTransactionClientType } from '../../infrastructure/prisma'
import { NotFoundError } from '../../shared/errors/shared.errors'
import { practiceKey } from './plan-templates-utils'

type TemplateForCopy = {
    id: string
    title: string
    description: string | null
    counterTemplateId: string | null
    items: Array<{
        id: string
        videoId: string
        startSec: number
        endSec: number | null
        title: string
        note: string | null
        branch: string | null
        nextTemplateId: string | null
        comboItemId: string | null
        comboReaction: string | null
    }>
}

export type MemberCopy = { templateId: string; planId: string; created: boolean }

/**
 * The club's templates by id, with their items in play order, in the order
 * asked. A missing one (or another club's) refuses the whole request.
 */
async function loadTemplatesForCopy(
    prisma: Pick<PrismaTransactionClientType, 'studyPlanTemplate'>,
    workspaceId: string,
    templateIds: readonly string[],
): Promise<TemplateForCopy[]> {
    const ids = [...new Set(templateIds)]
    const rows = await prisma.studyPlanTemplate.findMany({
        where: { id: { in: ids }, workspaceId },
        select: {
            id: true,
            title: true,
            description: true,
            counterTemplateId: true,
            items: {
                orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                select: {
                    id: true,
                    videoId: true,
                    startSec: true,
                    endSec: true,
                    title: true,
                    note: true,
                    branch: true,
                    nextTemplateId: true,
                    comboItemId: true,
                    comboReaction: true,
                },
            },
        },
    })
    if (rows.length !== ids.length) {
        throw new NotFoundError({ message: 'Шаблон не найден' })
    }
    const byId = new Map(rows.map((r) => [r.id, r]))
    return ids.map((id) => byId.get(id)!)
}

/**
 * Gives one member their own copies of the club's templates `templateIds`
 * (one transaction).
 *
 * - A template the member already has a copy of updates that copy in place:
 *   title, description and items are replaced; an item keeps its
 *   «получилось» mark when the new one is the same moment (video + start).
 * - Links («Дальше → …», «Если это делают со мной») point to the member's
 *   copies of the linked templates — made now or earlier; a template they
 *   have no copy of leaves the link empty.
 * - Copies made earlier whose template links to one copied now for the first
 *   time get that link filled in (only where it is still empty), on exactly
 *   the copied moment (`templateItemId`), never on a look-alike.
 */
export async function copyTemplatesToMember(
    tx: PrismaTransactionClientType,
    p: { workspaceId: string; userId: string; templateIds: readonly string[] },
): Promise<MemberCopy[]> {
    const { workspaceId, userId } = p
    // Shared with other hand-outs, exclusive against a template being
    // deleted, published or created: the templates read below stay until
    // this commits. Then one member's copies are written one request at a
    // time, so two hand-outs at once never make two copies of one template.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${`plan-templates:${workspaceId}`}))`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-templates:${workspaceId}:${userId}`}))`
    const templates = await loadTemplatesForCopy(tx, workspaceId, p.templateIds)

    const existing = await tx.studyPlan.findMany({
        where: { userId, workspaceId, templateId: { not: null } },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: { id: true, templateId: true },
    })
    const planOf = new Map<string, string>()
    for (const plan of existing) {
        // Newest copy wins when older duplicates exist.
        if (plan.templateId && !planOf.has(plan.templateId)) {
            planOf.set(plan.templateId, plan.id)
        }
    }

    const copies: MemberCopy[] = []
    for (const t of templates) {
        const planId = planOf.get(t.id)
        if (planId) {
            copies.push({ templateId: t.id, planId, created: false })
            continue
        }
        const plan = await tx.studyPlan.create({
            data: {
                userId,
                workspaceId,
                templateId: t.id,
                title: t.title,
                description: t.description,
            },
            select: { id: true },
        })
        planOf.set(t.id, plan.id)
        copies.push({ templateId: t.id, planId: plan.id, created: true })
    }

    const linkOf = (templateId: string | null) =>
        templateId ? (planOf.get(templateId) ?? null) : null

    for (const t of templates) {
        const planId = planOf.get(t.id)!
        const old = await tx.studyPlanItem.findMany({
            where: { planId, practicedAt: { not: null } },
            select: { videoId: true, startSec: true, practicedAt: true },
        })
        const practiced = new Map(old.map((i) => [practiceKey(i), i.practicedAt]))
        await tx.studyPlanItem.deleteMany({ where: { planId } })
        await tx.studyPlan.update({
            where: { id: planId },
            data: {
                title: t.title,
                description: t.description,
                counterPlanId: linkOf(t.counterTemplateId),
            },
        })
        if (t.items.length > 0) {
            // Ids made here, so a «Связка» points to its step in the same insert.
            const idOf = new Map(t.items.map((item) => [item.id, randomUUID()]))
            await tx.studyPlanItem.createMany({
                data: t.items.map((item, position) => ({
                    id: idOf.get(item.id),
                    planId,
                    position,
                    videoId: item.videoId,
                    startSec: item.startSec,
                    endSec: item.endSec,
                    title: item.title,
                    note: item.note,
                    branch: item.branch,
                    nextPlanId: linkOf(item.nextTemplateId),
                    comboItemId: item.comboItemId ? (idOf.get(item.comboItemId) ?? null) : null,
                    comboReaction: item.comboReaction,
                    practicedAt: practiced.get(practiceKey(item)) ?? null,
                    templateItemId: item.id,
                })),
            })
        }
    }

    // Earlier copies leading to a template copied now for the first time.
    const fresh = copies.filter((c) => c.created).map((c) => c.templateId)
    const copiedNow = new Set(templates.map((t) => t.id))
    const earlier = [...planOf.keys()].filter((id) => !copiedNow.has(id))
    if (fresh.length > 0 && earlier.length > 0) {
        const [links, counters] = await Promise.all([
            tx.studyPlanTemplateItem.findMany({
                where: { templateId: { in: earlier }, nextTemplateId: { in: fresh } },
                select: { id: true, templateId: true, nextTemplateId: true },
            }),
            tx.studyPlanTemplate.findMany({
                where: { id: { in: earlier }, counterTemplateId: { in: fresh } },
                select: { id: true, counterTemplateId: true },
            }),
        ])
        for (const link of links) {
            await tx.studyPlanItem.updateMany({
                where: {
                    planId: planOf.get(link.templateId)!,
                    templateItemId: link.id,
                    nextPlanId: null,
                },
                data: { nextPlanId: linkOf(link.nextTemplateId) },
            })
        }
        for (const counter of counters) {
            await tx.studyPlan.updateMany({
                where: { id: planOf.get(counter.id)!, counterPlanId: null },
                data: { counterPlanId: linkOf(counter.counterTemplateId) },
            })
        }
    }
    return copies
}
