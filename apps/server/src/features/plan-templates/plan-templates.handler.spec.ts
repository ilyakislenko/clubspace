jest.mock('../../domains/playlist/services/course-access.service', () => ({
    CourseAccessService: class {},
}))

import {
    BadRequestError,
    ForbiddenError,
    NotFoundError,
    StaleUpdateError,
} from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'
import { AddPlanTemplateToMyPlansFeature } from './add-plan-template-to-my-plans.feature'
import { AddPlanTemplateToMyPlansHandler } from './add-plan-template-to-my-plans.handler'
import { AssignPlanTemplatesFeature } from './assign-plan-templates.feature'
import { AssignPlanTemplatesHandler } from './assign-plan-templates.handler'
import { CreatePlanTemplateFeature } from './create-plan-template.feature'
import { CreatePlanTemplateHandler } from './create-plan-template.handler'
import { DeletePlanTemplateFeature } from './delete-plan-template.feature'
import { DeletePlanTemplateHandler } from './delete-plan-template.handler'
import { GetPlanTemplateFeature } from './get-plan-template.feature'
import { GetPlanTemplateHandler } from './get-plan-template.handler'
import { ListPlanTemplatesFeature } from './list-plan-templates.feature'
import { ListPlanTemplatesHandler } from './list-plan-templates.handler'
import { STUDY_PLAN_ASSIGNED_KIND } from './plan-templates-utils'
import { PublishStudyPlanTemplateFeature } from './publish-study-plan-template.feature'
import { PublishStudyPlanTemplateHandler } from './publish-study-plan-template.handler'
import { ReorderPlanTemplatesFeature } from './reorder-plan-templates.feature'
import { ReorderPlanTemplatesHandler } from './reorder-plan-templates.handler'
import { ReplacePlanTemplateItemsFeature } from './replace-plan-template-items.feature'
import { ReplacePlanTemplateItemsHandler } from './replace-plan-template-items.handler'
import { UpdatePlanTemplateFeature } from './update-plan-template.feature'
import { UpdatePlanTemplateHandler } from './update-plan-template.handler'

const W = 'w1'
const OWNER = 'owner'
const COACH = 'coach'
const HEAD = 'head'
const M1 = 'm1'
const M2 = 'm2'
// In the club, but not in the coach's group.
const M3 = 'm3'

type Row = Record<string, unknown>
type Template = {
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
type TemplateItem = {
    id: string
    templateId: string
    position: number
    videoId: string
    startSec: number
    endSec: number | null
    title: string
    note: string | null
    branch: string | null
    nextTemplateId: string | null
    comboItemId: string | null
    comboReaction: string | null
    createdAt: Date
}
type Plan = {
    id: string
    userId: string
    workspaceId: string
    title: string
    description: string | null
    counterPlanId: string | null
    templateId: string | null
    createdAt: Date
    updatedAt: Date
}
type PlanItem = {
    id: string
    planId: string
    position: number
    videoId: string
    startSec: number
    endSec: number | null
    title: string
    note: string | null
    branch: string | null
    nextPlanId: string | null
    comboItemId: string | null
    comboReaction: string | null
    practicedAt: Date | null
    templateItemId?: string | null
    createdAt: Date
}

const T0 = new Date('2026-12-01T00:00:00Z')

const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, cond]) => {
        const value = row[key]
        if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
            const c = cond as { in?: unknown[]; not?: unknown }
            if (c.in) return c.in.includes(value)
            if ('not' in c) return value !== c.not
        }
        if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime()
        return value === cond
    })

const sorted = <T extends Row>(rows: T[], orderBy?: Row | Row[]): T[] => {
    const keys = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []).map(
        (o) => Object.entries(o)[0] as [string, 'asc' | 'desc'],
    )
    return [...rows].sort((a, b) => {
        for (const [key, dir] of keys) {
            const x = a[key] as number | Date | string
            const y = b[key] as number | Date | string
            if (x < y) return dir === 'asc' ? -1 : 1
            if (x > y) return dir === 'asc' ? 1 : -1
        }
        return 0
    })
}

const template = (id: string, over: Partial<Template> = {}): Template => ({
    id,
    workspaceId: W,
    title: `Template ${id}`,
    description: null,
    category: null,
    position: 0,
    counterTemplateId: null,
    createdById: COACH,
    sourcePlanId: null,
    createdAt: T0,
    updatedAt: T0,
    ...over,
})
const templateItem = (id: string, over: Partial<TemplateItem> = {}): TemplateItem => ({
    id,
    templateId: 'tA',
    position: 0,
    videoId: 'v1',
    startSec: 10,
    endSec: null,
    title: `Item ${id}`,
    note: null,
    branch: null,
    nextTemplateId: null,
    comboItemId: null,
    comboReaction: null,
    createdAt: T0,
    ...over,
})
const plan = (id: string, over: Partial<Plan> = {}): Plan => ({
    id,
    userId: COACH,
    workspaceId: W,
    title: `Plan ${id}`,
    description: null,
    counterPlanId: null,
    templateId: null,
    createdAt: T0,
    updatedAt: T0,
    ...over,
})
const planItem = (id: string, over: Partial<PlanItem> = {}): PlanItem => ({
    id,
    planId: 'p1',
    position: 0,
    videoId: 'v1',
    startSec: 10,
    endSec: null,
    title: `Item ${id}`,
    note: null,
    branch: null,
    nextPlanId: null,
    comboItemId: null,
    comboReaction: null,
    practicedAt: null,
    createdAt: T0,
    ...over,
})

