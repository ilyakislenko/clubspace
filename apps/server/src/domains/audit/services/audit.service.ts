import { Injectable, Logger } from '@nestjs/common'

import { PrismaService } from '../../../infrastructure/prisma'

// `<entity>.<camelCaseVerb>` so the audit page can split on the first dot.
// Legacy formats are rewritten by scripts/migrate-audit-action-names.sql.
export type AuditAction =
    | 'video.startUpload'
    | 'video.completeUpload'
    // A cancelled or failed upload, dropped before transcoding.
    | 'video.abortUpload'
    | 'video.update'
    | 'video.delete'
    | 'video.bulkUpdate'
    // «Пересоздать главы/субтитры» on the admin video page.
    | 'video.regenerateText'
    | 'playlist.create'
    | 'playlist.update'
    | 'playlist.delete'
    | 'member.add'
    | 'member.invite'
    | 'member.remove'
    | 'member.rejectPending'
    | 'member.updateAccess'
    | 'member.updateRole'
    | 'member.updateProfile'
    | 'member.updateOwnProfile'
    | 'member.updateNotes'
    // «Импорт клуба»: one entry per applied file, with the counts.
    | 'club.import'
    | 'member.assignSubscription'
    | 'member.markSubscriptionPaid'
    | 'member.unmarkSubscriptionPaid'
    | 'member.joinByCode'
    | 'member.freezeSubscription'
    | 'member.endFreeze'
    | 'member.cancelFreeze'
    | 'member.approveFreezeRequest'
    | 'member.declineFreezeRequest'
    | 'member.approvePurchaseRequest'
    | 'member.declinePurchaseRequest'
    | 'member.acceptInvitation'
    | 'member.declineInvitation'
    | 'member.revokeInvitation'
    | 'member.leave'
    | 'auth.storeReviewSignIn'
    | 'member.grantStoreReviewAccess'
    // In-person demo kit (docs/demo.md): a demo account signed in with the
    // fixed demo code; the demo club was wiped and generated again.
    | 'auth.demoSignIn'
    | 'workspace.demoReset'
    // Account-level, no club (workspaceId null): who got in, and when an
    // account was locked after too many wrong codes.
    | 'auth.signIn'
    | 'auth.lockout'
    // A platform admin confirmed an authenticator app (TOTP).
    | 'auth.mfaEnrolled'
    // A user downloaded their own data (152-ФЗ ст. 14 / GDPR art. 15).
    | 'me.export'
    | 'content.report'
    | 'gym.create'
    | 'gym.update'
    | 'gym.delete'
    | 'direction.create'
    | 'direction.update'
    | 'direction.delete'
    // Руководитель направления assigned / removed (metadata.userId = the coach).
    | 'direction.managerAssign'
    | 'direction.managerRemove'
    | 'group.create'
    | 'group.update'
    | 'group.delete'
    | 'group.addMember'
    | 'group.removeMember'
    | 'group.slotCreate'
    | 'group.slotUpdate'
    | 'group.slotDelete'
    // Admin calendar drags: one class moved («Только это занятие»), a weekly
    // slot changed from a date on («Это и все следующие»).
    | 'group.occurrenceMove'
    | 'group.slotSplit'
    | 'group.exceptionCreate'
    | 'group.exceptionUpdate'
    | 'group.exceptionDelete'
    // Замены (metadata: substitutionId, slotId, sessionDate, substituteId):
    // assigned at once, offered by a coach, approved, declined, withdrawn.
    | 'group.substituteAssign'
    | 'group.substituteRequest'
    | 'group.substituteApprove'
    | 'group.substituteDecline'
    | 'group.substituteCancel'
    | 'booking.staffAdd'
    | 'booking.staffRemove'
    | 'booking.setCapacity'
    | 'event.create'
    | 'event.update'
    | 'event.delete'
    | 'event.markRegistrationPaid'
    | 'event.unmarkRegistrationPaid'
    | 'workspace.updateSettings'
    | 'workspace.updateAbout'
    | 'workspace.updatePublicProfile'
    | 'workspace.rotateJoinCode'
    | 'workspace.updatePaymentSettings'
    // Money: the member is the target (their purchase); the actor of a success
    // is the member, of a refund (any method) and of deleting an offline refund
    // record the staff member.
    | 'payment.succeeded'
    | 'payment.refund'
    | 'payment.refundDelete'
    // Member autopay (docs/design/2026-11-15-member-autopay.md): the member is
    // the target; the actor is the member (enabled, own cancel, terms), the
    // staff member (cancel on request) or null (the system).
    | 'autopay.enabled'
    | 'autopay.cancelled'
    | 'autopay.termsAccepted'
    | 'autopay.chargeFailed'
    // Club discounts (docs/design/2026-11-15-discounts.md §3.4): update carries
    // `{ name, changes: { field: { from, to } } }`, the others a snapshot.
    | 'discount.create'
    | 'discount.update'
    | 'discount.archive'
    | 'discount.restore'
    | 'discount.delete'
    // «Сообщения» (docs/design/2026-11-26-broadcast-and-direct-messages.md
    // §4.2): a message sent or scheduled, a scheduled one cancelled. Metadata
    // `{ segment, recipients, isDirect, isService, urgent, withEmail, sendAt }`,
    // never the text.
    | 'message.send'
    | 'message.cancel'
    // «Выплаты тренерам» (docs/design/2026-11-26-coach-payroll.md §3.3): a
    // rate set (`{ coachId, effectiveFrom, before, after }`), an adjustment
    // added / deleted, a month closed (its total) and reopened (the reason
    // and the frozen totals it dropped). Amounts, never student names.
    | 'payroll.setRate'
    | 'payroll.addAdjustment'
    | 'payroll.deleteAdjustment'
    | 'payroll.closeMonth'
    | 'payroll.reopenMonth'
    // «Пробные» (docs/design/2026-11-26-leads.md §3.3). Never a name, phone,
    // e-mail or comment: the journal outlives lead retention. create
    // `{ leadSource }` (actor null = the public form), update `{ fields }`,
    // setStatus `{ fromStatus, toStatus, lostReason? }`, link `{ userId }`,
    // erase `{}`.
    | 'lead.create'
    | 'lead.update'
    | 'lead.setStatus'
    | 'lead.link'
    | 'lead.erase'
    // Federation hub (docs/design/2026-11-26-federation-hub-mvp.md §3.4).
    // Org side: organizationId set, workspaceId null (metadata names the club
    // where one is involved). Club side: both ids, so the decision is in the
    // club's history too. Person consent evidence is ConsentRecord, not here.
    | 'org.create'
    | 'org.update'
    | 'org.inviteClub'
    | 'org.removeClub'
    | 'org.memberAdd'
    | 'org.memberRemove'
    | 'org.announcementCreate'
    | 'org.announcementUpdate'
    | 'org.announcementDelete'
    | 'org.eventCreate'
    | 'org.eventUpdate'
    | 'org.eventDelete'
    | 'org.templateCreate'
    | 'org.templateUpdate'
    | 'org.templateDelete'
    | 'org.acceptInvite'
    | 'org.declineInvite'
    | 'org.updateSharing'
    | 'org.leave'
    // A club copied an org ladder template (design §3.3 `rankLadder.fromTemplate`;
    // the naming rule wants a lowercase entity).
    | 'ladder.fromTemplate'
    // Federation tournaments (docs/design/2026-11-27-tournaments.md §5.4):
    // org side organizationId only; entryDeclare / entryConfirm carry both
    // ids. Metadata holds ids, division names, rounds and methods — never
    // athlete names or weights.
    | 'tournament.create'
    | 'tournament.update'
    | 'tournament.statusChange'
    | 'tournament.publish'
    | 'tournament.unpublish'
    | 'tournament.divisionsCreate'
    | 'tournament.divisionsCopy'
    | 'tournament.divisionUpdate'
    | 'tournament.divisionDelete'
    | 'tournament.matsAssign'
    | 'tournament.weighIn'
    | 'tournament.entryMove'
    | 'tournament.entryWithdraw'
    | 'tournament.draw'
    | 'tournament.matchResult'
    | 'tournament.matchUndo'
    | 'tournament.entryDeclare'
    | 'tournament.entryConfirm'
    // These carry the affected club's workspaceId, so they land in that club's
    // journal too — an owner can see who created and handed over their club.
    | 'workspace.create'
    | 'workspace.update'
    | 'workspace.transferOwner'
    // Bulk PII leaving the club as CSV.
    | 'export.members'
    | 'export.renewals'
    | 'export.attendance'
    // Old entries keep 'export.revenue' (revenue.csv, replaced by payments.csv).
    | 'export.payments'
    // The payroll month as a file (`{ month }`).
    | 'export.payroll'
    // Trial requests as a file (`{ from, to }`).
    | 'export.leads'
    // A platform admin opened a club they are not a member of. Recorded at
    // most once per admin, club and hour.
    | 'platform.accessClub'
    // Platform billing: an operator changed the status/overrides from the
    // console, or the daily pass moved an unpaid club to PAST_DUE / SUSPENDED;
    // an operator set a paid module or forced a club's app-section switch.
    | 'workspace.billingUpdate'
    | 'workspace.billingExpire'
    | 'workspace.moduleUpdate'
    | 'workspace.forceFeature'
    // The console pinned / released a club's app-section switch, or applied
    // a promo preset (free months, a gifted module, a timed discount).
    | 'workspace.featureLock'
    | 'workspace.featureUnlock'
    | 'workspace.promoApply'
    // Card payments to ClubSpace (domains/billing/services/platform-payments):
    // a period or module paid, a refused renewal charge, a refund from the
    // console, autopay switched by the console, the saved card removed by the
    // club, and the club's own module and billing-period choices.
    | 'workspace.billingPayment'
    | 'workspace.billingChargeFailed'
    | 'workspace.billingRefund'
    | 'workspace.billingAutopay'
    | 'workspace.billingCardRemoved'
    | 'workspace.billingPeriod'
    | 'workspace.moduleSelfServe'
    // Trial guards: a card bound for the «пробный период с картой», a club
    // archived after a long suspension, «помощь с подключением».
    | 'workspace.billingCardCheck'
    | 'workspace.billingArchive'
    | 'workspace.onboardingHelpRequest'
    | 'workspace.onboardingHelpUpdate'
    // The club owner accepted the current offer + DPA editions (sign-up,
    // console, the «Подписка ClubSpace» page, the first card payment).
    | 'workspace.legalAccept'
    // Families: a guardian acting for a dependent (any write), the guardian
    // side of a dependent's lifecycle, and a club adding a child.
    | 'guardian.actAs'
    | 'guardian.addDependent'
    | 'guardian.confirmDependent'
    | 'guardian.unlinkDependent'
    | 'guardian.deleteDependent'
    | 'member.addDependent'
    // ИИ-ассистент (MCP, docs/mcp.md): a token created / revoked, the owner
    // accepted the personal-data transfer warning, and every tool call an
    // assistant made (tool, args summary, row count).
    | 'ai.tokenCreate'
    | 'ai.tokenRevoke'
    | 'ai.personalDataAccept'
    | 'ai.toolCall'
    // The admin's «ИИ-ассистент» chat (features/ai-chat): the owner let it send
    // the club's data to the AI provider, and every question asked.
    | 'ai.chatEnable'
    | 'ai.chatQuestion'
    // «Спросить ИИ по видео клуба» in the app (features/ask-club-videos): a
    // member accepted the notice before their first question, and every question.
    | 'ai.videoAnswerNotice'
    | 'ai.videoAnswerQuestion'

