import { type PrismaTransactionClientType } from '../../infrastructure/prisma'
import { COACHING_ROLES, SPORT_LEADS } from '../../shared/decorators/roles.decorator'

// Who is told about a member's purchase request: the member's group coaches
// (primary or assistant) who are still staff today — they meet the member and
// take the cash; the owner counts when they coach the group (no
// WorkspaceMember row). A member without such a coach goes to the club-wide
// deciders instead: the owner and every ACTIVE admin / head coach. GroupCoach
// rows outlive a demotion, so the person's current role is what counts. The
// requester is never a recipient.
export const findPurchaseRequestDeciders = async (
    db: Pick<PrismaTransactionClientType, 'groupCoach' | 'workspaceMember'>,
    p: { workspaceId: string; ownerId: string; memberUserId: string },
): Promise<string[]> => {
    const coaches = await db.groupCoach.findMany({
        where: {
            group: {
                workspaceId: p.workspaceId,
                members: { some: { userId: p.memberUserId } },
            },
        },
        select: { userId: true },
    })
    const coachIds = [...new Set(coaches.map((c) => c.userId))].filter(
        (id) => id !== p.memberUserId,
    )
    if (coachIds.length > 0) {
        const active = await db.workspaceMember.findMany({
            where: {
                workspaceId: p.workspaceId,
                status: 'ACTIVE',
                userId: { in: coachIds },
                role: { name: { in: COACHING_ROLES } },
            },
            select: { userId: true },
        })
        const ids = [
            ...(coachIds.includes(p.ownerId) ? [p.ownerId] : []),
            ...active.map((m) => m.userId),
        ]
        if (ids.length > 0) return [...new Set(ids)]
    }
    const leads = await db.workspaceMember.findMany({
        where: {
            workspaceId: p.workspaceId,
            status: 'ACTIVE',
            role: { name: { in: SPORT_LEADS } },
        },
        select: { userId: true },
    })
    const ids = [p.ownerId, ...leads.map((m) => m.userId)]
    return [...new Set(ids)].filter((id) => id !== p.memberUserId)
}
