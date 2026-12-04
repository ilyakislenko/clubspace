import { useCallback } from "react"

import { listPlanTemplates, type PlanTemplateList } from "../../shared/api/plan-templates"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import { templatesCacheKey } from "./plan-store"

/**
 * «Планы клуба» of the club with the caller's `canManage` (every coach) and
 * the category suggestions; cached for offline viewing. `null` workspace = off.
 */
export const usePlanTemplates = (workspaceId: string | null) =>
  useCachedResource<PlanTemplateList>(
    workspaceId ? templatesCacheKey(workspaceId) : null,
    useCallback(
      async () => await listPlanTemplates({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
