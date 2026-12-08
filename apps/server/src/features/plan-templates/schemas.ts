import { randomUUID } from 'crypto'
import { z } from 'zod'

import { CourseAccessService } from '../../domains/playlist/services/course-access.service'
import { PrismaService, type PrismaTransactionClientType } from '../../infrastructure/prisma'
import { BadRequestError, NotFoundError } from '../../shared/errors/shared.errors'
import {
    StudyPlanBranchSchema,
    StudyPlanComboReactionSchema,
    StudyPlanDescriptionSchema,
    StudyPlanTitleSchema,
} from '../study-plans/schemas'
import { isValidItemRange, MAX_STUDY_PLAN_ITEMS } from '../study-plans/study-plans-utils'

// «Новичку», «Разминка»: free text; empty = no category.
export const PlanTemplateCategorySchema = z.string().trim().max(60).nullable()

export const PlanTemplateItemInputSchema = z.object({
    videoId: z.string().uuid(),
    startSec: z.number().int().min(0),
    // Must be > startSec when set (checked in the handler).
    endSec: z.number().int().nullable().default(null),
    title: z.string().trim().max(255).default(''),
    note: z.string().trim().max(5000).nullable().default(null),
    // The situation it answers («Колено стоит»).
    branch: StudyPlanBranchSchema.default(null),
    // Another template of the club this moment leads to («Дальше → …»).
    nextTemplateId: z.string().uuid().nullable().default(null),
    // «Связка»: another item of this list to follow up with, by its index,
    // and how the partner answers (kept only with an item).
    comboIndex: z.number().int().min(0).nullable().default(null),
    comboReaction: StudyPlanComboReactionSchema.default(null),
})
export type PlanTemplateItemInput = z.infer<typeof PlanTemplateItemInputSchema>

export const PlanTemplateItemsInputSchema = z
    .array(PlanTemplateItemInputSchema)
    .max(MAX_STUDY_PLAN_ITEMS)

export const PlanTemplateFieldsSchema = {
    title: StudyPlanTitleSchema,
    description: StudyPlanDescriptionSchema,
    category: PlanTemplateCategorySchema,
}

const TemplateRefSchema = z.object({ id: z.string().uuid(), title: z.string() })

export const PlanTemplateSummarySchema = z.object({
    id: z.string().uuid(),
    title: z.string(),
    description: z.string().nullable(),
    category: z.string().nullable(),
    position: z.number().int(),
    itemCount: z.number().int(),
    // The first item's lesson cover, when the caller may watch it.
    coverUrl: z.string().nullable(),
    // The caller's own copy of it in «Мои планы», if any.
    myPlanId: z.string().uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
})

export const PlanTemplateItemSchema = z.object({
    id: z.string().uuid(),
    position: z.number().int(),
    videoId: z.string().uuid(),
    startSec: z.number().int(),
    endSec: z.number().int().nullable(),
    title: z.string(),
    note: z.string().nullable(),
    branch: z.string().nullable(),
    // Whether the caller may watch the video now; when not, its details stay hidden.
    accessible: z.boolean(),
    nextTemplate: TemplateRefSchema.nullable(),
    // «Связка»: another item of this template, and how the partner answers.
    comboItemId: z.string().uuid().nullable(),
    comboReaction: z.string().nullable(),
    video: z
        .object({
            id: z.string().uuid(),
            title: z.string(),
            thumbnailUrl: z.string().nullable(),
            duration: z.number().int().nullable(),
        })
        .nullable(),
})

export const PlanTemplateDetailSchema = z.object({
    id: z.string().uuid(),
    title: z.string(),
    description: z.string().nullable(),
    category: z.string().nullable(),
    position: z.number().int(),
    // «Если это делают со мной → …».
    counterTemplate: TemplateRefSchema.nullable(),
    // The staff plan it was published from (only shown to its author).
    sourcePlanId: z.string().uuid().nullable(),
    myPlanId: z.string().uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    items: z.array(PlanTemplateItemSchema),
})
export type PlanTemplateDetail = z.infer<typeof PlanTemplateDetailSchema>

export type TemplateRow = {
    id: string
    workspaceId: string
    title: string
    description: string | null
    category: string | null
    position: number
    counterTemplateId: string | null
    createdById: string | null
    sourcePlanId: string | null
    createdAt: Date
    updatedAt: Date
}

/** A template of this club; another club's is indistinguishable from a missing one. */
export async function loadClubTemplate(
    prisma: Pick<PrismaTransactionClientType, 'studyPlanTemplate'>,
    workspaceId: string,
    templateId: string,
): Promise<TemplateRow> {
    const template = await prisma.studyPlanTemplate.findUnique({
        where: { id: templateId },
    })
    if (!template || template.workspaceId !== workspaceId) {
        throw new NotFoundError({ message: 'Шаблон не найден' })
    }
    return template
}

