import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    GetJournalSummaryFeature,
    GetJournalSummaryFeatureResponse,
} from './get-journal-summary.feature'
import type { JournalCheckResult } from './schemas'
import { splitCore, summarizeGames, summarizeJournal } from './training-journal-utils'

const DAY_MS = 24 * 60 * 60 * 1000

@Feature(GetJournalSummaryFeature)
export class GetJournalSummaryHandler
    implements
        IFeatureHandler<GetJournalSummaryFeature, GetJournalSummaryFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(f: GetJournalSummaryFeature): Promise<GetJournalSummaryFeatureResponse> {
        const days = f.payload.days ?? 7
        // Training days are UTC dates (entryDate): today and the days before;
        // a note dated ahead (entryDate is free) stays out.
        const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`)
        const since = new Date(today.getTime() - (days - 1) * DAY_MS)
        const tomorrow = new Date(today.getTime() + DAY_MS)
        const scope = { workspaceId: f.workspaceId, userId: f.userId }
        const window = { gte: since, lt: tomorrow }
        const [rows, check, focused, games] = await Promise.all([
            this.prisma.trainingJournalEntry.findMany({
                where: { ...scope, entryDate: window },
                orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
                select: {
                    id: true,
                    body: true,
                    kind: true,
                    planId: true,
                    checkResult: true,
                    plan: { select: { title: true, isCore: true } },
                },
            }),
            this.prisma.trainingJournalEntry.findFirst({
                where: { ...scope, checkedAt: { gte: since } },
                orderBy: [{ checkedAt: 'desc' }, { id: 'asc' }],
                select: { id: true, checkResult: true, checkedAt: true },
            }),
            // Notes made a focus in the window (whenever written).
            this.prisma.trainingJournalEntry.findMany({
                where: { ...scope, focusedAt: { gte: since } },
                select: { plan: { select: { isCore: true } } },
            }),
            // «Специфики» written in the window or played (checked) in it.
            this.prisma.trainingJournalEntry.findMany({
                where: {
                    ...scope,
                    kind: 'game',
                    OR: [
                        { entryDate: window },
                        { checks: { some: { checkedAt: { gte: since } } } },
                    ],
                },
                select: {
                    id: true,
                    body: true,
                    createdAt: true,
                    plan: { select: { title: true } },
                    checks: {
                        orderBy: [{ checkedAt: 'desc' }, { id: 'asc' }],
                        select: { checkedAt: true, wins: true, rounds: true },
                    },
                },
            }),
        ])
        const summary = summarizeJournal(
            rows.map((r) => ({
                id: r.id,
                body: r.body,
                kind: r.kind,
                planId: r.planId,
                planTitle: r.plan?.title ?? null,
                checkResult: r.checkResult,
            })),
            check?.checkedAt && check.checkResult
                ? {
                      entryId: check.id,
                      result: check.checkResult as JournalCheckResult,
                      checkedAt: check.checkedAt.toISOString(),
                  }
                : null,
        )
        return {
            days,
            ...summary,
            ...splitCore(
                rows.map((r) => ({ planIsCore: r.plan?.isCore ?? false })),
                focused.map((r) => ({ planIsCore: r.plan?.isCore ?? false })),
            ),
            games: summarizeGames(
                games.map((g) => ({
                    id: g.id,
                    body: g.body,
                    planTitle: g.plan?.title ?? null,
                    createdAt: g.createdAt,
                    checks: g.checks,
                })),
            ),
        }
    }
}
