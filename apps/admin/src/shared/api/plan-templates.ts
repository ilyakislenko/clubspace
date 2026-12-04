import type { ApiTypes } from "@clubspace/api-client"

import { getApiClient } from "./client"

// «Шаблоны планов»: the club's ready-made study plans. Authored in the mobile
// app from a staff member's plan («Сделать шаблоном клуба»); the admin lists,
// edits, orders, deletes and hands them out.
export type PlanTemplateList = ApiTypes.ListPlanTemplatesOutputOutput
export type PlanTemplateSummary = PlanTemplateList["items"][number]
export type PlanTemplate = ApiTypes.GetPlanTemplateOutputOutput
export type PlanTemplateItem = PlanTemplate["items"][number]
export type PlanTemplateUpdate = ApiTypes.UpdatePlanTemplateInput
export type PlanTemplateAssignInput = ApiTypes.AssignPlanTemplatesInput
export type PlanTemplateAssignResult = ApiTypes.AssignPlanTemplatesOutputOutput

export const listPlanTemplates = async (params: {
  workspaceId: string
}): Promise<PlanTemplateList> => {
  return await getApiClient().request<PlanTemplateList>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/plan-templates`,
  })
}

export const getPlanTemplate = async (params: {
  workspaceId: string
  templateId: string
}): Promise<PlanTemplate> => {
  return await getApiClient().request<PlanTemplate>({
    method: "get",
    url: `/workspaces/${params.workspaceId}/plan-templates/${params.templateId}`,
  })
}

// Send the `updatedAt` the panel opened with as `expectedUpdatedAt`: a newer
// save in between answers 409 STALE_UPDATE.
export const updatePlanTemplate = async (params: {
  workspaceId: string
  templateId: string
  data: PlanTemplateUpdate
}): Promise<PlanTemplate> => {
  return await getApiClient().request<PlanTemplate, PlanTemplateUpdate>({
    method: "patch",
    url: `/workspaces/${params.workspaceId}/plan-templates/${params.templateId}`,
    data: params.data,
  })
}

// Members' copies stay.
export const deletePlanTemplate = async (params: {
  workspaceId: string
  templateId: string
}): Promise<ApiTypes.DeletePlanTemplateOutputOutput> => {
  return await getApiClient().request<ApiTypes.DeletePlanTemplateOutputOutput, undefined>({
    method: "delete",
    url: `/workspaces/${params.workspaceId}/plan-templates/${params.templateId}`,
  })
}

// `templateIds`: every template of the club, in the new order.
export const reorderPlanTemplates = async (params: {
  workspaceId: string
  templateIds: string[]
}): Promise<ApiTypes.ReorderPlanTemplatesOutputOutput> => {
  return await getApiClient().request<
    ApiTypes.ReorderPlanTemplatesOutputOutput,
    ApiTypes.ReorderPlanTemplatesInput
  >({
    method: "put",
    url: `/workspaces/${params.workspaceId}/plan-templates/order`,
    data: { templateIds: params.templateIds },
  })
}

// Each member named or in a named group gets an own copy of every template
// (an existing copy is updated in place) and a notification.
export const assignPlanTemplates = async (params: {
  workspaceId: string
  data: PlanTemplateAssignInput
}): Promise<PlanTemplateAssignResult> => {
  return await getApiClient().request<PlanTemplateAssignResult, PlanTemplateAssignInput>({
    method: "post",
    url: `/workspaces/${params.workspaceId}/plan-templates/assign`,
    data: params.data,
  })
}
