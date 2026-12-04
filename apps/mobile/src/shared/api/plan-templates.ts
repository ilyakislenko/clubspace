import type { ApiTypes } from "@clubspace/api-client"

import { getApiClient } from "./client"

// «Планы клуба»: ready-made study plans the club's coaches publish. A member
// copies one into «Мои планы»; a coach publishes their own plan as a template
// and hands templates out to members or whole groups.

export type PlanTemplateList = ApiTypes.ListPlanTemplatesOutputOutput
export type PlanTemplateSummary = PlanTemplateList["items"][number]
export type PlanTemplate = ApiTypes.GetPlanTemplateOutputOutput
export type PlanTemplateItem = PlanTemplate["items"][number]

const base = (workspaceId: string) => `/workspaces/${workspaceId}/plan-templates`

export const listPlanTemplates = async (params: { workspaceId: string }) => {
  return await getApiClient().request<PlanTemplateList>({
    method: "get",
    url: base(params.workspaceId),
  })
}

export const getPlanTemplate = async (params: {
  workspaceId: string
  templateId: string
}) => {
  return await getApiClient().request<PlanTemplate>({
    method: "get",
    url: `${base(params.workspaceId)}/${params.templateId}`,
  })
}

// Creates a template from the coach's own plan, or updates the one already
// published from it (`created: false`).
export const publishStudyPlanTemplate = async (params: {
  workspaceId: string
  planId: string
  category: string | null
}) => {
  return await getApiClient().request<
    ApiTypes.PublishStudyPlanTemplateOutputOutput,
    ApiTypes.PublishStudyPlanTemplateInput
  >({
    method: "post",
    url: `${base(params.workspaceId)}/from-plan/${params.planId}`,
    data: { category: params.category },
  })
}

export const assignPlanTemplates = async (params: {
  workspaceId: string
  data: ApiTypes.AssignPlanTemplatesInput
}) => {
  return await getApiClient().request<
    ApiTypes.AssignPlanTemplatesOutputOutput,
    ApiTypes.AssignPlanTemplatesInput
  >({
    method: "post",
    url: `${base(params.workspaceId)}/assign`,
    data: params.data,
  })
}

// The member's copy of the template (refreshed in place when they already
// had one).
export const addPlanTemplateToMyPlans = async (params: {
  workspaceId: string
  templateId: string
}) => {
  return await getApiClient().request<ApiTypes.AddPlanTemplateToMyPlansOutputOutput>({
    method: "post",
    url: `${base(params.workspaceId)}/${params.templateId}/add-to-my-plans`,
  })
}
