import { MailerService } from '@nestjs-modules/mailer'
import { getQueueToken, WorkerHost } from '@nestjs/bullmq'
import type { INestApplication } from '@nestjs/common'
import { DiscoveryService } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import { ThrottlerStorage } from '@nestjs/throttler'
import type { Queue } from 'bullmq'
import type Redis from 'ioredis'
// Default import, not `import * as`: supertest's export is the callable itself,
// and under swc's commonjs output a namespace import hands back the module
// object rather than the function.
import request from 'supertest'
import { setTimeout as sleep } from 'timers/promises'

import { AppModule } from '../../../server/src/app/app.module'
import { BootstrapSeedService } from '../../../server/src/app/bootstrap-seed.service'
import { ExpoPushClient } from '../../../server/src/domains/notifications/services/expo-push.client'
import { PaymentGatewayClient } from '../../../server/src/domains/payments/payment-gateway.client'
import { SCHEDULER_PROCESSORS } from '../../../server/src/domains/scheduler/scheduler.processors'
import { BillingLifecycleProcessor } from '../../../server/src/domains/billing/billing-lifecycle.processor'
import { PlatformAutopayProcessor } from '../../../server/src/domains/billing/platform-autopay.processor'
import { MemberAutopayProcessor } from '../../../server/src/domains/autopay/member-autopay.processor'
import { PrismaService } from '../../../server/src/infrastructure/prisma'
import { REDIS_CLIENT } from '../../../server/src/infrastructure/redis/redis.constants'
import { THROTTLE_KEY_PREFIX } from '../../../server/src/infrastructure/redis/redis-throttler.storage'

// A captured outgoing email. The suite reads OTP codes out of these instead of
// stubbing the auth handler, so a spec that signs a user in has proved the
// whole chain: code issued → event published → notification feature → template
// rendered → mail handed to the transport. That chain broke once already and
// surfaced only as a log line after a human failed to log in.
export type SentMail = {
    to: string
    subject: string
    html: string
    // Extra headers (List-Unsubscribe on a club message e-mail).
    headers?: Record<string, string>
}

/**
 * Six-digit runs in the email body that could be the OTP.
 *
 * Excludes anything glued to a `#` (CSS hex colours — the code template's own
 * span used to be `color:#204087`) or sitting inside a longer word/number.
 */
