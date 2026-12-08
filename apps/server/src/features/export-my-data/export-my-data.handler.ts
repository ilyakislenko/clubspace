import { Feature, IFeatureHandler } from '@shelfjs/features'

import { AuditService } from '../../domains/audit/services/audit.service'
import { PrismaService } from '../../infrastructure/prisma'
import { NotFoundError } from '../../shared/errors/shared.errors'
import {
    afterCursor,
    collectPages,
    isoDate,
    isoOrNull,
} from './export-my-data-utils'
import {
    ExportMyDataFeature,
    ExportMyDataFeatureResponse,
} from './export-my-data.feature'

const CLUB = { select: { id: true, name: true } } as const
const VIDEO = { select: { id: true, title: true } } as const

// Self-service copy of everything the platform keeps about the caller
// (152-ФЗ ст. 14, GDPR art. 15/20), across every club they belong to. Only
// the caller's own rows; staff-internal notes about them are not included.
@Feature(ExportMyDataFeature)
export class ExportMyDataHandler
    implements IFeatureHandler<ExportMyDataFeature, ExportMyDataFeatureResponse>
{
    constructor(
        private readonly prisma: PrismaService,
        private readonly audit: AuditService,
    ) {}

    async execute({
        userId,
    }: ExportMyDataFeature): Promise<ExportMyDataFeatureResponse> {
        const profile = await this.prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                email: true,
                phone: true,
                firstname: true,
                lastname: true,
                dateOfBirth: true,
                description: true,
                profilePhotoUrl: true,
                language: true,
                createdAt: true,
                lastSeenAt: true,
            },
        })
        if (!profile) {
            throw new NotFoundError({ message: 'Пользователь не найден' })
        }

        const [
            consents,
            memberships,
            attendance,
            subscriptions,
            payments,
            freezes,
            journal,
            ranks,
            videoNotes,
            bookmarks,
            studyPlans,
            videoReviews,
        ] = await Promise.all([
            collectPages((cursor, take) =>
                this.prisma.consentRecord.findMany({
                    where: { userId },
                    orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        kind: true,
                        version: true,
                        acceptedAt: true,
                        ip: true,
                        userAgent: true,
                        withdrawnAt: true,
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.workspaceMember.findMany({
                    where: { userId },
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        status: true,
                        accessUntil: true,
                        createdAt: true,
                        workspace: CLUB,
                        role: { select: { name: true } },
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.attendanceRecord.findMany({
                    where: { userId },
                    orderBy: [{ markedAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        markedAt: true,
                        isGuest: true,
                        workspace: CLUB,
                        session: { select: { title: true, startAt: true } },
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.subscription.findMany({
                    // Kept abonements of clubs they have left are theirs too.
                    where: { OR: [{ userId }, { workspaceMember: { userId } }] },
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        status: true,
                        startDate: true,
                        endDate: true,
                        classesTotal: true,
                        classesRemaining: true,
                        amountPaid: true,
                        currency: true,
                        isPaid: true,
                        paidAt: true,
                        createdAt: true,
                        workspace: CLUB,
                        plan: { select: { name: true } },
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.payment.findMany({
                    where: { userId },
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        planName: true,
                        provider: true,
                        status: true,
                        amount: true,
                        currency: true,
                        createdAt: true,
                        paidAt: true,
                        refundedAt: true,
                        workspace: CLUB,
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.subscriptionFreeze.findMany({
                    where: { userId },
                    orderBy: [{ fromDate: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        fromDate: true,
                        untilDate: true,
                        reason: true,
                        endedEarlyAt: true,
                        workspace: CLUB,
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.trainingJournalEntry.findMany({
                    where: { userId },
                    orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        entryDate: true,
                        body: true,
                        kind: true,
                        focusedAt: true,
                        checkedAt: true,
                        checkResult: true,
                        checkNote: true,
                        plan: { select: { title: true } },
                        planItem: { select: { title: true } },
                        gameStart: true,
                        gameMyGoal: true,
                        gameTheirGoal: true,
                        checks: {
                            orderBy: [{ checkedAt: 'asc' }, { id: 'asc' }],
                            select: {
                                checkedAt: true,
                                result: true,
                                wins: true,
                                rounds: true,
                                note: true,
                            },
                        },
                        createdAt: true,
                        workspace: CLUB,
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.rankPromotion.findMany({
                    where: { userId },
                    orderBy: [{ awardedAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        stripes: true,
                        note: true,
                        awardedAt: true,
                        workspace: CLUB,
                        ladder: { select: { name: true } },
                        level: { select: { name: true } },
                    },
                }),
            ),
            // Keyed by (user, video): the video id is the page cursor.
            collectPages(async (cursor, take) =>
                (
                    await this.prisma.videoNote.findMany({
                        where: { userId },
                        orderBy: { videoId: 'asc' },
                        take,
                        ...(cursor && {
                            cursor: { userId_videoId: { userId, videoId: cursor } },
                            skip: 1,
                        }),
                        select: {
                            videoId: true,
                            text: true,
                            updatedAt: true,
                            workspace: CLUB,
                            video: VIDEO,
                        },
                    })
                ).map((n) => ({ ...n, id: n.videoId })),
            ),
            collectPages((cursor, take) =>
                this.prisma.videoBookmark.findMany({
                    where: { userId },
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        positionSec: true,
                        endSec: true,
                        label: true,
                        note: true,
                        drawing: true,
                        createdAt: true,
                        updatedAt: true,
                        deletedAt: true,
                        workspace: CLUB,
                        video: VIDEO,
                        review: {
                            select: {
                                dueAt: true,
                                intervalDays: true,
                                ease: true,
                                reps: true,
                                lapses: true,
                                lastReviewedAt: true,
                            },
                        },
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.studyPlan.findMany({
                    where: { userId },
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        title: true,
                        description: true,
                        createdAt: true,
                        updatedAt: true,
                        counterPlan: { select: { title: true } },
                        workspace: CLUB,
                        // Bounded per plan (MAX_STUDY_PLAN_ITEMS).
                        items: {
                            orderBy: { position: 'asc' },
                            select: {
                                position: true,
                                startSec: true,
                                endSec: true,
                                title: true,
                                note: true,
                                branch: true,
                                nextPlan: { select: { title: true } },
                                practicedAt: true,
                                createdAt: true,
                                video: VIDEO,
                            },
                        },
                    },
                }),
            ),
            collectPages((cursor, take) =>
                this.prisma.reviewClip.findMany({
                    where: { ownerUserId: userId },
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    take,
                    ...afterCursor(cursor),
                    select: {
                        id: true,
                        status: true,
                        duration: true,
                        sizeBytes: true,
                        createdAt: true,
                        workspace: CLUB,
                        title: true,
                        // The member's own notes on a personal clip.
                        notes: {
                            where: { authorUserId: userId },
                            orderBy: [{ atSec: 'asc' }, { createdAt: 'asc' }],
                            select: {
                                atSec: true,
                                endSec: true,
                                text: true,
                                kind: true,
                                createdAt: true,
                                updatedAt: true,
                            },
                        },
                        request: {
                            select: {
                                title: true,
                                message: true,
                                status: true,
                                createdAt: true,
                                updatedAt: true,
                                comments: {
                                    orderBy: [{ atSec: 'asc' }, { createdAt: 'asc' }],
                                    select: {
                                        atSec: true,
                                        endSec: true,
                                        text: true,
                                        drawing: true,
                                        createdAt: true,
                                        updatedAt: true,
                                    },
                                },
                            },
                        },
                    },
                }),
            ),
        ])

        const sections = {
            consents,
            memberships,
            attendance,
            subscriptions,
            payments,
            freezes,
            journal,
            ranks,
            videoNotes,
            bookmarks,
            studyPlans,
            videoReviews,
        }
        const truncated = Object.entries(sections)
            .filter(([, section]) => section.truncated)
            .map(([name]) => name)

        await this.audit.record({
            action: 'me.export',
            targetType: 'member',
            targetId: userId,
            actorId: userId,
            workspaceId: null,
            metadata: Object.fromEntries(
                Object.entries(sections).map(([name, section]) => [
                    name,
                    section.rows.length,
                ]),
            ),
        })

        return {
            formatVersion: 1,
            generatedAt: new Date().toISOString(),
            profile: {
                id: profile.id,
                email: profile.email,
                phone: profile.phone,
                firstname: profile.firstname,
                lastname: profile.lastname,
                dateOfBirth: profile.dateOfBirth
                    ? isoDate(profile.dateOfBirth)
                    : null,
                description: profile.description,
                profilePhotoUrl: profile.profilePhotoUrl,
                language: profile.language,
                createdAt: profile.createdAt.toISOString(),
                lastSeenAt: profile.lastSeenAt.toISOString(),
            },
            consents: consents.rows.map((c) => ({
                kind: c.kind,
                version: c.version,
                acceptedAt: c.acceptedAt.toISOString(),
                ip: c.ip,
                userAgent: c.userAgent,
                withdrawnAt: isoOrNull(c.withdrawnAt),
            })),
            memberships: memberships.rows.map((m) => ({
                club: m.workspace,
                role: m.role.name,
                status: m.status,
                joinedAt: m.createdAt.toISOString(),
                accessUntil: isoOrNull(m.accessUntil),
            })),
            attendance: attendance.rows.map((a) => ({
                club: a.workspace,
                title: a.session.title,
                startAt: a.session.startAt.toISOString(),
                markedAt: a.markedAt.toISOString(),
                isGuest: a.isGuest === true,
            })),
            subscriptions: subscriptions.rows.map((s) => ({
                club: s.workspace,
                plan: s.plan.name,
                status: s.status,
                startDate: isoOrNull(s.startDate),
                endDate: isoOrNull(s.endDate),
                classesTotal: s.classesTotal,
                classesRemaining: s.classesRemaining,
                amountPaid: s.amountPaid,
                currency: s.currency,
                isPaid: s.isPaid,
                paidAt: isoOrNull(s.paidAt),
                createdAt: s.createdAt.toISOString(),
            })),
            payments: payments.rows.map((p) => ({
                club: p.workspace,
                plan: p.planName,
                provider: p.provider,
                status: p.status,
                amount: p.amount,
                currency: p.currency,
                createdAt: p.createdAt.toISOString(),
                paidAt: isoOrNull(p.paidAt),
                refundedAt: isoOrNull(p.refundedAt),
            })),
            freezes: freezes.rows.map((f) => ({
                club: f.workspace,
                fromDate: isoDate(f.fromDate),
                untilDate: isoDate(f.untilDate),
                reason: f.reason,
                endedEarlyAt: isoOrNull(f.endedEarlyAt),
            })),
            journal: journal.rows.map((j) => ({
                club: j.workspace,
                entryDate: isoDate(j.entryDate),
                body: j.body,
                kind: j.kind,
                planTitle: j.plan?.title ?? null,
                planItemTitle: j.planItem?.title ?? null,
                gameStart: j.gameStart,
                gameMyGoal: j.gameMyGoal,
                gameTheirGoal: j.gameTheirGoal,
                focusedAt: isoOrNull(j.focusedAt),
                checkedAt: isoOrNull(j.checkedAt),
                checkResult: j.checkResult,
                checkNote: j.checkNote,
                checks: j.checks.map((c) => ({ ...c, checkedAt: c.checkedAt.toISOString() })),
                createdAt: j.createdAt.toISOString(),
            })),
            ranks: ranks.rows.map((r) => ({
                club: r.workspace,
                ladder: r.ladder.name,
                level: r.level.name,
                stripes: r.stripes,
                note: r.note,
                awardedAt: r.awardedAt.toISOString(),
            })),
            videoNotes: videoNotes.rows.map((n) => ({
                club: n.workspace,
                video: n.video,
                text: n.text,
                updatedAt: n.updatedAt.toISOString(),
            })),
            bookmarks: bookmarks.rows.map((b) => ({
                club: b.workspace,
                video: b.video,
                positionSec: b.positionSec,
                endSec: b.endSec,
                label: b.label,
                note: b.note,
                hasDrawing: b.drawing !== null,
                createdAt: b.createdAt.toISOString(),
                updatedAt: b.updatedAt.toISOString(),
                deletedAt: isoOrNull(b.deletedAt),
                review: b.review && {
                    dueAt: b.review.dueAt.toISOString(),
                    intervalDays: b.review.intervalDays,
                    ease: b.review.ease,
                    reps: b.review.reps,
                    lapses: b.review.lapses,
                    lastReviewedAt: b.review.lastReviewedAt.toISOString(),
                },
            })),
            studyPlans: studyPlans.rows.map((p) => ({
                club: p.workspace,
                title: p.title,
                description: p.description,
                createdAt: p.createdAt.toISOString(),
                updatedAt: p.updatedAt.toISOString(),
                counterPlan: p.counterPlan?.title ?? null,
                items: p.items.map((i) => ({
                    position: i.position,
                    video: i.video,
                    startSec: i.startSec,
                    endSec: i.endSec,
                    title: i.title,
                    note: i.note,
                    branch: i.branch,
                    nextPlan: i.nextPlan?.title ?? null,
                    practicedAt: i.practicedAt?.toISOString() ?? null,
                    createdAt: i.createdAt.toISOString(),
                })),
            })),
            videoReviews: videoReviews.rows.map((c) => ({
                club: c.workspace,
                clip: {
                    status: c.status,
                    durationSec: c.duration,
                    sizeBytes: c.sizeBytes === null ? null : Number(c.sizeBytes),
                    createdAt: c.createdAt.toISOString(),
                    title: c.title,
                },
                notes: c.notes.map((n) => ({
                    atSec: n.atSec,
                    endSec: n.endSec,
                    text: n.text,
                    kind: n.kind,
                    createdAt: n.createdAt.toISOString(),
                    updatedAt: n.updatedAt.toISOString(),
                })),
                request: c.request && {
                    title: c.request.title,
                    message: c.request.message,
                    status: c.request.status,
                    createdAt: c.request.createdAt.toISOString(),
                    updatedAt: c.request.updatedAt.toISOString(),
                    comments: c.request.comments.map((m) => ({
                        atSec: m.atSec,
                        endSec: m.endSec,
                        text: m.text,
                        hasDrawing: m.drawing !== null,
                        createdAt: m.createdAt.toISOString(),
                        updatedAt: m.updatedAt.toISOString(),
                    })),
                },
            })),
            truncated,
        }
    }
}
