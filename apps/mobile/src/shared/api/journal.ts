import type { ApiTypes } from "@clubspace/api-client"

import { getApiClient } from "./client"

export type Journal = ApiTypes.ListJournalOutputOutput
export type JournalEntry = Journal["entries"][number]
export type JournalKind = NonNullable<JournalEntry["kind"]>
export type JournalCheckResult = NonNullable<JournalEntry["checkResult"]>
export type JournalSummary = ApiTypes.GetJournalSummaryOutputOutput
// Either the answer or, for a «Специфика», the score (wins of rounds).
export type JournalCheckInput = ApiTypes.CheckJournalFocusInput
export type JournalEntryInput = ApiTypes.CreateJournalEntryInput
export type JournalEntryPatch = ApiTypes.UpdateJournalEntryInput

const base = (workspaceId: string) => `/workspaces/${workspaceId}/me/journal`

// The member's own training journal, newest first; optionally only one type,
// or the notes about one plan / one step.
export const getMyJournal = async (params: {
  workspaceId: string
  kind?: JournalKind
  planId?: string
  planItemId?: string
}): Promise<Journal> =>
  await getApiClient().request<Journal>({
    method: "get",
    url: base(params.workspaceId),
    params: {
      ...(params.kind ? { kind: params.kind } : {}),
      ...(params.planId ? { planId: params.planId } : {}),
      ...(params.planItemId ? { planItemId: params.planItemId } : {}),
    },
  })

export const createJournalEntry = async (params: {
  workspaceId: string
  data: JournalEntryInput
}): Promise<JournalEntry> =>
  await getApiClient().request<JournalEntry, JournalEntryInput>({
    method: "post",
    url: base(params.workspaceId),
    data: params.data,
  })

// Only the fields sent change (null clears the type, plan or step).
export const updateJournalEntry = async (params: {
  workspaceId: string
  entryId: string
  data: JournalEntryPatch
}): Promise<JournalEntry> =>
  await getApiClient().request<JournalEntry, JournalEntryPatch>({
    method: "patch",
    url: `${base(params.workspaceId)}/${params.entryId}`,
    data: params.data,
  })

export const deleteJournalEntry = async (params: {
  workspaceId: string
  entryId: string
}): Promise<{ status: "deleted" }> =>
  await getApiClient().request<{ status: "deleted" }>({
    method: "delete",
    url: `${base(params.workspaceId)}/${params.entryId}`,
  })

// «Фокус на тренировку»: the notes chosen for the next training, newest
// first — every unchecked one and those checked within the last day;
// `planId` = only those about that plan.
export const getJournalFocuses = async (params: {
  workspaceId: string
  planId?: string
}): Promise<JournalEntry[]> => {
  const res = await getApiClient().request<ApiTypes.GetJournalFocusOutputOutput>({
    method: "get",
    url: `${base(params.workspaceId)}/focus`,
    params: params.planId ? { planId: params.planId } : {},
  })
  return res.focuses
}

// Adds this note to the focuses (the others stay).
export const setJournalFocus = async (params: {
  workspaceId: string
  entryId: string
}): Promise<JournalEntry> =>
  await getApiClient().request<JournalEntry>({
    method: "post",
    url: `${base(params.workspaceId)}/${params.entryId}/focus`,
  })

// «Снять фокус».
export const clearJournalFocus = async (params: {
  workspaceId: string
  entryId: string
}): Promise<JournalEntry> =>
  await getApiClient().request<JournalEntry>({
    method: "delete",
    url: `${base(params.workspaceId)}/${params.entryId}/focus`,
  })

// «Проверил?» — only the current focus.
export const checkJournalFocus = async (params: {
  workspaceId: string
  entryId: string
  data: ApiTypes.CheckJournalFocusInput
}): Promise<JournalEntry> =>
  await getApiClient().request<JournalEntry, ApiTypes.CheckJournalFocusInput>({
    method: "post",
    url: `${base(params.workspaceId)}/${params.entryId}/check`,
    data: params.data,
  })

// «За неделю»: the last `days` training days at a glance.
export const getJournalSummary = async (params: {
  workspaceId: string
  days?: number
}): Promise<JournalSummary> =>
  await getApiClient().request<JournalSummary>({
    method: "get",
    url: `${base(params.workspaceId)}/summary`,
    params: { days: params.days ?? 7 },
  })
