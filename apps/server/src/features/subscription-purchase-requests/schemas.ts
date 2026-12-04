import { z } from 'zod'

import { DirectionRefSchema } from '../../domains/directions/direction-ref'
import { personName } from '../subscription-freeze-requests/freeze-request-utils'

export const PurchaseRequestStatusSchema = z.enum([
    'PENDING',
    'APPROVED',
    'DECLINED',
    'CANCELLED',
])

export const SubscriptionPurchaseRequestOutputSchema = z.object({
    id: z.string().uuid(),
    userId: z.string().uuid(),
    status: PurchaseRequestStatusSchema,
    planId: z.string().uuid(),
    planName: z.string(),
    // The tariff's price — what the member pays in cash on approval.
    price: z.number().int(),
    currency: z.string(),
    // The member's note («приду в среду»).
    comment: z.string().nullable(),
    // Shown to the member on a decline.
    decisionComment: z.string().nullable(),
    // «Имя Фамилия» of the coach who decided; never the e-mail.
    decidedByName: z.string().nullable(),
    decidedAt: z.iso.datetime().nullable(),
    // The abonement sold on approval.
    subscriptionId: z.string().uuid().nullable(),
    createdAt: z.iso.datetime(),
})
export type SubscriptionPurchaseRequestOutput = z.infer<
    typeof SubscriptionPurchaseRequestOutputSchema
>

// A request in the staff queue, with who asked.
export const PendingPurchaseRequestSchema =
    SubscriptionPurchaseRequestOutputSchema.extend({
        memberName: z.string(),
    })

export const PendingPurchaseRequestsOutputSchema = z.object({
    data: z.array(PendingPurchaseRequestSchema),
    // Every pending request in scope; `data` stops at the oldest 100.
    total: z.number().int(),
})

// A tariff the member may ask to buy for cash.
export const CashPurchasePlanSchema = z.object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string().nullable(),
    price: z.number().int(),
    currency: z.string(),
    durationDays: z.number().int(),
    classCount: z.number().int().nullable(),
    // Directions an abonement of this tariff may be spent on; empty = club-wide.
    directions: z.array(DirectionRefSchema),
    // Why this tariff can't be asked for now (classes left in the current
    // pack of the same directions…); null = it can.
    blockedReason: z.string().nullable(),
})

export const purchaseRequestDtoInclude = {
    plan: { select: { name: true, price: true, currency: true } },
    decidedBy: { select: { firstname: true, lastname: true } },
} as const

export const serializePurchaseRequest = (r: {
    id: string
    userId: string
    status: string
    planId: string
    comment: string | null
    decisionComment: string | null
    decidedAt: Date | null
    subscriptionId: string | null
    createdAt: Date
    plan: { name: string; price: number; currency: string }
    decidedBy?: { firstname: string | null; lastname: string | null } | null
}): SubscriptionPurchaseRequestOutput => ({
    id: r.id,
    userId: r.userId,
    status: r.status as SubscriptionPurchaseRequestOutput['status'],
    planId: r.planId,
    planName: r.plan.name,
    price: r.plan.price,
    currency: r.plan.currency,
    comment: r.comment,
    decisionComment: r.decisionComment,
    decidedByName: personName(r.decidedBy),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    subscriptionId: r.subscriptionId,
    createdAt: r.createdAt.toISOString(),
})
