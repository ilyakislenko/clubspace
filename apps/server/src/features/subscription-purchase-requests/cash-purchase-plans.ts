import { directionRefSelect } from '../../domains/directions/direction-ref'
import { loadMemberDirectionIds } from '../../domains/directions/direction-scope'
import {
    type CurrentAbonement,
    onlineGrantStart,
    sameScopeAbonements,
} from '../../domains/payments/online-grant-start'
import type { PrismaService } from '../../infrastructure/prisma'
import type { ClubVocabulary } from '../../shared/utils/club-vocabulary'
import { plansOfferedTo, purchasablePlanWhere } from '../online-payments/load-buyer'

// The tariffs a member may ask to buy for cash: the ones the club sells in the
// app («Можно купить в приложении» — the same flag and direction rule as the
// online checkout, so a club switching a provider on offers the same list).
export const loadCashPurchasePlans = async (
    prisma: PrismaService,
    p: { workspaceId: string; userId: string },
) => {
    const [plans, memberDirections] = await Promise.all([
        prisma.plan.findMany({
            where: purchasablePlanWhere(p.workspaceId),
            orderBy: [{ price: 'asc' }, { name: 'asc' }],
            select: {
                id: true,
                name: true,
                description: true,
                price: true,
                currency: true,
                durationDays: true,
                classCount: true,
                directions: {
                    select: { directionId: true, direction: directionRefSelect },
                    orderBy: [
                        { direction: { order: 'asc' } },
                        { direction: { name: 'asc' } },
                    ],
                },
            },
        }),
        loadMemberDirectionIds(prisma, p.workspaceId, p.userId),
    ])
    return plansOfferedTo(plans, memberDirections)
}

// Why the member can't ask for this tariff right now (the online checkout's
// rule: a live pack of the same directions with classes left, one waiting for
// its first visit), or null.
export const cashPurchaseBlockedReason = (p: {
    plan: { directions: ReadonlyArray<{ directionId: string }> }
    current: ReadonlyArray<
        CurrentAbonement & { directions: ReadonlyArray<{ directionId: string }> }
    >
    timezone: string
    now: Date
    vocabulary: ClubVocabulary
}): string | null => {
    const start = onlineGrantStart(
        sameScopeAbonements(
            p.current,
            p.plan.directions.map((d) => d.directionId),
        ),
        p.timezone,
        p.now,
        p.vocabulary,
    )
    return start.kind === 'blocked' ? start.message : null
}
