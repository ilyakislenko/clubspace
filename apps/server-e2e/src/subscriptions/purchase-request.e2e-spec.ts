import { signIn } from '../support/actors'
import { addMember, createPlan, createWorkspace } from '../support/fixtures'
import { createTestApp, resetDatabase, TestApp } from '../support/test-app'

// A member of a club without online payments asks to buy a tariff; a coach
// approves, which sells it as a paid cash abonement. Against real Postgres:
// the unique pending slot and the claim-then-sell race between two approvals
// cannot be proven with a jest.fn().
describe('purchase requests', () => {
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

    const setup = async () => {
        const { workspace, owner } = await createWorkspace(ctx)
        const { user: memberUser } = await addMember(ctx, {
            workspaceId: workspace.id,
        })
        const plan = await createPlan(ctx, {
            workspaceId: workspace.id,
            name: 'Безлимит 30 дней',
            price: 5500,
            classCount: null,
            durationDays: 30,
        })
        // «Можно купить в приложении»; no payment provider is connected.
        await ctx.prisma.plan.update({
            where: { id: plan.id },
            data: { purchasableOnline: true },
        })
        const ownerActor = await signIn(ctx, owner.email)
        const memberActor = await signIn(ctx, memberUser.email)
        return { workspace, plan, ownerActor, memberActor, memberUser }
    }

    const mine = (workspaceId: string) =>
        `/workspaces/${workspaceId}/me/purchase-requests`

    const options = async (workspaceId: string, auth: [string, string]) =>
        (await ctx.http().get(mine(workspaceId)).set(...auth).expect(200)).body

    const ask = (workspaceId: string, auth: [string, string], planId: string) =>
        ctx
            .http()
            .post(mine(workspaceId))
            .set(...auth)
            .send({ planId, comment: 'Приду в среду' })

    const decide = (
        workspaceId: string,
        auth: [string, string],
        requestId: string,
        action: 'approve' | 'decline',
        body: Record<string, unknown> = {},
    ) =>
        ctx
            .http()
            .post(`/workspaces/${workspaceId}/purchase-requests/${requestId}/${action}`)
            .set(...auth)
            .send(body)

    it('offers the tariff, keeps one pending request, shows it to the member and the owner', async () => {
        const { workspace, plan, ownerActor, memberActor } = await setup()

        const before = await options(workspace.id, memberActor.auth)
        expect(before.available).toBe(true)
        expect(before.plans).toEqual([
            expect.objectContaining({ id: plan.id, price: 5500, blockedReason: null }),
        ])
        expect(before.request).toBeNull()

        const created = await ask(workspace.id, memberActor.auth, plan.id)
        expect(created.status).toBe(201)
        expect(created.body).toMatchObject({
            status: 'PENDING',
            planName: 'Безлимит 30 дней',
            comment: 'Приду в среду',
        })
        expect((await ask(workspace.id, memberActor.auth, plan.id)).status).toBe(409)

        const after = await options(workspace.id, memberActor.auth)
        expect(after.request).toMatchObject({ id: created.body.id, status: 'PENDING' })

        const queue = await ctx
            .http()
            .get(`/workspaces/${workspace.id}/purchase-requests`)
            .set(...ownerActor.auth)
            .expect(200)
        expect(queue.body.data).toHaveLength(1)
        expect(queue.body.data[0]).toMatchObject({ id: created.body.id })

        const inbox = await ctx
            .http()
            .get(`/workspaces/${workspace.id}/requests`)
            .set(...ownerActor.auth)
            .expect(200)
        expect(inbox.body.counts.purchase).toBe(1)
        expect(inbox.body.data.find((r: { kind: string }) => r.kind === 'purchase')).toMatchObject({
            requestId: created.body.id,
            purchase: { planId: plan.id, price: 5500 },
        })
    })

    it('a tariff the club does not sell in the app cannot be asked for', async () => {
        const { workspace, memberActor } = await setup()
        const hidden = await createPlan(ctx, { workspaceId: workspace.id })
        const res = await ask(workspace.id, memberActor.auth, hidden.id)
        expect(res.status).toBe(404)
    })

    it('two parallel approvals sell exactly one paid cash abonement', async () => {
        const { workspace, plan, ownerActor, memberActor, memberUser } = await setup()
        const created = await ask(workspace.id, memberActor.auth, plan.id)

        const results = await Promise.all([
            decide(workspace.id, ownerActor.auth, created.body.id, 'approve'),
            decide(workspace.id, ownerActor.auth, created.body.id, 'approve'),
        ])
        expect(results.map((r) => r.status).sort()).toEqual([201, 409])

        const subs = await ctx.prisma.subscription.findMany({
            where: { workspaceId: workspace.id, userId: memberUser.id },
        })
        expect(subs).toHaveLength(1)
        expect(subs[0]).toMatchObject({
            planId: plan.id,
            isPaid: true,
            paymentMethod: 'CASH',
            amountPaid: 5500,
            source: 'MANUAL',
        })
        const request = await ctx.prisma.subscriptionPurchaseRequest.findUniqueOrThrow({
            where: { id: created.body.id },
        })
        expect(request).toMatchObject({
            status: 'APPROVED',
            subscriptionId: subs[0].id,
            pendingUserId: null,
        })
        const member = await ctx.prisma.workspaceMember.findFirstOrThrow({
            where: { workspaceId: workspace.id, userId: memberUser.id },
        })
        expect(member.accessUntil).not.toBeNull()

        // Decided: the member's block no longer shows it.
        expect((await options(workspace.id, memberActor.auth)).request).toBeNull()
    })

    it('the member cannot approve their own request', async () => {
        const { workspace, plan, memberActor } = await setup()
        const created = await ask(workspace.id, memberActor.auth, plan.id)
        const forbidden = await decide(workspace.id, memberActor.auth, created.body.id, 'approve')
        expect(forbidden.status).toBe(403)
        expect(await ctx.prisma.subscription.count()).toBe(0)
    })

    it('a declined request shows the comment and the member can ask again', async () => {
        const { workspace, plan, ownerActor, memberActor } = await setup()
        const created = await ask(workspace.id, memberActor.auth, plan.id)

        await decide(workspace.id, ownerActor.auth, created.body.id, 'decline', {
            comment: 'Сначала зайдите в клуб',
        }).expect(201)

        const state = await options(workspace.id, memberActor.auth)
        expect(state.request).toMatchObject({
            status: 'DECLINED',
            decisionComment: 'Сначала зайдите в клуб',
        })
        expect(await ctx.prisma.subscription.count()).toBe(0)
        expect((await ask(workspace.id, memberActor.auth, plan.id)).status).toBe(201)
    })

    it('a cancelled request frees the slot', async () => {
        const { workspace, plan, memberActor } = await setup()
        const created = await ask(workspace.id, memberActor.auth, plan.id)

        await ctx
            .http()
            .post(`${mine(workspace.id)}/${created.body.id}/cancel`)
            .set(...memberActor.auth)
            .expect(201)

        expect((await ask(workspace.id, memberActor.auth, plan.id)).status).toBe(201)
    })
})