export const findOtpCodes = (html: string): string[] =>
    // De-duplicated: the subject ("Код для входа: 123456") is also rendered
    // into the document's <title>, so the same code legitimately appears twice.
    Array.from(
        new Set(
            Array.from(
                html.matchAll(/(?<![#\w\d])(\d{6})(?![\w\d])/g),
                (m) => m[1],
            ),
        ),
    )

export class MailBox {
    readonly sent: SentMail[] = []

    /**
     * What verifyAllTransporters reports. Flip it to false to simulate a
     * misconfigured or unreachable SMTP host without stopping a container.
     *
     * Note it returns false rather than throwing — that is the real
     * nodemailer contract, and a readiness check that only caught a thrown
     * error reported a dead mail server as healthy.
     */
    transportHealthy = true

    clear() {
        this.sent.length = 0
        this.transportHealthy = true
    }

    /** Emails go out from the BullMQ `email` worker, so the POST that
     *  triggers one returns before the mail exists. Poll rather than sleep. */
    async waitFor(
        predicate: (mail: SentMail) => boolean,
        timeoutMs = 5000,
    ): Promise<SentMail> {
        const deadline = Date.now() + timeoutMs
        for (;;) {
            const found = this.sent.find(predicate)
            if (found) return found
            if (Date.now() > deadline) {
                throw new Error(
                    `No matching email within ${timeoutMs}ms. Captured ` +
                        `${this.sent.length}: ` +
                        JSON.stringify(
                            this.sent.map((m) => ({
                                to: m.to,
                                subject: m.subject,
                            })),
                        ),
                )
            }
            await new Promise((resolve) => setTimeout(resolve, 25))
        }
    }

    async waitForCodeTo(email: string, timeoutMs = 5000): Promise<string> {
        const mail = await this.waitFor(
            (m) => m.to === email && findOtpCodes(m.html).length > 0,
            timeoutMs,
        )
        const codes = findOtpCodes(mail.html)
        // Exactly one, or refuse to guess. The first version of this helper
        // took the first 6-digit run in the document and happily returned
        // 204087 — the hex colour on the code's own <span>. Every sign-in
        // failed with "Неверный код" and the template looked innocent.
        if (codes.length !== 1) {
            throw new Error(
                `Expected exactly one 6-digit code in the email to ${email}, ` +
                    `found ${codes.length}: ${codes.join(', ')}. If the ` +
                    `template gained another number, teach findOtpCodes about ` +
                    `it rather than picking one at random.`,
            )
        }
        return codes[0]
    }
}

export type TestApp = {
    app: INestApplication
    prisma: PrismaService
    mail: MailBox
    /** supertest agent bound to the in-process server. */
    http: () => request.Agent
    seed: BootstrapSeedService
    close: () => Promise<void>
}

export type TestAppOptions = {
    /**
     * Leave the real ThrottlerGuard in place. Off by default.
     *
     * The limits are per client IP and every request in the suite arrives from
     * the same loopback address, so with it on the eighth spec in a file
     * starts returning 429 and the failure moves as tests are reordered — a
     * suite that fails for reasons unrelated to what it asserts. Rate limiting
     * is real behaviour and is covered on its own in throttling.e2e-spec.ts,
     * which boots an app with this switched on.
     */
    rateLimiting?: boolean
    /**
     * Stands in for YooKassa / Stripe. The payment specs pass a fake that
     * records the requests and answers like the provider; nothing else in the
     * suite reaches a payment provider, so the real client stays by default.
     */
    paymentGateway?: Partial<PaymentGatewayClient>
}

/**
 * Boots the real AppModule against the real test database.
 *
 * Only two things are replaced, and only because they reach outside the
 * machine: the mail transport (captured so specs can read codes) and the Expo
 * push API. Guards, the Zod validation pipe, the serializer interceptor and the
 * global error filter are all the production ones — which is the point. A
 * controller unit test passed while /readyz returned the right status with the
 * wrong body, because the global filter rewrote it; only a test that goes
 * through the real filter can see that.
 */
export const createTestApp = async (
    options: TestAppOptions = {},
): Promise<TestApp> => {
    const mail = new MailBox()

    let builder = Test.createTestingModule({
        imports: [AppModule],
    })
        .overrideProvider(MailerService)
        .useValue({
            sendMail: async (opts: {
                to: string
                subject: string
                html: string
                headers?: Record<string, string>
            }) => {
                mail.sent.push({
                    to: opts.to,
                    subject: opts.subject,
                    html: opts.html ?? '',
                    headers: opts.headers,
                })
                return { messageId: `e2e-${mail.sent.length}` }
            },
            verifyAllTransporters: async () => mail.transportHealthy,
        })

    // The scheduler jobs are repeatable BullMQ jobs (reminders every minute,
    // per-club daily passes, the nightly purge) that write to the same
    // database the assertions read, and push mail into the same MailBox they
    // inspect. A ~30s suite therefore had a run land inside it roughly every
    // other time, which is what an intermittently failing sign-in spec turned
    // out to be. Background work under a test suite is nondeterminism by
    // construction.
    //
    // Overriding the providers means no @Processor worker is created, so the
    // delayed entries BullMQ has already persisted are never executed either.
    // The e-mail and push queues stay real: they deliver what a request asked
    // for, and the OTP specs prove that chain end to end.
    for (const processor of SCHEDULER_PROCESSORS) {
        builder = builder.overrideProvider(processor).useValue({
            onModuleInit: async () => undefined,
            process: async () => undefined,
        })
    }

    // Push goes to Expo's servers; accept every message without the network.
    builder = builder.overrideProvider(ExpoPushClient).useValue({
        send: async (messages: unknown[]) =>
            messages.map((_, i) => ({ status: 'ok', id: `e2e-ticket-${i}` })),
        getReceipts: async () => ({}),
    })
    // Same for the daily billing pass (trial → past due → suspended) and the
    // hourly autopay passes (the platform's and the members'): specs drive
    // billing state through the console, or call BillingLifecycleService /
    // PlatformAutopayService / MemberAutopayService with a chosen `now` —
    // never a timer.
    for (const processor of [
        BillingLifecycleProcessor,
        PlatformAutopayProcessor,
        MemberAutopayProcessor,
    ]) {
        builder = builder.overrideProvider(processor).useValue({
            onModuleInit: async () => undefined,
            process: async () => undefined,
        })
    }

    if (options.paymentGateway) {
        builder = builder
            .overrideProvider(PaymentGatewayClient)
            .useValue(options.paymentGateway)
    }

    if (!options.rateLimiting) {
        // Swap the counter store, not the guard. ThrottlerGuard, the @Throttle
        // decorators and the whole request path still run for real — the
        // counter simply never reaches its limit. Two things that did not work:
        // clearing the real storage between tests (it schedules cleanup timers
        // and reading a key we deleted throws "Cannot destructure property
        // 'totalHits' of undefined" in an unrelated spec), and overriding
        // APP_GUARD (Nest treats it as a multi-provider and kept the original).
        builder = builder.overrideProvider(ThrottlerStorage).useValue({
            increment: async () => ({
                totalHits: 1,
                timeToExpire: 60,
                isBlocked: false,
                timeToBlockExpire: 0,
            }),
        })
    }

    const moduleRef = await builder.compile()

    // rawBody as in main.ts: the payment webhooks verify signatures over it.
    const app = moduleRef.createNestApplication({ rawBody: true })

    // Nothing is registered by hand here. The validation pipe, the Zod
    // serializer, the throttler guard and the error filter are all APP_*
    // providers inside AppModule, so importing the module brings the real ones
    // along — registering them again would double-apply them and stop the
    // suite from resembling production. The only globals main.ts adds on top
    // are CORS, `trust proxy` (rate-limit bucketing) and the Scalar docs page,
    // none of which change handler behaviour.
    await app.init()
    // Listen once: handed a server that is not listening, supertest opens and
    // closes a fresh ephemeral one per request, and Node's keep-alive agent
    // can later hand out a pooled socket to one already closed ("socket hang
    // up" in a random spec). app.close() closes this server.
    await app.listen(0, '127.0.0.1')

    const prisma = app.get(PrismaService)
    const seed = app.get(BootstrapSeedService)

    return {
        app,
        prisma,
        mail,
        http: () => request(app.getHttpServer()),
        seed,
        close: async () => {
            await closeWorkers(app)
            await app.close()
        },
    }
}

// BullMQ workers (email, push, video-ready, …) are closed by @nestjs/bullmq in
// onApplicationShutdown with a graceful `worker.close()`, which waits for the
// worker's blocking Redis call to come back and intermittently ran past the 30s
// hook timeout — the suite then reported a teardown failure in whichever file
// happened to close last. So the workers are force-closed first and the later
// graceful close returns at once.
//
// A force-close abandons a job its processor is still running, though: the
// push delivery for a notification the spec's last request wrote (a freeze or
// purchase request) was still looking up the recipient's devices after
// app.close() had disconnected Prisma, reconnected it, and left a pool that
// dialled Postgres after jest tore the file down («Cannot read properties of
// undefined (reading 'Socket')», reported against whichever spec ran next). So
// each queue is first let run dry — nothing waiting or active — and only then
// is its worker force-closed.
const closeWorkers = async (app: INestApplication) => {
    const discovery = app.get(DiscoveryService, { strict: false })
    const hosts = discovery
        .getProviders()
        .map((wrapper) => wrapper.instance)
        .filter((instance): instance is WorkerHost => instance instanceof WorkerHost)
    await Promise.all(
        hosts.map(async (host) => {
            // The getter throws for a host whose worker never registered.
            let worker: WorkerHost['worker']
            try {
                worker = host.worker
            } catch {
                return
            }
            await whenQueueIdle(app, worker.name)
            await worker.close(true)
        }),
    )
}

// Jobs a spec's requests enqueued finish within a few hundred milliseconds;
// the bound only keeps a stuck job from hanging the hook.
const QUEUE_IDLE_TIMEOUT_MS = 10_000

const whenQueueIdle = async (app: INestApplication, name: string) => {
    const queue = app.get<Queue>(getQueueToken(name), { strict: false })
    const deadline = Date.now() + QUEUE_IDLE_TIMEOUT_MS
    while (Date.now() < deadline) {
        const counts = await queue.getJobCounts('waiting', 'active', 'prioritized')
        if (counts.waiting + counts.active + counts.prioritized === 0) return
        await sleep(50)
    }
}

// Tables the seed owns. Truncating them and re-seeding on every test would
// cost more than it buys — they're reference data (roles, email templates, TFA
// config) that no spec mutates.
const SEED_OWNED_TABLES = new Set(['Role', 'EmailTemplate', 'Tfa', '_prisma_migrations'])

/**
 * Empties every table a test could have written to, so specs can assume an
 * empty world without depending on execution order. CASCADE handles the FK
 * graph; RESTART IDENTITY resets sequences so autoincrement ids don't drift
 * across a run.
 *
 * Deliberately does NOT wait for background work to settle first. That was
 * tried: the email listener writes a delivery result after the request has
 * answered, and truncating mid-flight used to blow up with P2025. The fix
 * belongs in the listener, not here — updateNotificationStatus now uses
 * updateMany, so recording the outcome of a notification that no longer exists
 * is a no-op. A wait here would also have to guess which pending rows are
 * genuinely in flight, and rows can legitimately sit without a delivery result
 * forever (a notification whose send was skipped), so the guess is wrong.
 *
 * A background writer (queued e-mail/push delivery, after-commit check-in
 * follow-ups) can still hold a row lock when TRUNCATE asks for its ACCESS
 * EXCLUSIVE locks, and Postgres resolves that as a deadlock by killing the
 * TRUNCATE. Those writers are short and idempotent, so the reset simply
 * retries.
 */
export const resetDatabase = async (prisma: PrismaService) => {
    const rows = await prisma.$queryRaw<Array<{ tablename: string }>>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    `
    const targets = rows
        .map((r) => r.tablename)
        .filter((name) => !SEED_OWNED_TABLES.has(name))
        .map((name) => `"public"."${name}"`)

    if (targets.length === 0) return
    const statement = `TRUNCATE TABLE ${targets.join(', ')} RESTART IDENTITY CASCADE`
    for (let attempt = 1; ; attempt++) {
        try {
            await prisma.$executeRawUnsafe(statement)
            return
        } catch (error) {
            // Prisma wraps the driver error; SQLSTATE 40P01 is "deadlock_detected".
            const deadlock = error instanceof Error && /40P01|deadlock detected/i.test(error.message)
            if (attempt >= TRUNCATE_ATTEMPTS || !deadlock) throw error
            await sleep(100 * attempt)
        }
    }
}

const TRUNCATE_ATTEMPTS = 5

/**
 * Rate-limit counters live in Redis and outlive an app instance, so a suite
 * that boots with `rateLimiting: true` starts from an empty bucket only after
 * this runs.
 */
export const resetRateLimits = async (ctx: TestApp) => {
    const redis = ctx.app.get<Redis>(REDIS_CLIENT)
    const keys = await redis.keys(`${THROTTLE_KEY_PREFIX}*`)
    if (keys.length > 0) await redis.del(...keys)
}