// An in-memory club for the calls these handlers make (and the RbacService
// they use), so the specs check what ends up stored, not literal queries.
const build = (
    o: {
        templates?: Template[]
        templateItems?: TemplateItem[]
        plans?: Plan[]
        planItems?: PlanItem[]
    } = {},
) => {
    const templates = o.templates ?? []
    const templateItems = o.templateItems ?? []
    const plans = o.plans ?? []
    const planItems = o.planItems ?? []
    const videos = [
        { id: 'v1', workspaceId: W, title: 'Video 1', thumbnailUrl: 'v1.jpg', duration: 60 },
        { id: 'v2', workspaceId: W, title: 'Video 2', thumbnailUrl: 'v2.jpg', duration: 60 },
        { id: 'vx', workspaceId: 'w2', title: 'Other club', thumbnailUrl: null, duration: 60 },
    ]
    const members = [COACH, HEAD, M1, M2, M3].map((userId) => ({
        userId,
        workspaceId: W,
        status: 'ACTIVE',
        accessUntil: null,
    }))
    const groups = [
        { id: 'g1', workspaceId: W, coaches: [COACH], members: [M1, M2] },
        { id: 'g2', workspaceId: W, coaches: ['someone'], members: [M3] },
    ]
    let seq = 0
    let clock = T0.getTime()
    const tick = () => new Date((clock += 1000))
    const nextId = (prefix: string) => `${prefix}-${++seq}`

    const table = <T extends Row>(
        rows: T[],
        prefix: string,
        withRelations: (row: T, args: Row) => Row = (row) => row,
        touch = false,
    ) => {
        // Honours `select` like Prisma, after adding the relations asked for.
        const decorate = (row: T, args: Row): Row => {
            const full = withRelations(row, args)
            const select = args.select as Row | undefined
            return select ? Object.fromEntries(Object.keys(select).map((k) => [k, full[k]])) : full
        }
        return {
        findUnique: jest.fn(async (args: { where: Row }) => {
            const row = rows.find((r) => matches(r, args.where))
            return row ? decorate(row, args) : null
        }),
        findFirst: jest.fn(async (args: { where?: Row; orderBy?: Row | Row[] }) => {
            const row = sorted(rows.filter((r) => matches(r, args.where)), args.orderBy)[0]
            return row ? decorate(row, args) : null
        }),
        findMany: jest.fn(
            async (args: { where?: Row; orderBy?: Row | Row[]; distinct?: string[] } = {}) =>
                sorted(rows.filter((r) => matches(r, args.where)), args.orderBy).map((r) =>
                    decorate(r, args),
                ),
        ),
        count: jest.fn(async (args: { where?: Row } = {}) =>
            rows.filter((r) => matches(r, args.where)).length,
        ),
        create: jest.fn(async (args: { data: Row }) => {
            const at = tick()
            const row = { id: nextId(prefix), createdAt: at, updatedAt: at, ...args.data } as T
            rows.push(row)
            return row
        }),
        createMany: jest.fn(async (args: { data: Row[] }) => {
            for (const data of args.data) {
                rows.push({ id: nextId(prefix), createdAt: tick(), ...data } as T)
            }
            return { count: args.data.length }
        }),
        update: jest.fn(async (args: { where: Row; data: Row }) => {
            const row = rows.find((r) => matches(r, args.where))!
            Object.assign(row, touch ? { updatedAt: tick() } : {}, args.data)
            return row
        }),
        updateMany: jest.fn(async (args: { where: Row; data: Row }) => {
            const hit = rows.filter((r) => matches(r, args.where))
            for (const row of hit) Object.assign(row, args.data)
            return { count: hit.length }
        }),
        deleteMany: jest.fn(async (args: { where: Row }) => {
            const keep = rows.filter((r) => !matches(r, args.where))
            const count = rows.length - keep.length
            rows.splice(0, rows.length, ...keep)
            return { count }
        }),
        }
    }

    const videoOf = (id: unknown) => videos.find((v) => v.id === id)!
    const db = {
        workspace: {
            findUnique: jest.fn(async () => ({
                ownerId: OWNER,
                coachSeesAllGroups: false,
                type: 'GRAPPLING',
            })),
        },
        workspaceMember: {
            findUnique: jest.fn(
                async ({ where }: { where: { userId_workspaceId: { userId: string } } }) =>
                    members.find((m) => m.userId === where.userId_workspaceId.userId) ?? null,
            ),
            findMany: jest.fn(async ({ where }: { where: Row }) =>
                members.filter((m) => matches(m, where)),
            ),
        },
        group: {
            findFirst: jest.fn(async ({ where }: { where: { id: string } }) =>
                groups.find((g) => g.id === where.id) ?? null,
            ),
        },
        groupCoach: {
            findFirst: jest.fn(
                async ({ where }: { where: { groupId: string; userId: string } }) =>
                    groups.some((g) => g.id === where.groupId && g.coaches.includes(where.userId))
                        ? { role: 'primary' }
                        : null,
            ),
        },
        groupMember: {
            // canWriteMember: is the member in a group the coach runs?
            findFirst: jest.fn(
                async ({
                    where,
                }: {
                    where: {
                        userId: string
                        group: { OR: [{ coaches: { some: { userId: string } } }] }
                    }
                }) => {
                    const coach = where.group.OR[0].coaches.some.userId
                    const g = groups.find(
                        (x) => x.coaches.includes(coach) && x.members.includes(where.userId),
                    )
                    return g ? { groupId: g.id } : null
                },
            ),
            findMany: jest.fn(async ({ where }: { where: { groupId: { in: string[] } } }) => [
                ...new Set(
                    groups
                        .filter((g) => where.groupId.in.includes(g.id))
                        .flatMap((g) => g.members),
                ),
            ].map((userId) => ({ userId }))),
        },
        directionManager: { count: jest.fn(async () => 0) },
        video: {
            count: jest.fn(async ({ where }: { where: Row }) =>
                videos.filter((v) => matches(v, where)).length,
            ),
        },
        // A copied plan has no journal notes yet (the plan detail counts them).
        trainingJournalEntry: {
            groupBy: jest.fn(async () => []),
        },
        studyPlanTemplate: table(
            templates,
            'tpl',
            (t, args) => {
                const own = sorted(
                    templateItems.filter((i) => i.templateId === t.id),
                    { position: 'asc' },
                )
                if (args.include) {
                    return {
                        ...t,
                        _count: { items: own.length },
                        items: own.slice(0, 1).map((i) => ({ video: videoOf(i.videoId) })),
                    }
                }
                if ((args.select as Row | undefined)?.items) return { ...t, items: own }
                return t
            },
            true,
        ),
        studyPlanTemplateItem: table(templateItems, 'ti', (i, args) =>
            args.include
                ? {
                      ...i,
                      video: videoOf(i.videoId),
                      nextTemplate:
                          templates
                              .filter((t) => t.id === i.nextTemplateId)
                              .map((t) => ({ id: t.id, title: t.title }))[0] ?? null,
                  }
                : i,
        ),
        studyPlan: table(
            plans,
            'plan',
            (p, args) =>
                (args.select as Row | undefined)?.publishedAs
                    ? {
                          ...p,
                          publishedAs:
                              templates
                                  .filter((t) => t.sourcePlanId === p.id)
                                  .map((t) => ({ id: t.id }))[0] ?? null,
                      }
                    : p,
            true,
        ),
        studyPlanItem: table(planItems, 'pi', (i, args) =>
            args.include
                ? {
                      ...i,
                      video: videoOf(i.videoId),
                      nextPlan:
                          plans
                              .filter((p) => p.id === i.nextPlanId)
                              .map((p) => ({ id: p.id, title: p.title }))[0] ?? null,
                  }
                : i,
        ),
    }
    // The schema's foreign keys on deleting a template: its items cascade,
    // copies and links to it are set null.
    const deleteTemplate = jest.fn(async ({ where }: { where: { id: string } }) => {
        const at = templates.findIndex((t) => t.id === where.id)
        const [gone] = templates.splice(at, 1)
        for (let i = templateItems.length - 1; i >= 0; i--) {
            if (templateItems[i].templateId === gone.id) templateItems.splice(i, 1)
            else if (templateItems[i].nextTemplateId === gone.id) {
                templateItems[i].nextTemplateId = null
            }
        }
        for (const t of templates) if (t.counterTemplateId === gone.id) t.counterTemplateId = null
        for (const p of plans) if (p.templateId === gone.id) p.templateId = null
        return gone
    })
    Object.assign(db.studyPlanTemplate, { delete: deleteTemplate })
    const executeRaw = jest.fn(async () => 1)
    const prisma = {
        ...db,
        $executeRaw: executeRaw,
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
            fn({ ...db, $executeRaw: executeRaw }),
        ),
    }
    const courseAccess = {
        watchableVideoIds: jest.fn(
            async (_ws: string, _user: string, ids: readonly string[]) =>
                new Set(ids.filter((id) => id !== 'v2')),
        ),
    }
    const notifications = { notifyUser: jest.fn(async () => true) }
    const rbac = new RbacService(prisma as never)
    return { prisma, courseAccess, notifications, rbac, templates, templateItems, plans, planItems }
}

