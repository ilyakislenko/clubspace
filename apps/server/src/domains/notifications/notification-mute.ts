import type { PrismaService } from '../../infrastructure/prisma'

// Kinds that still reach a member who muted the club. Mute is for the club's
// chatter (announcements, new videos, reminders, achievements); money, access,
// membership and changes to something the person booked (or runs — a
// substitution) must not go quiet.
const EXEMPT_PREFIXES = [
    'subscription.',
    'access.',
    'classes.',
    'freeze.',
    // A cash purchase request and its decision («Абонемент активирован»).
    'purchase.',
    'personal.',
    'substitution.',
    // Money: an online payment taken (payment.succeeded), money returned
    // (payment.refunded).
    'payment.',
    // Staff work: a trial request waiting for a call, a trial in the coach's
    // group (docs/design/2026-11-26-leads.md §3.4). Muting the club's chatter
    // must not lose a new person.
    'lead.',
    // Federation hub membership (docs/design/2026-11-26-federation-hub-mvp.md
    // §3.4): an invitation to the club owner, a club joining or leaving to the
    // org admins — decisions about the club's data, not its chatter.
    'org.club_',
]
const EXEMPT_KINDS: Record<string, true> = {
    'member.approved': true,
    'member.join_declined': true,
    'member.invitation': true,
    'dropin.cancelled': true,
    'exception.notify': true,
    'schedule.moved': true,
    'grading.moved': true,
    'grading.cancelled': true,
    // Club messages: a personal one and one the club marked «служебное»
    // reach a member who muted the club; a broadcast (message.broadcast) doesn't.
    'message.direct': true,
    'message.service': true,
    // A coach booked the person on a federation event: something booked for
    // them, not chatter (the reminder and org announcements stay mutable).
    'org_event.registered_by_club': true,
}

export const isMuteExempt = (kind: string): boolean =>
    Object.hasOwn(EXEMPT_KINDS, kind) ||
    EXEMPT_PREFIXES.some((p) => kind.startsWith(p))

// A notification without a club or with an exempt kind is never muted.
export const isMutedFor = async (
    prisma: Pick<PrismaService, 'workspaceMember'>,
    p: { userId: string; workspaceId?: unknown; kind: string },
): Promise<boolean> => {
    if (typeof p.workspaceId !== 'string' || isMuteExempt(p.kind)) return false
    const row = await prisma.workspaceMember.findUnique({
        where: {
            userId_workspaceId: { userId: p.userId, workspaceId: p.workspaceId },
        },
        select: { notificationsMuted: true },
    })
    return row?.notificationsMuted === true
}

// Batch form for fan-outs: one query for the whole set of rows, returning the
// rows that should still be written.
export const filterMuted = async <
    T extends { userId: string; metadata: { kind: string; workspaceId?: unknown } },
>(
    prisma: Pick<PrismaService, 'workspaceMember'>,
    rows: T[],
): Promise<T[]> => {
    const candidates = rows.filter(
        (r) =>
            typeof r.metadata.workspaceId === 'string' &&
            !isMuteExempt(r.metadata.kind),
    )
    if (candidates.length === 0) return rows
    const muted = await prisma.workspaceMember.findMany({
        where: {
            notificationsMuted: true,
            userId: { in: [...new Set(candidates.map((r) => r.userId))] },
            workspaceId: {
                in: [
                    ...new Set(candidates.map((r) => r.metadata.workspaceId as string)),
                ],
            },
        },
        select: { userId: true, workspaceId: true },
    })
    if (muted.length === 0) return rows
    const mutedKeys = new Set(muted.map((m) => `${m.workspaceId}:${m.userId}`))
    return rows.filter(
        (r) =>
            typeof r.metadata.workspaceId !== 'string' ||
            isMuteExempt(r.metadata.kind) ||
            !mutedKeys.has(`${r.metadata.workspaceId}:${r.userId}`),
    )
}