export type AuditTargetType =
    | 'video'
    | 'playlist'
    | 'member'
    | 'workspace'
    | 'gym'
    | 'direction'
    | 'group'
    | 'event'
    | 'aiToken'
    | 'aiChat'
    | 'discount'
    | 'clubMessage'
    | 'payroll'
    | 'lead'
    | 'organization'
    | 'organizationClub'
    | 'organizationMember'
    | 'organizationAnnouncement'
    | 'organizationEvent'
    | 'organizationTemplate'
    | 'tournament'
    | 'rankLadder'

@Injectable()
export class AuditService {
    private readonly logger = new Logger(AuditService.name)

    constructor(private readonly prisma: PrismaService) {}

    async record(payload: {
        action: AuditAction
        targetType: AuditTargetType
        targetId?: string | null
        workspaceId?: string | null
        organizationId?: string | null
        actorId?: string | null
        actorEmail?: string | null
        metadata?: Record<string, unknown>
    }) {
        try {
            await this.prisma.auditEvent.create({
                data: {
                    action: payload.action,
                    targetType: payload.targetType,
                    targetId: payload.targetId ?? null,
                    workspaceId: payload.workspaceId ?? null,
                    organizationId: payload.organizationId ?? null,
                    actorId: payload.actorId ?? null,
                    actorEmail: payload.actorEmail ?? null,
                    metadata: (payload.metadata ?? null) as never,
                },
            })
        } catch (error) {
            // Audit failures must never break the user request.
            this.logger.error(
                `Failed to record audit event ${payload.action}`,
                error instanceof Error ? error.stack : String(error),
            )
        }
    }