type Deps = ReturnType<typeof build>
type Actor = { userId: string; roleName: string | null }
const coach: Actor = { userId: COACH, roleName: 'coach' }
const head: Actor = { userId: HEAD, roleName: 'head_coach' }
const owner: Actor = { userId: OWNER, roleName: null }
const member: Actor = { userId: M1, roleName: 'user' }

const create = (d: Deps, by: Actor, payload: Record<string, unknown> = {}) =>
    new CreatePlanTemplateHandler(d.prisma as never, d.rbac, d.courseAccess as never).execute(
        new CreatePlanTemplateFeature(
            {
                title: 'Основы',
                description: null,
                category: 'Новичку',
                counterTemplateId: null,
                items: [],
                ...payload,
            } as never,
            W,
            by.userId,
            by.roleName,
            false,
        ),
    )
const publish = (d: Deps, by: Actor, planId: string, category?: string | null) =>
    new PublishStudyPlanTemplateHandler(
        d.prisma as never,
        d.rbac,
        d.courseAccess as never,
    ).execute(
        new PublishStudyPlanTemplateFeature(
            category === undefined ? {} : { category },
            W,
            planId,
            by.userId,
            by.roleName,
            false,
        ),
    )
const assign = (
    d: Deps,
    by: Actor,
    payload: {
        templateIds: string[]
        userIds?: string[]
        groupIds?: string[]
        operationId?: string
    },
) =>
    new AssignPlanTemplatesHandler(d.prisma as never, d.rbac, d.notifications as never).execute(
        new AssignPlanTemplatesFeature(
            { userIds: [], groupIds: [], ...payload },
            W,
            by.userId,
            by.roleName,
            false,
        ),
    )
