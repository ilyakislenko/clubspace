import type { ApiTypes } from "@clubspace/api-client"

import { getApiClient } from "./client"

export type MemberSubscriptions = ApiTypes.MemberSubscriptionsOutputOutput
export type MemberSubscription = MemberSubscriptions["history"][number]
// One of the student's current abonements, with its own freeze request and
// renewal day.
export type MemberAbonement = MemberSubscriptions["abonements"][number]
export type MemberSubscriptionFreeze = MemberSubscriptions["freezes"][number]
export type Plan = ApiTypes.PlanOutputDtoOutput
export type AssignInput = ApiTypes.AssignSubscriptionInput
export type AssignResult = ApiTypes.AssignSubscriptionOutputOutput
export type MarkPaidInput = ApiTypes.MarkSubscriptionPaidInput
export type MarkPaidResult = ApiTypes.MarkSubscriptionPaidOutputOutput
export type FreezeInput = ApiTypes.FreezeSubscriptionInput
export type FreezeResult = ApiTypes.FreezeSubscriptionOutputOutput
export type EndFreezeResult = ApiTypes.EndSubscriptionFreezeOutputOutput
export type PendingFreezeRequests = ApiTypes.PendingFreezeRequestsOutputOutput
export type PendingFreezeRequest = PendingFreezeRequests["data"][number]
export type MemberFreezeRequest = NonNullable<MemberAbonement["freezeRequest"]>
export type ApproveFreezeRequestInput =
  ApiTypes.ApproveSubscriptionFreezeRequestInput
export type ApproveFreezeRequestResult =
  ApiTypes.ApproveSubscriptionFreezeRequestOutputOutput
export type DeclineFreezeRequestInput =
  ApiTypes.DeclineSubscriptionFreezeRequestInput
export type DeclineFreezeRequestResult = ApiTypes.DecidedFreezeRequestOutputOutput

const member = (workspaceId: string, userId: string) =>
  `/workspaces/${workspaceId}/members/${userId}`

// A student's abonements as the coach sees them, with what the caller may do
// (`permissions`): a coach manages members of their own groups only. Each sale
// carries its price facts: `listPrice` (null: sold before prices were kept),
// the club discount, the derived `oneOffDiscount` and who set the price
// (`pricedBy`).
export const listMemberSubscriptions = async (params: {
  workspaceId: string
  userId: string
}): Promise<MemberSubscriptions> =>
  await getApiClient().request<MemberSubscriptions>({
    method: "get",
    url: `${member(params.workspaceId, params.userId)}/subscriptions`,
  })

// Sellable (active) tariffs of the club.
export const listPlans = async (params: {
  workspaceId: string
}): Promise<{ data: Plan[] }> =>
  await getApiClient().request<{ data: Plan[] }>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/plans`,
  })

// Sells a tariff. `discountId` applies a club discount (`listSaleDiscounts`);
// the server never applies one by itself here. `amountPaid` is the agreed
// amount — below the priced amount it's recorded as a one-off reduction with
// the seller's name.
export const assignSubscription = async (params: {
  workspaceId: string
  userId: string
  data: AssignInput
}): Promise<AssignResult> =>
  await getApiClient().request<AssignResult, AssignInput>({
    method: "post",
    url: `${member(params.workspaceId, params.userId)}/subscription`,
    data: params.data,
  })

// Marks a sale paid. `discountId` applies a club discount while the sale has
// none (repriced from its list price); an `amount` that differs from the
// agreed one makes the marker the one who set the price.
export const markSubscriptionPaid = async (params: {
  workspaceId: string
  userId: string
  subscriptionId: string
  data: MarkPaidInput
}): Promise<MarkPaidResult> =>
  await getApiClient().request<MarkPaidResult, MarkPaidInput>({
    method: "post",
    url: `${member(params.workspaceId, params.userId)}/subscriptions/${params.subscriptionId}/payment`,
    data: params.data,
  })

export const freezeSubscription = async (params: {
  workspaceId: string
  userId: string
  subscriptionId: string
  data: FreezeInput
}): Promise<FreezeResult> =>
  await getApiClient().request<FreezeResult, FreezeInput>({
    method: "post",
    url: `${member(params.workspaceId, params.userId)}/subscriptions/${params.subscriptionId}/freezes`,
    data: params.data,
  })

export const endSubscriptionFreeze = async (params: {
  workspaceId: string
  userId: string
  subscriptionId: string
  freezeId: string
}): Promise<EndFreezeResult> =>
  await getApiClient().request<EndFreezeResult>({
    method: "post",
    url: `${member(params.workspaceId, params.userId)}/subscriptions/${params.subscriptionId}/freezes/${params.freezeId}/end`,
  })

// The staff queue of members' freeze requests (a coach sees their own groups').
export const listPendingFreezeRequests = async (params: {
  workspaceId: string
}): Promise<PendingFreezeRequests> =>
  await getApiClient().request<PendingFreezeRequests>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/freeze-requests`,
  })

export const approveSubscriptionFreezeRequest = async (params: {
  workspaceId: string
  requestId: string
  data: ApproveFreezeRequestInput
}): Promise<ApproveFreezeRequestResult> =>
  await getApiClient().request<
    ApproveFreezeRequestResult,
    ApproveFreezeRequestInput
  >({
    method: "post",
    url: `/workspaces/${params.workspaceId}/freeze-requests/${params.requestId}/approve`,
    data: params.data,
  })

export const declineSubscriptionFreezeRequest = async (params: {
  workspaceId: string
  requestId: string
  data: DeclineFreezeRequestInput
}): Promise<DeclineFreezeRequestResult> =>
  await getApiClient().request<
    DeclineFreezeRequestResult,
    DeclineFreezeRequestInput
  >({
    method: "post",
    url: `/workspaces/${params.workspaceId}/freeze-requests/${params.requestId}/decline`,
    data: params.data,
  })

export type PendingPurchaseRequests = ApiTypes.PendingPurchaseRequestsOutputOutput
export type PendingPurchaseRequest = PendingPurchaseRequests["data"][number]
export type ApprovePurchaseRequestResult =
  ApiTypes.ApproveSubscriptionPurchaseRequestOutputOutput
export type DeclinePurchaseRequestInput =
  ApiTypes.DeclineSubscriptionPurchaseRequestInput
export type DeclinePurchaseRequestResult =
  ApiTypes.DecidedPurchaseRequestOutputOutput

export const listPendingPurchaseRequests = async (params: {
  workspaceId: string
}): Promise<PendingPurchaseRequests> =>
  await getApiClient().request<PendingPurchaseRequests>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/purchase-requests`,
  })

// Sells the requested tariff as a paid cash abonement at the tariff price.
export const approveSubscriptionPurchaseRequest = async (params: {
  workspaceId: string
  requestId: string
}): Promise<ApprovePurchaseRequestResult> =>
  await getApiClient().request<ApprovePurchaseRequestResult>({
    method: "post",
    url: `/workspaces/${params.workspaceId}/purchase-requests/${params.requestId}/approve`,
  })

export const declineSubscriptionPurchaseRequest = async (params: {
  workspaceId: string
  requestId: string
  data: DeclinePurchaseRequestInput
}): Promise<DeclinePurchaseRequestResult> =>
  await getApiClient().request<
    DeclinePurchaseRequestResult,
    DeclinePurchaseRequestInput
  >({
    method: "post",
    url: `/workspaces/${params.workspaceId}/purchase-requests/${params.requestId}/decline`,
    data: params.data,
  })