    async list(payload: {
        // Required key, nullable value: `null` means "every workspace". Required
        // rather than optional so forgetting it can't leak the whole platform.
        workspaceId: string | null
        // The federation journal: every entry about this organization (its own
        // actions and the clubs' decisions about it). Used with workspaceId null.
        organizationId?: string
        curPage?: number
        perPage?: number
        actionPrefix?: string
        // Where a prefix is too coarse: the platform feed wants
        // workspace.create/update/transferOwner but not updateSettings.
        actions?: string[]
    }) {
        const perPage = Math.min(payload.perPage ?? 50, 200)
        const curPage = Math.max(payload.curPage ?? 1, 1)
        const skip = (curPage - 1) * perPage

        const where: Record<string, unknown> = {}
        if (payload.workspaceId !== null) {
            where.workspaceId = payload.workspaceId
        }
        if (payload.organizationId !== undefined) {
            where.organizationId = payload.organizationId
        }
        if (payload.actions) {
            where.action = { in: payload.actions }
        } else if (payload.actionPrefix) {
            where.action = { startsWith: payload.actionPrefix }
        }

        const [data, total] = await this.prisma.$transaction([
            this.prisma.auditEvent.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip,
                take: perPage,
            }),
            this.prisma.auditEvent.count({ where }),
        ])

        // Bucket UUIDs by metadata key name (`userId` -> user), not by trying
        // every type — that produced ghost labels on cross-type id collisions.
        const userIds = new Set<string>()
        const videoIds = new Set<string>()
        const courseIds = new Set<string>()
        const gymIds = new Set<string>()
        const groupIds = new Set<string>()
        const slotIds = new Set<string>()
        const exceptionIds = new Set<string>()
        const eventIds = new Set<string>()
        const directionIds = new Set<string>()

        const UUID_RE =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

        // Keys outside this list stay raw UUIDs — the safe default.
        const userKeyHints = new Set([
            'userId',
            'invokerUserId',
            'invokerId',
            'targetUserId',
            'studentId',
            'coachId',
            'memberId',
            'fromUserId',
            'toUserId',
            // payment.succeeded: the guardian who paid for a child.
            'payerUserId',
        ])
        const videoKeyHints = new Set([
            'videoId',
            'targetVideoId',
            'fromVideoId',
            'toVideoId',
            'updatedVideo',
            'movedVideo',
            'addedVideo',
            'removedVideo',
        ])
        const chapterKeyHints = new Set([
            'chapterId',
            'targetChapterId',
            'movedChapter',
            'addedChapter',
            'removedChapter',
            'beforeChapterId',
            'afterChapterId',
        ])
        const chapterIds = new Set<string>()
        const courseKeyHints = new Set([
            'courseId',
            'playlistId',
            'targetCourseId',
        ])
        const gymKeyHints = new Set(['gymId', 'targetGymId'])
        const groupKeyHints = new Set(['groupId', 'targetGroupId'])
        const slotKeyHints = new Set(['slotId', 'targetSlotId'])
        const exceptionKeyHints = new Set(['exceptionId'])
        const eventKeyHints = new Set(['eventId', 'workspaceEventId'])
        const roleKeyHints = new Set([
            'roleId',
            'fromRoleId',
            'toRoleId',
            'targetRoleId',
        ])
        const roleIds = new Set<string>()

        const collectIds = (raw: unknown) => {
            if (raw === null || raw === undefined) return
            if (Array.isArray(raw)) {
                raw.forEach(collectIds)
                return
            }
            if (typeof raw === 'object') {
                for (const [key, value] of Object.entries(
                    raw as Record<string, unknown>,
                )) {
                    if (typeof value === 'string' && UUID_RE.test(value)) {
                        if (userKeyHints.has(key)) userIds.add(value)
                        else if (videoKeyHints.has(key)) videoIds.add(value)
                        else if (courseKeyHints.has(key))
                            courseIds.add(value)
                        else if (gymKeyHints.has(key)) gymIds.add(value)
                        else if (groupKeyHints.has(key)) groupIds.add(value)
                        else if (slotKeyHints.has(key)) slotIds.add(value)
                        else if (exceptionKeyHints.has(key))
                            exceptionIds.add(value)
                        else if (eventKeyHints.has(key)) eventIds.add(value)
                        else if (roleKeyHints.has(key)) roleIds.add(value)
                        else if (chapterKeyHints.has(key))
                            chapterIds.add(value)
                    } else {
                        collectIds(value)
                    }
                }
            }
        }

        for (const event of data) {
            if (event.actorId) userIds.add(event.actorId)
            if (event.targetId) {
                if (event.targetType === 'video') videoIds.add(event.targetId)
                else if (event.targetType === 'playlist')
                    courseIds.add(event.targetId)
                else if (event.targetType === 'member')
                    userIds.add(event.targetId)
                else if (event.targetType === 'gym') gymIds.add(event.targetId)
                else if (event.targetType === 'group')
                    groupIds.add(event.targetId)
                else if (event.targetType === 'event')
                    eventIds.add(event.targetId)
                else if (event.targetType === 'direction')
                    directionIds.add(event.targetId)
            }
            if (event.metadata) collectIds(event.metadata)
        }

        // Names come only from the journal's own club (the platform journal,
        // workspaceId null, may name any club's objects). Users are not
        // scoped: the owner has no member row and removed members lose theirs,
        // and both must still be named in the club's history.
        const inClub =
            payload.workspaceId !== null ? { workspaceId: payload.workspaceId } : {}
        const inClubVia =
            payload.workspaceId !== null
                ? { group: { workspaceId: payload.workspaceId } }
                : {}
        const [
            users,
            videos,
            courses,
            gyms,
            groups,
            slots,
            exceptions,
            events,
            roles,
            chapters,
            directions,
        ] = await Promise.all([
            userIds.size > 0
                ? this.prisma.user.findMany({
                      where: { id: { in: Array.from(userIds) } },
                      select: {
                          id: true,
                          email: true,
                          firstname: true,
                          lastname: true,
                      },
                  })
                : [],
            videoIds.size > 0
                ? this.prisma.video.findMany({
                      where: { id: { in: Array.from(videoIds) }, ...inClub },
                      select: { id: true, title: true },
                  })
                : [],
            courseIds.size > 0
                ? this.prisma.course.findMany({
                      where: { id: { in: Array.from(courseIds) }, ...inClub },
                      select: { id: true, title: true },
                  })
                : [],
            gymIds.size > 0
                ? this.prisma.gym.findMany({
                      where: { id: { in: Array.from(gymIds) }, ...inClub },
                      select: { id: true, name: true },
                  })
                : [],
            groupIds.size > 0
                ? this.prisma.group.findMany({
                      where: { id: { in: Array.from(groupIds) }, ...inClub },
                      select: { id: true, name: true },
                  })
                : [],
            slotIds.size > 0
                ? this.prisma.groupScheduleSlot.findMany({
                      where: { id: { in: Array.from(slotIds) }, ...inClubVia },
                      select: {
                          id: true,
                          dayOfWeek: true,
                          startTime: true,
                          durationMin: true,
                      },
                  })
                : [],
            exceptionIds.size > 0
                ? this.prisma.scheduleException.findMany({
                      where: { id: { in: Array.from(exceptionIds) }, ...inClubVia },
                      select: {
                          id: true,
                          fromDate: true,
                          untilDate: true,
                          reason: true,
                      },
                  })
                : [],
            eventIds.size > 0
                ? this.prisma.workspaceEvent.findMany({
                      where: { id: { in: Array.from(eventIds) }, ...inClub },
                      select: { id: true, title: true },
                  })
                : [],
            roleIds.size > 0
                ? this.prisma.role.findMany({
                      where: { id: { in: Array.from(roleIds) } },
                      select: { id: true, name: true },
                  })
                : [],
            chapterIds.size > 0
                ? this.prisma.chapter.findMany({
                      where: {
                          id: { in: Array.from(chapterIds) },
                          ...(payload.workspaceId !== null
                              ? { course: { workspaceId: payload.workspaceId } }
                              : {}),
                      },
                      select: { id: true, title: true },
                  })
                : [],
            directionIds.size > 0
                ? this.prisma.direction.findMany({
                      where: { id: { in: Array.from(directionIds) }, ...inClub },
                      select: { id: true, name: true },
                  })
                : [],
        ])

        const userLabel = (id: string): string | null => {
            const u = users.find((x) => x.id === id)
            if (!u) return null
            const name = [u.firstname, u.lastname].filter(Boolean).join(' ')
            // A child profile has no e-mail: its name alone.
            if (name.length === 0) return u.email
            return u.email ? `${name} (${u.email})` : name
        }
        const videoLabel = (id: string): string | null =>
            videos.find((x) => x.id === id)?.title ?? null
        const courseLabel = (id: string): string | null =>
            courses.find((x) => x.id === id)?.title ?? null
        const gymLabel = (id: string): string | null =>
            gyms.find((x) => x.id === id)?.name ?? null
        const groupLabel = (id: string): string | null =>
            groups.find((x) => x.id === id)?.name ?? null
        const eventLabel = (id: string): string | null =>
            events.find((x) => x.id === id)?.title ?? null
        const roleLabel = (id: string): string | null =>
            roles.find((x) => x.id === id)?.name ?? null
        const chapterLabel = (id: string): string | null =>
            chapters.find((x) => x.id === id)?.title ?? null
        const directionLabel = (id: string): string | null =>
            directions.find((x) => x.id === id)?.name ?? null
        const DOW = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
        const slotLabel = (id: string): string | null => {
            const s = slots.find((x) => x.id === id)
            if (!s) return null
            return `${DOW[s.dayOfWeek] ?? s.dayOfWeek} ${s.startTime} (${s.durationMin} мин)`
        }
        const fmtDate = (d: Date): string => d.toISOString().slice(0, 10)
        const exceptionLabel = (id: string): string | null => {
            const e = exceptions.find((x) => x.id === id)
            if (!e) return null
            const range =
                fmtDate(e.fromDate) === fmtDate(e.untilDate)
                    ? fmtDate(e.fromDate)
                    : `${fmtDate(e.fromDate)} → ${fmtDate(e.untilDate)}`
            return e.reason ? `${range} (${e.reason})` : range
        }

        // Only relabel when the key tells us the type; a raw UUID beats
        // silently picking the wrong entity.
        const labelFor = (key: string, value: string): string | null => {
            if (userKeyHints.has(key)) return userLabel(value)
            if (videoKeyHints.has(key)) return videoLabel(value)
            if (courseKeyHints.has(key)) return courseLabel(value)
            if (gymKeyHints.has(key)) return gymLabel(value)
            if (groupKeyHints.has(key)) return groupLabel(value)
            if (slotKeyHints.has(key)) return slotLabel(value)
            if (exceptionKeyHints.has(key)) return exceptionLabel(value)
            if (eventKeyHints.has(key)) return eventLabel(value)
            if (roleKeyHints.has(key)) return roleLabel(value)
            if (chapterKeyHints.has(key)) return chapterLabel(value)
            return null
        }

        const humanise = (raw: unknown): unknown => {
            if (raw === null || raw === undefined) return raw
            if (Array.isArray(raw)) return raw.map(humanise)
            if (typeof raw === 'object') {
                const out: Record<string, unknown> = {}
                for (const [key, value] of Object.entries(
                    raw as Record<string, unknown>,
                )) {
                    if (typeof value === 'string' && UUID_RE.test(value)) {
                        out[key] = labelFor(key, value) ?? value
                    } else {
                        out[key] = humanise(value)
                    }
                }
                return out
            }
            return raw
        }

        const targetLabelOf = (event: {
            targetType: string
            targetId: string | null
        }): string | null => {
            if (!event.targetId) return null
            if (event.targetType === 'video') return videoLabel(event.targetId)
            if (event.targetType === 'playlist')
                return courseLabel(event.targetId)
            if (event.targetType === 'member') return userLabel(event.targetId)
            if (event.targetType === 'gym') return gymLabel(event.targetId)
            if (event.targetType === 'group') return groupLabel(event.targetId)
            if (event.targetType === 'event') return eventLabel(event.targetId)
            if (event.targetType === 'direction')
                return directionLabel(event.targetId)
            return null
        }

        return {
            data: data.map((event) => ({
                id: event.id,
                workspaceId: event.workspaceId,
                actorId: event.actorId,
                actorEmail: event.actorEmail,
                actorLabel: event.actorId
                    ? userLabel(event.actorId) ?? event.actorEmail
                    : event.actorEmail,
                action: event.action,
                targetType: event.targetType,
                targetId: event.targetId,
                targetLabel: targetLabelOf(event),
                metadata: humanise(event.metadata),
                createdAt: event.createdAt.toISOString(),
            })),
            total,
            curPage,
            perPage,
        }
    }
}
