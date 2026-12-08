import { RolesEnum } from '../../../server/src/shared/interfaces/shared.intefaces'
import { signIn, type Actor } from '../support/actors'
import { addMember, createGroupWithSlot, createWorkspace } from '../support/fixtures'
import { createTestApp, resetDatabase, TestApp } from '../support/test-app'

// «Планы клуба»: a coach publishes their own plans as club templates, hands
// them out to a group and to members, and members take one themselves —
// against the real guards, the copy transaction and the database's foreign
// keys (a deleted template leaves the copies, links map to the member's own
// copies, a re-hand-out updates in place keeping the «получилось» marks).
describe('club plan templates', () => {
    let ctx: TestApp

    beforeAll(async () => {
        ctx = await createTestApp()
    })
    afterAll(async () => {
        await ctx?.close()
    })
    beforeEach(async () => {
        await resetDatabase(ctx.prisma)
        await ctx.seed.onApplicationBootstrap()
        ctx.mail.clear()
    })

    const createVideo = (workspaceId: string, title: string) =>
        ctx.prisma.video.create({
            data: {
                workspaceId,
                title,
                url: 'https://example.invalid/v.mp4',
                status: 'ready',
                hlsBucket: 'test-bucket',
                hlsMasterKey: `hls/${title}/master.m3u8`,
                duration: 100,
            },
        })

    const setup = async () => {
        const { workspace, owner } = await createWorkspace(ctx)
        const { user: coach } = await addMember(ctx, {
            workspaceId: workspace.id,
            role: RolesEnum.COACH,
        })
        const { user: student } = await addMember(ctx, { workspaceId: workspace.id })
        // Never signs in, so never accepts the personal-data consent.
        const { user: newcomer } = await addMember(ctx, { workspaceId: workspace.id })
        // In the club, outside the coach's group.
        const { user: outsider } = await addMember(ctx, { workspaceId: workspace.id })
        const { group } = await createGroupWithSlot(ctx, {
            workspaceId: workspace.id,
            coachUserId: coach.id,
            dayOfWeek: 2,
        })
        await ctx.prisma.groupMember.createMany({
            data: [student.id, newcomer.id].map((userId) => ({ groupId: group.id, userId })),
        })
        const v1 = await createVideo(workspace.id, 'lesson-1')
        const v2 = await createVideo(workspace.id, 'lesson-2')
        return {
            workspace,
            group,
            student,
            newcomer,
            outsider,
            v1,
            v2,
            ownerActor: await signIn(ctx, owner.email),
            coachActor: await signIn(ctx, coach.email),
            studentActor: await signIn(ctx, student.email),
            outsiderActor: await signIn(ctx, outsider.email),
        }
    }

    const plans = (workspaceId: string) => `/workspaces/${workspaceId}/me/study-plans`
    const templates = (workspaceId: string) => `/workspaces/${workspaceId}/plan-templates`

    const createPlan = async (
        workspaceId: string,
        actor: Actor,
        title: string,
        items: Array<{ videoId: string; startSec: number; nextPlanId?: string }>,
    ): Promise<string> => {
        const res = await ctx
            .http()
            .post(plans(workspaceId))
            .set(...actor.auth)
            .send({ title })
            .expect(200)
        for (const item of items) {
            await ctx
                .http()
                .post(`${plans(workspaceId)}/${res.body.id}/items`)
                .set(...actor.auth)
                .send({ title: `${title} ${item.startSec}`, ...item })
                .expect(200)
        }
        return res.body.id
    }

    it('publishes, hands out, updates in place, lets members take one and survives deletion', async () => {
        const c = await setup()
        const w = c.workspace.id

        // The coach's own plans: «Гард» leads to «Выходы» and has it as the
        // «Если это делают со мной» plan.
        const escapes = await createPlan(w, c.coachActor, 'Выходы', [
            { videoId: c.v2.id, startSec: 5 },
        ])
        const guard = await createPlan(w, c.coachActor, 'Гард', [
            { videoId: c.v1.id, startSec: 10 },
            { videoId: c.v2.id, startSec: 20, nextPlanId: escapes },
        ])
        await ctx
            .http()
            .patch(`${plans(w)}/${guard}`)
            .set(...c.coachActor.auth)
            .send({ counterPlanId: escapes })
            .expect(200)

        // A member may neither publish nor hand out.
        await ctx
            .http()
            .post(`${templates(w)}/from-plan/${guard}`)
            .set(...c.studentActor.auth)
            .send({})
            .expect(403)

        const tEscapes = await ctx
            .http()
            .post(`${templates(w)}/from-plan/${escapes}`)
            .set(...c.coachActor.auth)
            .send({ category: 'Защита' })
            .expect(200)
        expect(tEscapes.body.created).toBe(true)
        const tGuard = await ctx
            .http()
            .post(`${templates(w)}/from-plan/${guard}`)
            .set(...c.coachActor.auth)
            .send({ category: 'Гард' })
            .expect(200)
        const T_ESC = tEscapes.body.template.id as string
        const T_GUARD = tGuard.body.template.id as string
        expect(tGuard.body.template).toMatchObject({
            title: 'Гард',
            category: 'Гард',
            counterTemplate: { id: T_ESC, title: 'Выходы' },
        })
        expect(
            tGuard.body.template.items.map((i: { nextTemplate: { id: string } | null }) => i.nextTemplate?.id ?? null),
        ).toEqual([null, T_ESC])
        // The plan now offers «Обновить шаблон».
        const coachPlan = await ctx
            .http()
            .get(`${plans(w)}/${guard}`)
            .set(...c.coachActor.auth)
            .expect(200)
        expect(coachPlan.body.publishedTemplateId).toBe(T_GUARD)

        await ctx
            .http()
            .post(`${templates(w)}/assign`)
            .set(...c.studentActor.auth)
            .send({ templateIds: [T_GUARD], userIds: [c.outsider.id] })
            .expect(403)
        // A coach hands out only within their own groups.
        await ctx
            .http()
            .post(`${templates(w)}/assign`)
            .set(...c.coachActor.auth)
            .send({ templateIds: [T_GUARD], userIds: [c.outsider.id] })
            .expect(403)

        const assigned = await ctx
            .http()
            .post(`${templates(w)}/assign`)
            .set(...c.coachActor.auth)
            .send({ templateIds: [T_GUARD, T_ESC], userIds: [c.student.id], groupIds: [c.group.id] })
            .expect(200)
        expect(assigned.body).toEqual({ members: 2, created: 4, updated: 0 })

        const copies = async (userId: string) =>
            ctx.prisma.studyPlan.findMany({
                where: { userId, workspaceId: w },
                include: { items: { orderBy: { position: 'asc' } } },
            })
        for (const userId of [c.student.id, c.newcomer.id]) {
            const mine = await copies(userId)
            const a = mine.find((p) => p.templateId === T_GUARD)!
            const b = mine.find((p) => p.templateId === T_ESC)!
            expect(mine).toHaveLength(2)
            expect(a.counterPlanId).toBe(b.id)
            expect(a.items.map((i) => [i.startSec, i.nextPlanId])).toEqual([
                [10, null],
                [20, b.id],
            ])
            const inbox = await ctx.prisma.notification.findMany({
                where: { userId, metadata: { path: ['kind'], equals: 'studyPlan.assigned' } },
            })
            expect(inbox.length).toBeGreaterThan(0)
            expect(inbox[0].metadata).toMatchObject({ planId: a.id, workspaceId: w })
        }

        // The student marks a moment, the coach reworks the plan and hands it
        // out again: the same copy, new items, the mark kept.
        const studentGuard = (await copies(c.student.id)).find((p) => p.templateId === T_GUARD)!
        await ctx
            .http()
            .patch(`${plans(w)}/${studentGuard.id}/items/${studentGuard.items[0].id}`)
            .set(...c.studentActor.auth)
            .send({ practiced: true })
            .expect(200)
        await ctx
            .http()
            .post(`${plans(w)}/${guard}/items`)
            .set(...c.coachActor.auth)
            .send({ videoId: c.v1.id, startSec: 30, title: 'Новое' })
            .expect(200)
        const republished = await ctx
            .http()
            .post(`${templates(w)}/from-plan/${guard}`)
            .set(...c.coachActor.auth)
            .send({})
            .expect(200)
        expect(republished.body).toMatchObject({ created: false, template: { id: T_GUARD, category: 'Гард' } })
        const again = await ctx
            .http()
            .post(`${templates(w)}/assign`)
            .set(...c.ownerActor.auth)
            .send({ templateIds: [T_GUARD], userIds: [c.student.id] })
            .expect(200)
        expect(again.body).toEqual({ members: 1, created: 0, updated: 1 })
        const reworked = (await copies(c.student.id)).find((p) => p.templateId === T_GUARD)!
        expect(reworked.id).toBe(studentGuard.id)
        expect(reworked.items.map((i) => [i.startSec, i.practicedAt !== null])).toEqual([
            [10, true],
            [20, false],
            [30, false],
        ])

        // Someone outside the group takes «Гард» from «Планы клуба» himself;
        // his earlier copy of «Выходы» (from the owner) is linked to at once.
        await ctx
            .http()
            .post(`${templates(w)}/assign`)
            .set(...c.ownerActor.auth)
            .send({ templateIds: [T_ESC], userIds: [c.outsider.id] })
            .expect(200)
        const list = await ctx
            .http()
            .get(templates(w))
            .set(...c.outsiderActor.auth)
            .expect(200)
        expect(list.body.canManage).toBe(false)
        expect(list.body.items.map((t: { id: string; myPlanId: string | null }) => [t.id, t.myPlanId !== null])).toEqual([
            [T_ESC, true],
            [T_GUARD, false],
        ])
        const taken = await ctx
            .http()
            .post(`${templates(w)}/${T_GUARD}/add-to-my-plans`)
            .set(...c.outsiderActor.auth)
            .expect(200)
        const outsiderEsc = (await copies(c.outsider.id)).find((p) => p.templateId === T_ESC)!
        expect(taken.body).toMatchObject({
            title: 'Гард',
            templateId: T_GUARD,
            counterPlan: { id: outsiderEsc.id },
        })
        await ctx
            .http()
            .post(`${templates(w)}/${T_GUARD}/add-to-my-plans`)
            .set(...c.outsiderActor.auth)
            .expect(200)
        expect(await copies(c.outsider.id)).toHaveLength(2)

        // A member can't delete it; the coach can, and every copy stays.
        await ctx.http().delete(`${templates(w)}/${T_GUARD}`).set(...c.studentActor.auth).expect(403)
        await ctx.http().delete(`${templates(w)}/${T_GUARD}`).set(...c.coachActor.auth).expect(200)
        const left = await ctx.prisma.studyPlan.findMany({
            where: { workspaceId: w, title: 'Гард' },
            select: { userId: true, templateId: true },
        })
        // The coach's source plan and the copies of three members.
        expect(left).toHaveLength(4)
        expect(left.every((p) => p.templateId === null)).toBe(true)
        expect(await ctx.prisma.studyPlanTemplateItem.count({ where: { templateId: T_GUARD } })).toBe(0)

        // A deleted video takes its moments out of templates, like out of plans.
        await ctx.prisma.video.delete({ where: { id: c.v2.id } })
        expect(await ctx.prisma.studyPlanTemplateItem.count({ where: { templateId: T_ESC } })).toBe(0)
        expect(await ctx.prisma.studyPlanTemplate.count({ where: { id: T_ESC } })).toBe(1)

        // The club goes with its templates and every plan in it.
        await ctx.prisma.workspace.delete({ where: { id: w } })
        expect(await ctx.prisma.studyPlanTemplate.count()).toBe(0)
        expect(await ctx.prisma.studyPlan.count()).toBe(0)
    })

    it('carries a «Связка» through publishing and copying; deleting its step clears it', async () => {
        const c = await setup()
        const w = c.workspace.id
        const other = await createPlan(w, c.coachActor, 'Другой', [{ videoId: c.v1.id, startSec: 1 }])
        const guard = await createPlan(w, c.coachActor, 'Гард', [
            { videoId: c.v1.id, startSec: 10 },
            { videoId: c.v2.id, startSec: 20 },
        ])
        const read = async (planId: string, actor: Actor) =>
            (await ctx.http().get(`${plans(w)}/${planId}`).set(...actor.auth).expect(200)).body
                .items as Array<{ id: string; comboItemId: string | null; comboReaction: string | null }>
        const [a, b] = await read(guard, c.coachActor)
        const [elsewhere] = await read(other, c.coachActor)
        const patch = (itemId: string, body: object) =>
            ctx.http().patch(`${plans(w)}/${guard}/items/${itemId}`).set(...c.coachActor.auth).send(body)

        await patch(a.id, { comboItemId: a.id }).expect(400)
        await patch(a.id, { comboItemId: elsewhere.id }).expect(400)
        await patch(a.id, { comboItemId: b.id, comboReaction: 'Встаёт' }).expect(200)

        const published = await ctx
            .http()
            .post(`${templates(w)}/from-plan/${guard}`)
            .set(...c.coachActor.auth)
            .send({})
            .expect(200)
        const tItems = published.body.template.items
        expect(tItems[0]).toMatchObject({ comboItemId: tItems[1].id, comboReaction: 'Встаёт' })

        const copy = await ctx
            .http()
            .post(`${templates(w)}/${published.body.template.id}/add-to-my-plans`)
            .set(...c.studentActor.auth)
            .expect(200)
        expect(copy.body.items[0]).toMatchObject({
            comboItemId: copy.body.items[1].id,
            comboReaction: 'Встаёт',
        })

        // The database clears a follow-up whose step is deleted.
        await ctx
            .http()
            .delete(`${plans(w)}/${guard}/items/${b.id}`)
            .set(...c.coachActor.auth)
            .expect(200)
        expect((await read(guard, c.coachActor))[0].comboItemId).toBeNull()
    })
})