const addToMine = (d: Deps, userId: string, templateId: string) =>
    new AddPlanTemplateToMyPlansHandler(d.prisma as never, d.courseAccess as never).execute(
        new AddPlanTemplateToMyPlansFeature(W, templateId, userId),
    )
const remove = (d: Deps, by: Actor, templateId: string) =>
    new DeletePlanTemplateHandler(d.prisma as never, d.rbac).execute(
        new DeletePlanTemplateFeature(W, templateId, by.userId, by.roleName, false),
    )

const copiesOf = (d: Deps, userId: string) => d.plans.filter((p) => p.userId === userId)
const itemsOf = (d: Deps, planId: string) =>
    d.planItems.filter((i) => i.planId === planId).sort((a, b) => a.position - b.position)

// Two linked templates: A's second moment leads to B, and B is A's
// «Если это делают со мной».
const linkedPair = () => ({
    templates: [
        template('tA', { title: 'Гард', counterTemplateId: 'tB', position: 0 }),
        template('tB', { title: 'Выходы', position: 1 }),
    ],
    templateItems: [
        templateItem('a1', { templateId: 'tA', position: 0, videoId: 'v1', startSec: 10 }),
        templateItem('a2', {
            templateId: 'tA',
            position: 1,
            videoId: 'v2',
            startSec: 20,
            endSec: 30,
            branch: 'Колено стоит',
            note: 'Держи локоть',
            nextTemplateId: 'tB',
        }),
        templateItem('b1', { templateId: 'tB', position: 0, videoId: 'v1', startSec: 40 }),
    ],
})

