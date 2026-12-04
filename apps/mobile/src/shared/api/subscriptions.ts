import type { ApiTypes } from "@clubspace/api-client"

import { getApiClient } from "./client"

export type MySubscription = ApiTypes.MySubscriptionOutputOutput
export type Subscription = MySubscription["history"][number]
// One of the member's current abonements (several may run at once, each with
// its own direction scope, freeze and freeze request).
export type MyAbonement = MySubscription["abonements"][number]
export type FreezeRequest = ApiTypes.SubscriptionFreezeRequestOutputOutput
export type FreezeRequestWindow = NonNullable<MyAbonement["freezeRequestWindow"]>
export type RequestFreezeInput = ApiTypes.RequestSubscriptionFreezeInput

// The current member's own abonement (current + history) and effective
// access window. Read-only — buying/renewing happens through the club.
export const getMySubscription = async (params: {
  workspaceId: string
}): Promise<MySubscription> =>
  await getApiClient().request<MySubscription>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/me/subscription`,
  })

// The member asks the coach to freeze one of their current abonements
// (`subscriptionId`). Never queued
// offline: the member must hear the refusal now.
export const requestSubscriptionFreeze = async (params: {
  workspaceId: string
  data: RequestFreezeInput
}): Promise<FreezeRequest> =>
  await getApiClient().request<FreezeRequest, RequestFreezeInput>({
    method: "post",
    url: `/workspaces/${params.workspaceId}/me/subscription/freeze-requests`,
    data: params.data,
  })

export const cancelSubscriptionFreezeRequest = async (params: {
  workspaceId: string
  requestId: string
}): Promise<FreezeRequest> =>
  await getApiClient().request<FreezeRequest>({
    method: "post",
    url: `/workspaces/${params.workspaceId}/me/subscription/freeze-requests/${params.requestId}/cancel`,
  })

export type MyPurchaseRequestOptions = ApiTypes.MyPurchaseRequestOptionsOutputOutput
export type CashPlan = MyPurchaseRequestOptions["plans"][number]
export type PurchaseRequest = ApiTypes.SubscriptionPurchaseRequestOutputOutput
export type RequestPurchaseInput = ApiTypes.RequestSubscriptionPurchaseInput

// Cash flow for clubs without online payments: the tariffs the member may ask
// for, and their pending / recently declined request.
export const getMyPurchaseRequestOptions = async (params: {
  workspaceId: string
}): Promise<MyPurchaseRequestOptions> =>
  await getApiClient().request<MyPurchaseRequestOptions>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/me/purchase-requests`,
  })

// The member asks the coach to sell a tariff (paid in cash at a class). Never
// queued offline: the member must hear the refusal now.
export const requestSubscriptionPurchase = async (params: {
  workspaceId: string
  data: RequestPurchaseInput
}): Promise<PurchaseRequest> =>
  await getApiClient().request<PurchaseRequest, RequestPurchaseInput>({
    method: "post",
    url: `/workspaces/${params.workspaceId}/me/purchase-requests`,
    data: params.data,
  })

export const cancelSubscriptionPurchaseRequest = async (params: {
  workspaceId: string
  requestId: string
}): Promise<PurchaseRequest> =>
  await getApiClient().request<PurchaseRequest>({
    method: "post",
    url: `/workspaces/${params.workspaceId}/me/purchase-requests/${params.requestId}/cancel`,
  })