/**
 * Checks what a template's content names: ranges, the club's own videos and
 * templates (never the template itself — `selfId`).
 */
export async function assertTemplateContent(
    prisma: PrismaService,
    p: {
        workspaceId: string
        selfId: string | null
        items: readonly PlanTemplateItemInput[]
        counterTemplateId?: string | null
    },
): Promise<void> {
    if (p.items.some((i) => !isValidItemRange(i.startSec, i.endSec))) {
        throw new BadRequestError({ message: 'Конец отрезка должен быть позже начала' })
    }
    if (
        p.items.some(
            (item, index) =>
                item.comboIndex !== null &&
                (item.comboIndex === index || item.comboIndex >= p.items.length),
        )
    ) {
        throw new BadRequestError({
            message: 'Связка — только с другим фрагментом этого же шаблона',
        })
    }
    const videoIds = [...new Set(p.items.map((i) => i.videoId))]
    if (videoIds.length > 0) {
        const found = await prisma.video.count({
            where: { id: { in: videoIds }, workspaceId: p.workspaceId },
        })
        if (found !== videoIds.length) {
            throw new NotFoundError({ message: 'Видео не найдено' })
        }
    }
    const linked = [
        ...new Set(
            [...p.items.map((i) => i.nextTemplateId), p.counterTemplateId].filter(
                (id): id is string => !!id,
            ),
        ),
    ]
    if (p.selfId && linked.includes(p.selfId)) {
        throw new BadRequestError({ message: 'Нельзя сослаться на этот же шаблон' })
    }
    if (linked.length > 0) {
        const found = await prisma.studyPlanTemplate.count({
            where: { id: { in: linked }, workspaceId: p.workspaceId },
        })
        if (found !== linked.length) {
            throw new NotFoundError({ message: 'Шаблон для перехода не найден' })
        }
    }
}

/**
 * Rows to store for a template's items, in the given order; ids are made
 * here so a «Связка» (`comboIndex`) points to its item in the same insert.
 */
export const templateItemRows = (
    templateId: string,
    items: readonly PlanTemplateItemInput[],
) => {
    const ids = items.map(() => randomUUID())
    return items.map((item, position) => {
        const comboItemId = item.comboIndex === null ? null : (ids[item.comboIndex] ?? null)
        return {
            id: ids[position],
            templateId,
            position,
            videoId: item.videoId,
            startSec: item.startSec,
            endSec: item.endSec,
            title: item.title,
            note: item.note || null,
            branch: item.branch || null,
            nextTemplateId: item.nextTemplateId,
            comboItemId,
            comboReaction: comboItemId ? item.comboReaction || null : null,
        }
    })
}

/** Next free position at the end of the club's list. */
export async function nextTemplatePosition(
    prisma: Pick<PrismaService, 'studyPlanTemplate'>,
    workspaceId: string,
): Promise<number> {
    const last = await prisma.studyPlanTemplate.findFirst({
        where: { workspaceId },
        orderBy: { position: 'desc' },
        select: { position: true },
    })
    return (last?.position ?? -1) + 1
}

/** The template with its items in play order, each flagged watchable for `viewerUserId`. */
export async function loadTemplateDetail(
    prisma: PrismaService,
    courseAccess: CourseAccessService,
    template: TemplateRow,
    viewerUserId: string,
): Promise<PlanTemplateDetail> {
    const [counterTemplate, items, myPlan] = await Promise.all([
        template.counterTemplateId
            ? prisma.studyPlanTemplate.findUnique({
                  where: { id: template.counterTemplateId },
                  select: { id: true, title: true },
              })
            : null,
        prisma.studyPlanTemplateItem.findMany({
            where: { templateId: template.id },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
            include: {
                video: {
                    select: { id: true, title: true, thumbnailUrl: true, duration: true },
                },
                nextTemplate: { select: { id: true, title: true } },
            },
        }),
        prisma.studyPlan.findFirst({
            where: {
                userId: viewerUserId,
                workspaceId: template.workspaceId,
                templateId: template.id,
            },
            orderBy: { updatedAt: 'desc' },
            select: { id: true },
        }),
    ])
    const watchable = await courseAccess.watchableVideoIds(
        template.workspaceId,
        viewerUserId,
        items.map((i) => i.videoId),
    )
    return {
        id: template.id,
        title: template.title,
        description: template.description,
        category: template.category,
        position: template.position,
        counterTemplate,
        sourcePlanId:
            template.createdById === viewerUserId ? template.sourcePlanId : null,
        myPlanId: myPlan?.id ?? null,
        createdAt: template.createdAt.toISOString(),
        updatedAt: template.updatedAt.toISOString(),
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
                accessible,
                nextTemplate: item.nextTemplate,
                comboItemId: item.comboItemId,
                comboReaction: item.comboReaction,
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