describe('authoring: who may write club templates', () => {
    it('lets a coach, a head coach and the owner (no member row) create one', async () => {
        for (const by of [coach, head, owner]) {
            const d = build()
            const out = await create(d, by)
            expect(out.title).toBe('Основы')
            expect(d.templates).toHaveLength(1)
            expect(d.templates[0].createdById).toBe(by.userId)
        }
    })

    it('refuses a member on every write', async () => {
        const d = build(linkedPair())
        await expect(create(d, member)).rejects.toBeInstanceOf(ForbiddenError)
        await expect(remove(d, member, 'tA')).rejects.toBeInstanceOf(ForbiddenError)
        await expect(
            assign(d, member, { templateIds: ['tA'], userIds: [M2] }),
        ).rejects.toBeInstanceOf(ForbiddenError)
        await expect(publish(d, member, 'p1')).rejects.toBeInstanceOf(ForbiddenError)
        await expect(
            new UpdatePlanTemplateHandler(
                d.prisma as never,
                d.rbac,
                d.courseAccess as never,
            ).execute(new UpdatePlanTemplateFeature({ title: 'x' }, W, 'tA', M1, 'user', false)),
        ).rejects.toBeInstanceOf(ForbiddenError)
        await expect(
            new ReplacePlanTemplateItemsHandler(
                d.prisma as never,
                d.rbac,
                d.courseAccess as never,
            ).execute(new ReplacePlanTemplateItemsFeature({ items: [] }, W, 'tA', M1, 'user', false)),
        ).rejects.toBeInstanceOf(ForbiddenError)
        await expect(
            new ReorderPlanTemplatesHandler(d.prisma as never, d.rbac).execute(
                new ReorderPlanTemplatesFeature({ templateIds: ['tB', 'tA'] }, W, M1, 'user', false),
            ),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(d.templates.map((t) => t.title)).toEqual(['Гард', 'Выходы'])
        expect(d.plans).toEqual([])
    })
})

describe('CreatePlanTemplate (direct, with items)', () => {
    it('stores the items in order with their links, at the end of the list', async () => {
        const d = build(linkedPair())
        const out = await create(d, coach, {
            counterTemplateId: 'tA',
            items: [
                { videoId: 'v2', startSec: 5, endSec: 9, title: 'Захват', note: null, branch: 'Стойка', nextTemplateId: 'tB' },
                { videoId: 'v1', startSec: 0, endSec: null, title: '', note: 'n', branch: null, nextTemplateId: null },
            ],
        })
        expect(out.position).toBe(2)
        expect(out.counterTemplate).toEqual({ id: 'tA', title: 'Гард' })
        expect(out.items.map((i) => [i.videoId, i.startSec, i.nextTemplate?.id ?? null])).toEqual([
            ['v2', 5, 'tB'],
            ['v1', 0, null],
        ])
        // v2 is not watchable for the caller: its details stay hidden.
        expect(out.items[0]).toMatchObject({ accessible: false, video: null, branch: 'Стойка' })
    })

    it("refuses another club's video, a reversed segment and an unknown linked template", async () => {
        const d = build(linkedPair())
        const item = { videoId: 'v1', startSec: 5, endSec: null, title: '', note: null, branch: null, nextTemplateId: null }
        await expect(
            create(d, coach, { items: [{ ...item, videoId: 'vx' }] }),
        ).rejects.toBeInstanceOf(NotFoundError)
        await expect(
            create(d, coach, { items: [{ ...item, endSec: 5 }] }),
        ).rejects.toBeInstanceOf(BadRequestError)
        await expect(
            create(d, coach, { items: [{ ...item, nextTemplateId: 'nope' }] }),
        ).rejects.toBeInstanceOf(NotFoundError)
        expect(d.templates).toHaveLength(2)
    })
})

describe('PublishStudyPlanTemplate («Сделать шаблоном клуба»)', () => {
    // The coach's own plans: p1 leads to p2 (published as tB), to p3 (a copy
    // of tA) and to p4 (neither); p1's counter plan is p2.
    const coachPlans = () => ({
        ...linkedPair(),
        templates: [
            ...linkedPair().templates,
        ].map((t) => (t.id === 'tB' ? { ...t, sourcePlanId: 'p2' } : t)),
        plans: [
            plan('p1', { title: 'Мой гард', description: 'Шаг за шагом', counterPlanId: 'p2' }),
            plan('p2'),
            plan('p3', { templateId: 'tA' }),
            plan('p4'),
            plan('pm', { userId: M1 }),
        ],
        planItems: [
            planItem('i1', { planId: 'p1', position: 0, nextPlanId: 'p2', practicedAt: T0 }),
            planItem('i2', { planId: 'p1', position: 1, videoId: 'v2', startSec: 3, endSec: 8, branch: 'Сверху', nextPlanId: 'p3' }),
            planItem('i3', { planId: 'p1', position: 2, nextPlanId: 'p4', note: 'Заметка' }),
        ],
    })

    it('snapshots the plan, mapping its links to the templates of the linked plans', async () => {
        const d = build(coachPlans())
        const out = await publish(d, coach, 'p1', 'Гард')
        expect(out.created).toBe(true)
        const t = d.templates.find((x) => x.sourcePlanId === 'p1')!
        expect(t).toMatchObject({
            title: 'Мой гард',
            description: 'Шаг за шагом',
            category: 'Гард',
            counterTemplateId: 'tB',
            createdById: COACH,
            position: 2,
        })
        const items = d.templateItems
            .filter((i) => i.templateId === t.id)
            .sort((a, b) => a.position - b.position)
        expect(items.map((i) => [i.videoId, i.startSec, i.endSec, i.branch, i.note, i.nextTemplateId])).toEqual([
            ['v1', 10, null, null, null, 'tB'],
            ['v2', 3, 8, 'Сверху', null, 'tA'],
            ['v1', 10, null, null, 'Заметка', null],
        ])
        expect(out.template.id).toBe(t.id)
    })

    it('publishing the same plan again updates its template in place', async () => {
        const d = build(coachPlans())
        const first = await publish(d, coach, 'p1', 'Гард')
        d.plans[0].title = 'Гард 2.0'
        d.planItems.splice(0, 2)
        const again = await publish(d, coach, 'p1')
        expect(again.created).toBe(false)
        expect(again.template.id).toBe(first.template.id)
        expect(d.templates).toHaveLength(3)
        expect(d.templates.find((t) => t.id === first.template.id)).toMatchObject({
            title: 'Гард 2.0',
            // Omitted category keeps the one it had.
            category: 'Гард',
        })
        expect(d.templateItems.filter((i) => i.templateId === first.template.id)).toHaveLength(1)
    })

    it("refuses someone else's plan as missing", async () => {
        const d = build(coachPlans())
        await expect(publish(d, coach, 'pm')).rejects.toBeInstanceOf(NotFoundError)
        expect(d.templates).toHaveLength(2)
    })
})

describe('AssignPlanTemplates («Выдать план»)', () => {
    it('gives each member of the named people and groups one copy, linked to their own copies', async () => {
        const d = build(linkedPair())
        const out = await assign(d, coach, {
            templateIds: ['tA', 'tB'],
            userIds: [M1],
            groupIds: ['g1'],
        })
        // M1 is named and in g1: counted once.
        expect(out).toEqual({ members: 2, created: 4, updated: 0 })
        for (const userId of [M1, M2]) {
            const mine = copiesOf(d, userId)
            expect(mine.map((p) => p.templateId).sort()).toEqual(['tA', 'tB'])
            const a = mine.find((p) => p.templateId === 'tA')!
            const b = mine.find((p) => p.templateId === 'tB')!
            expect(a).toMatchObject({ title: 'Гард', counterPlanId: b.id, workspaceId: W })
            expect(itemsOf(d, a.id).map((i) => [i.videoId, i.startSec, i.branch, i.note, i.nextPlanId])).toEqual([
                ['v1', 10, null, null, null],
                ['v2', 20, 'Колено стоит', 'Держи локоть', b.id],
            ])
        }
        expect(d.notifications.notifyUser).toHaveBeenCalledTimes(2)
        expect(d.notifications.notifyUser).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: M2,
                kind: STUDY_PLAN_ASSIGNED_KIND,
                topic: 'Тренер выдал планы: «Гард», «Выходы»',
                metadata: {
                    planId: copiesOf(d, M2).find((p) => p.templateId === 'tA')!.id,
                    workspaceId: W,
                },
                feature: 'videos',
            }),
        )
    })

    it('updates a copy the member already has in place, keeping marks of the same moments', async () => {
        const marked = new Date('2026-11-20T10:00:00Z')
        const d = build({
            ...linkedPair(),
            plans: [plan('old', { userId: M1, templateId: 'tA', title: 'Старое имя' })],
            planItems: [
                planItem('o1', { planId: 'old', videoId: 'v1', startSec: 10, practicedAt: marked }),
                planItem('o2', { planId: 'old', videoId: 'v1', startSec: 99, practicedAt: marked }),
            ],
        })
        const out = await assign(d, head, { templateIds: ['tA'], userIds: [M1] })
        expect(out).toEqual({ members: 1, created: 0, updated: 1 })
        expect(copiesOf(d, M1)).toHaveLength(1)
        expect(copiesOf(d, M1)[0]).toMatchObject({ id: 'old', title: 'Гард', counterPlanId: null })
        expect(itemsOf(d, 'old').map((i) => [i.videoId, i.startSec, i.practicedAt])).toEqual([
            ['v1', 10, marked],
            ['v2', 20, null],
        ])
        expect(d.notifications.notifyUser).toHaveBeenCalledWith(
            expect.objectContaining({ topic: 'Тренер выдал план «Гард»', metadata: { planId: 'old', workspaceId: W } }),
        )
    })

    it('links a new copy to copies made earlier, and fills earlier copies leading to it', async () => {
        const d = build(linkedPair())
        await assign(d, coach, { templateIds: ['tA'], userIds: [M1] })
        const a = copiesOf(d, M1)[0]
        // B not given yet: the links wait empty.
        expect(a.counterPlanId).toBeNull()
        expect(itemsOf(d, a.id)[1].nextPlanId).toBeNull()

        await assign(d, coach, { templateIds: ['tB'], userIds: [M1] })
        const b = copiesOf(d, M1).find((p) => p.templateId === 'tB')!
        expect(a.counterPlanId).toBe(b.id)
        expect(itemsOf(d, a.id)[1].nextPlanId).toBe(b.id)

        // And the other way round: a later A copy links to the B copy at once.
        await assign(d, coach, { templateIds: ['tB'], userIds: [M2] })
        await assign(d, coach, { templateIds: ['tA'], userIds: [M2] })
        const a2 = copiesOf(d, M2).find((p) => p.templateId === 'tA')!
        const b2 = copiesOf(d, M2).find((p) => p.templateId === 'tB')!
        expect(a2.counterPlanId).toBe(b2.id)
        expect(itemsOf(d, a2.id)[1].nextPlanId).toBe(b2.id)
    })

    it('fills a later link on exactly the copied moment, not on a look-alike', async () => {
        // A's two moments are the same video and start; only the second leads to B.
        const d = build({
            templates: linkedPair().templates.map((t) => ({ ...t, counterTemplateId: null })),
            templateItems: [
                templateItem('a1', { templateId: 'tA', position: 0, videoId: 'v1', startSec: 10 }),
                templateItem('a2', {
                    templateId: 'tA',
                    position: 1,
                    videoId: 'v1',
                    startSec: 10,
                    nextTemplateId: 'tB',
                }),
                templateItem('b1', { templateId: 'tB', position: 0 }),
            ],
        })
        await assign(d, coach, { templateIds: ['tA'], userIds: [M1] })
        await assign(d, coach, { templateIds: ['tB'], userIds: [M1] })
        const a = copiesOf(d, M1).find((p) => p.templateId === 'tA')!
        const b = copiesOf(d, M1).find((p) => p.templateId === 'tB')!
        expect(itemsOf(d, a.id).map((i) => [i.templateItemId, i.nextPlanId])).toEqual([
            ['a1', null],
            ['a2', b.id],
        ])
    })

    it('notifies once per hand-out: a retry with the same operation repeats the refId', async () => {
        const d = build(linkedPair())
        const operationId = '0b6f3c1e-4a8d-4c2e-9f1a-2d3e4f5a6b7c'
        await assign(d, coach, { templateIds: ['tB'], userIds: [M1], operationId })
        await assign(d, coach, { templateIds: ['tB'], userIds: [M1], operationId })
        const refIds = d.notifications.notifyUser.mock.calls.map(
            (call) => (call as unknown as [{ refId: string }])[0].refId,
        )
        const planId = copiesOf(d, M1)[0].id
        expect(refIds).toEqual([`${operationId}:${planId}`, `${operationId}:${planId}`])
    })

    it("holds a coach to their own groups' members and groups", async () => {
        const d = build(linkedPair())
        await expect(
            assign(d, coach, { templateIds: ['tA'], userIds: [M3] }),
        ).rejects.toBeInstanceOf(ForbiddenError)
        await expect(
            assign(d, coach, { templateIds: ['tA'], groupIds: ['g2'] }),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(d.plans).toEqual([])
        // Admin scope reaches anyone in the club.
        await expect(assign(d, head, { templateIds: ['tA'], groupIds: ['g2'] })).resolves.toEqual({
            members: 1,
            created: 1,
            updated: 0,
        })
    })

    it('refuses someone outside the club and an unknown template', async () => {
        const d = build(linkedPair())
        await expect(
            assign(d, head, { templateIds: ['tA'], userIds: ['stranger'] }),
        ).rejects.toBeInstanceOf(NotFoundError)
        await expect(
            assign(d, head, { templateIds: ['nope'], userIds: [M1] }),
        ).rejects.toBeInstanceOf(NotFoundError)
        expect(d.plans).toEqual([])
    })

    it('copies to the owner too, without notifying whoever hands it out', async () => {
        const d = build(linkedPair())
        await assign(d, owner, { templateIds: ['tB'], userIds: [OWNER, M1] })
        expect(copiesOf(d, OWNER)).toHaveLength(1)
        expect(d.notifications.notifyUser).toHaveBeenCalledTimes(1)
        expect(d.notifications.notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: M1 }))
    })
})

