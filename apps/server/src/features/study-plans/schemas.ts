import { z } from 'zod'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService } from '../../infrastructure/prisma'
import { assertActiveWorkspaceMembership } from '../../shared/access/assert-membership'
import { BadRequestError, NotFoundError } from '../../shared/errors/shared.errors'

export const StudyPlanTitleSchema = z.string().trim().min(1).max(120)
export const StudyPlanDescriptionSchema = z.string().trim().max(2000).nullable()
// The situation an item answers («Колено стоит»); empty = none.
export const StudyPlanBranchSchema = z.string().trim().max(80).nullable()
// «Связка»: how the partner answers a step, before its follow-up; empty = none.
export const StudyPlanComboReactionSchema = z.string().trim().max(200).nullable()

const PlanRefSchema = z.object({ id: z.string().uuid(), title: z.string() })

export const StudyPlanItemSchema = z.object({
    id: z.string().uuid(),
    position: z.number().int(),
    videoId: z.string().uuid(),
    startSec: z.number().int(),
    // Non-null = a segment, played to here before the next item.
    endSec: z.number().int().nullable(),
    title: z.string(),
    note: z.string().nullable(),
    // The situation it answers; the plan screen groups items by it.
    branch: z.string().nullable(),
    // Last marked «получилось» in training; null = not yet.
    practicedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    // Whether the member may watch the video now (published course they can
    // open, unlocked). When not, the lesson's own details stay hidden.
    accessible: z.boolean(),
    // Another plan of the member this moment leads to («Дальше → …»).
    nextPlan: PlanRefSchema.nullable(),
    // «Связка»: the step of this plan to go to when the partner answers this
    // one, and how he answers.
    comboItemId: z.string().uuid().nullable(),
    comboReaction: z.string().nullable(),
    // The member's journal notes about this step.
    myNotesCount: z.number().int(),
    video: z
        .object({
            id: z.string().uuid(),
            title: z.string(),
            thumbnailUrl: z.string().nullable(),
            duration: z.number().int().nullable(),
        })
        .nullable(),
})

export const StudyPlanDetailSchema = z.object({
    id: z.string().uuid(),
    title: z.string(),
    description: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    // The plan for when this is done to the member («Если это делают со мной»).
    counterPlan: PlanRefSchema.nullable(),
    // The club template this is the member's copy of («Планы клуба»).
    templateId: z.string().uuid().nullable(),
    // «Основа»: one of the member's core positions.
    isCore: z.boolean(),
    // The club template published from this plan (staff: «Обновить шаблон»).
    publishedTemplateId: z.string().uuid().nullable(),
    // Play order.
    items: z.array(StudyPlanItemSchema),
    // The member's journal notes about this plan (its steps' included).
    myNotesCount: z.number().int(),
})

export type StudyPlanDetail = z.infer<typeof StudyPlanDetailSchema>

type PlanRow = {
    id: string
    userId: string
    workspaceId: string
    title: string
    description: string | null
    createdAt: Date
    updatedAt: Date
    counterPlanId: string | null
    templateId: string | null
    isCore: boolean
}

/**
 * The caller's own plan in this club, after the membership gate. Someone
 * else's plan (or another club's) is indistinguishable from a missing one.
 */
export async function loadOwnPlan(
    prisma: PrismaService,
    params: { userId: string; workspaceId: string; planId: string },
): Promise<PlanRow> {
    await assertActiveWorkspaceMembership(prisma, params.userId, params.workspaceId)
    const plan = await prisma.studyPlan.findUnique({ where: { id: params.planId } })
    if (
        !plan ||
        plan.userId !== params.userId ||
        plan.workspaceId !== params.workspaceId
    ) {
        throw new NotFoundError({ message: 'План не найден' })
    }
    return plan
}

/** Bumps the plan's updatedAt after an item change (list order = activity). */
export const touchPlan = (prisma: PrismaService, planId: string) =>
    prisma.studyPlan.update({
        where: { id: planId },
        data: { updatedAt: new Date() },
    })

/**
 * A plan another one may point to (an item's «Дальше», a plan's «Если это
 * делают со мной»): another plan of the same member in the same club. Someone
 * else's plan is indistinguishable from a missing one.
 */
