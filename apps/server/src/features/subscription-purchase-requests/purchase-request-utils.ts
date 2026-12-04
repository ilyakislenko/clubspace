import { formatMoney } from '../../domains/analytics/money'
import { DAY_MS } from '../../domains/subscriptions/freeze-dates'
import { DECLINED_VISIBLE_DAYS } from '../subscription-freeze-requests/freeze-request-utils'

export type PurchaseRequestStatus =
    | 'PENDING'
    | 'APPROVED'
    | 'DECLINED'
    | 'CANCELLED'

// Every transition out of PENDING must go through this: the slot
// (pendingUserId) has to be freed or the member can never ask again.
export const closePurchaseRequestData = <T extends Record<string, unknown>>(
    status: Exclude<PurchaseRequestStatus, 'PENDING'>,
    extra?: T,
) => ({ status, pendingUserId: null, ...extra })

// What the member's «Купить абонемент» block shows of their newest request:
// a pending one, or a decline they have not had a week to read (like a
// freeze request). An approved one is the new abonement itself.
export const visiblePurchaseRequest = <
    T extends { status: string; decidedAt: Date | null },
>(
    latest: T | null,
    now: Date,
): T | null => {
    if (!latest) return null
    if (latest.status === 'PENDING') return latest
    if (
        latest.status === 'DECLINED' &&
        latest.decidedAt !== null &&
        latest.decidedAt.getTime() >= now.getTime() - DECLINED_VISIBLE_DAYS * DAY_MS
    ) {
        return latest
    }
    return null
}

// «Лев Толстой хочет купить «Безлимит 30 дней» · 5 500 ₽»
export const purchaseRequestedMessage = (p: {
    memberName: string
    planName: string
    price: number
    currency: string
    comment: string | null
}): string =>
    `${p.memberName} хочет купить «${p.planName}» · ${formatMoney(p.price, p.currency)}${
        p.comment ? ` · ${p.comment}` : ''
    }`