describe('AddPlanTemplateToMyPlans (a member takes one)', () => {
    it('makes the copy once and returns it as the member\'s plan', async () => {
        const d = build(linkedPair())
        const first = await addToMine(d, M1, 'tA')
        expect(first).toMatchObject({ title: 'Гард', templateId: 'tA', publishedTemplateId: null })
        expect(first.items).toHaveLength(2)
        const again = await addToMine(d, M1, 'tA')
        expect(again.id).toBe(first.id)
        expect(copiesOf(d, M1)).toHaveLength(1)
        expect(d.notifications.notifyUser).not.toHaveBeenCalled()
    })

    it("refuses another club's template", async () => {
        const d = build({ templates: [template('tW', { workspaceId: 'w2' })] })
        await expect(addToMine(d, M1, 'tW')).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe('«Связка» across copies: the follow-up points to the copy of its step', () => {
    it('a direct template stores it by index and refuses itself or a missing index', async () => {
        const d = build()
        const step = { videoId: 'v1', startSec: 5, endSec: null, title: '', note: null, branch: null, nextTemplateId: null, comboIndex: null, comboReaction: null }
        const out = await create(d, coach, {
            items: [{ ...step, comboIndex: 1, comboReaction: 'Встаёт' }, { ...step, startSec: 9 }],
        })
        expect(out.items[0]).toMatchObject({ comboItemId: out.items[1].id, comboReaction: 'Встаёт' })
        expect(out.items[1]).toMatchObject({ comboItemId: null, comboReaction: null })
        for (const comboIndex of [0, 2]) {
            await expect(
                create(d, coach, { items: [{ ...step, comboIndex }, step] }),
            ).rejects.toBeInstanceOf(BadRequestError)
        }
        expect(d.templates).toHaveLength(1)
    })

    it('publishing a plan points it to the snapshot of its step', async () => {
        const d = build({
            plans: [plan('p1')],
            planItems: [
                planItem('i1', { position: 0, comboItemId: 'i2', comboReaction: 'Отходит' }),
                planItem('i2', { position: 1, startSec: 20 }),
            ],
        })
        const { template: out } = await publish(d, coach, 'p1')
        expect(out.items.map((i) => [i.startSec, i.comboItemId, i.comboReaction])).toEqual([
            [10, out.items[1].id, 'Отходит'],
            [20, null, null],
        ])
    })

    it("a member's copy points it to the copy of its step", async () => {
        const d = build({
            templates: [template('tA')],
            templateItems: [
                templateItem('a1', { position: 0, comboItemId: 'a2', comboReaction: 'Встаёт' }),
                templateItem('a2', { position: 1, startSec: 20 }),
            ],
        })
        const copy = await addToMine(d, M1, 'tA')
        expect(copy.items.map((i) => [i.startSec, i.comboItemId, i.comboReaction])).toEqual([
            [10, copy.items[1].id, 'Встаёт'],
            [20, null, null],
        ])
        expect(copy.items[1].id).not.toBe('a2')
    })
})

describe('DeletePlanTemplate', () => {
    it("removes the template and leaves the members' copies as their own plans", async () => {
        const d = build(linkedPair())
        await assign(d, coach, { templateIds: ['tA', 'tB'], userIds: [M1] })
        d.prisma.$executeRaw.mockClear()
        await expect(remove(d, coach, 'tB')).resolves.toEqual({ status: 'deleted' })
        // Under the club's template lock, like create / publish / hand-out.
        expect(d.prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), `plan-templates:${W}`)
        expect(d.templates.map((t) => t.id)).toEqual(['tA'])
        const mine = copiesOf(d, M1)
        expect(mine).toHaveLength(2)
        expect(mine.map((p) => p.templateId).sort()).toEqual([null, 'tA'])
        expect(d.planItems.filter((i) => mine.some((p) => p.id === i.planId))).toHaveLength(3)
    })

    it("refuses another club's template as missing", async () => {
        const d = build({ templates: [template('tW', { workspaceId: 'w2' })] })
        await expect(remove(d, head, 'tW')).rejects.toBeInstanceOf(NotFoundError)
        expect(d.templates).toHaveLength(1)
    })
})

describe('reading: list and detail', () => {
    it("shows a member the club's templates with their own copy and no manage rights", async () => {
        const d = build({
            ...linkedPair(),
            templates: linkedPair().templates.map((t) => ({ ...t, category: t.id === 'tA' ? 'Гард' : null })),
            plans: [plan('mine', { userId: M1, templateId: 'tB' })],
        })
        const out = await new ListPlanTemplatesHandler(
            d.prisma as never,
            d.courseAccess as never,
        ).execute(new ListPlanTemplatesFeature(W, M1, 'user', false))
        expect(out.canManage).toBe(false)
        expect(out.categorySuggestions.slice(0, 3)).toEqual(['Гард', 'Новичку', 'Проход'])
        expect(out.items.map((t) => [t.id, t.itemCount, t.coverUrl, t.myPlanId])).toEqual([
            ['tA', 2, 'v1.jpg', null],
            ['tB', 1, 'v1.jpg', 'mine'],
        ])
        const staff = await new ListPlanTemplatesHandler(
            d.prisma as never,
            d.courseAccess as never,
        ).execute(new ListPlanTemplatesFeature(W, COACH, 'coach', false))
        expect(staff.canManage).toBe(true)
    })

    it('refuses someone outside the club', async () => {
        const d = build(linkedPair())
        await expect(
            new GetPlanTemplateHandler(d.prisma as never, d.courseAccess as never).execute(
                new GetPlanTemplateFeature(W, 'tA', 'stranger'),
            ),
        ).rejects.toBeInstanceOf(ForbiddenError)
        const detail = await new GetPlanTemplateHandler(
            d.prisma as never,
            d.courseAccess as never,
        ).execute(new GetPlanTemplateFeature(W, 'tA', M1))
        expect(detail.counterTemplate).toEqual({ id: 'tB', title: 'Выходы' })
        expect(detail.items[1].nextTemplate).toEqual({ id: 'tB', title: 'Выходы' })
    })
})

describe('editing', () => {
    it('renames and recategorises, refusing a stale form and a link to itself', async () => {
        const d = build(linkedPair())
        const handler = new UpdatePlanTemplateHandler(
            d.prisma as never,
            d.rbac,
            d.courseAccess as never,
        )
        const out = await handler.execute(
            new UpdatePlanTemplateFeature(
                { title: 'Закрытый гард', category: '', expectedUpdatedAt: T0.toISOString() },
                W,
                'tA',
                COACH,
                'coach',
                false,
            ),
        )
        expect(out).toMatchObject({ title: 'Закрытый гард', category: null })
        await expect(
            handler.execute(
                new UpdatePlanTemplateFeature(
                    { title: 'x', expectedUpdatedAt: T0.toISOString() },
                    W,
                    'tA',
                    COACH,
                    'coach',
                    false,
                ),
            ),
        ).rejects.toBeInstanceOf(StaleUpdateError)
        await expect(
            handler.execute(
                new UpdatePlanTemplateFeature({ counterTemplateId: 'tA' }, W, 'tA', OWNER, null, false),
            ),
        ).rejects.toBeInstanceOf(BadRequestError)
    })

    it('replaces the items and reorders the full list only', async () => {
        const d = build(linkedPair())
        const out = await new ReplacePlanTemplateItemsHandler(
            d.prisma as never,
            d.rbac,
            d.courseAccess as never,
        ).execute(
            new ReplacePlanTemplateItemsFeature(
                {
                    items: [
                        { videoId: 'v1', startSec: 1, endSec: 2, title: 'Один', note: null, branch: null, nextTemplateId: null },
                    ],
                },
                W,
                'tA',
                COACH,
                'coach',
                false,
            ),
        )
        expect(out.items.map((i) => i.title)).toEqual(['Один'])
        // A list edited against an older version deletes nothing.
        await expect(
            new ReplacePlanTemplateItemsHandler(
                d.prisma as never,
                d.rbac,
                d.courseAccess as never,
            ).execute(
                new ReplacePlanTemplateItemsFeature(
                    { items: [], expectedUpdatedAt: T0.toISOString() },
                    W,
                    'tA',
                    COACH,
                    'coach',
                    false,
                ),
            ),
        ).rejects.toBeInstanceOf(StaleUpdateError)
        expect(d.templateItems.filter((i) => i.templateId === 'tA')).toHaveLength(1)
        const reorder = new ReorderPlanTemplatesHandler(d.prisma as never, d.rbac)
        await expect(
            reorder.execute(new ReorderPlanTemplatesFeature({ templateIds: ['tB'] }, W, COACH, 'coach', false)),
        ).rejects.toBeInstanceOf(BadRequestError)
        await reorder.execute(
            new ReorderPlanTemplatesFeature({ templateIds: ['tB', 'tA'] }, W, COACH, 'coach', false),
        )
        expect(d.templates.map((t) => [t.id, t.position])).toEqual([
            ['tA', 1],
            ['tB', 0],
        ])
    })
})