export async function assertLinkablePlan(
    prisma: PrismaService,
    plan: PlanRow,
    targetPlanId: string,
): Promise<void> {
    if (targetPlanId === plan.id) {
        throw new BadRequestError({ message: 'Нельзя сослаться на этот же план' })
    }
    const next = await prisma.studyPlan.findUnique({
        where: { id: targetPlanId },
        select: { userId: true, workspaceId: true },
    })
    if (!next || next.userId !== plan.userId || next.workspaceId !== plan.workspaceId) {
        throw new NotFoundError({ message: 'План для перехода не найден' })
    }
}

/**
 * A step another step of the plan may follow up with («Связка»): another step
 * of the same plan — a step of another plan, or the step itself, is refused.
 */
export async function assertComboItem(
    prisma: Pick<PrismaService, 'studyPlanItem'>,
    p: { planId: string; comboItemId: string; selfId: string | null },
): Promise<void> {
    if (p.comboItemId === p.selfId) {
        throw new BadRequestError({ message: 'Фрагмент нельзя связать с самим собой' })
    }
    const combo = await prisma.studyPlanItem.findUnique({
        where: { id: p.comboItemId },
        select: { planId: true },
    })
    if (combo?.planId !== p.planId) {
        throw new BadRequestError({ message: 'Связка — только с фрагментом этого же плана' })
    }
}

/** The plan with its items in play order, each flagged watchable or not. */
export async function loadPlanDetail(
    prisma: PrismaService,
    courseAccess: CourseAccessService,
    plan: PlanRow,
): Promise<StudyPlanDetail> {
    const [counterPlan, published] = await Promise.all([
        plan.counterPlanId
            ? prisma.studyPlan.findUnique({
                  where: { id: plan.counterPlanId },
                  select: { id: true, title: true },
              })
            : null,
        prisma.studyPlanTemplate.findUnique({
            where: { sourcePlanId: plan.id },
            select: { id: true },
        }),
    ])
    const [items, notes] = await Promise.all([
        prisma.studyPlanItem.findMany({
            where: { planId: plan.id },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
            include: {
                video: {
                    select: { id: true, title: true, thumbnailUrl: true, duration: true },
                },
                nextPlan: { select: { id: true, title: true } },
            },
        }),
        // One grouped count: per step, plus the notes on the plan itself
        // (planItemId null); their sum is the plan's.
        prisma.trainingJournalEntry.groupBy({
            by: ['planItemId'],
            where: { userId: plan.userId, workspaceId: plan.workspaceId, planId: plan.id },
            _count: { _all: true },
        }),
    ])
    const notesByItem = new Map(notes.map((n) => [n.planItemId, n._count._all]))
    const watchable = await courseAccess.watchableVideoIds(
        plan.workspaceId,
        plan.userId,
        items.map((i) => i.videoId),
    )
    return {
        id: plan.id,
        title: plan.title,
        description: plan.description,
        createdAt: plan.createdAt.toISOString(),
        updatedAt: plan.updatedAt.toISOString(),
        templateId: plan.templateId,
        isCore: plan.isCore,
        publishedTemplateId: published?.id ?? null,
        counterPlan,
        myNotesCount: notes.reduce((sum, n) => sum + n._count._all, 0),
        items: items.map((item) => {
            const accessible = watchable.has(item.videoId)
            return {
                id: item.id,
                position: item.position,
                videoId: item.videoId,
                startSec: item.startSec,
                endSec: item.endSec,
                title: item.title,
                note: item.note,
                branch: item.branch,
                practicedAt: item.practicedAt?.toISOString() ?? null,
                createdAt: item.createdAt.toISOString(),
                accessible,
                nextPlan: item.nextPlan,
                comboItemId: item.comboItemId,
                comboReaction: item.comboReaction,
                myNotesCount: notesByItem.get(item.id) ?? 0,
                video: accessible
                    ? {
                          id: item.video.id,
                          title: item.video.title,
                          thumbnailUrl: item.video.thumbnailUrl,
                          duration: item.video.duration,
                      }
                    : null,
            }
        }),
    }
}
