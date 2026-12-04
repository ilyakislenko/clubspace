"use client"

import { ChevronDown, ChevronUp } from "lucide-react"
import { useParams } from "next/navigation"
import { useEffect, useState } from "react"

import { Button } from "@clubspace/ui-kit/ui"

import {
  listPlanTemplates,
  reorderPlanTemplates,
  type PlanTemplateList,
} from "../../../../../shared/api/plan-templates"
import { errorMessage } from "../../../../../shared/lib/error-message"
import { AssignPlanTemplatesSheet } from "../../../../../features/plan-templates/AssignPlanTemplatesSheet"
import { PlanTemplateSheet } from "../../../../../features/plan-templates/PlanTemplateSheet"
import {
  applyOrder,
  groupByCategory,
  itemCountLabel,
  moveWithinCategory,
} from "../../../../../features/plan-templates/plan-template-view"

export default function PlanTemplatesPage() {
  const params = useParams<{ workspaceId: string }>()
  const workspaceId = params?.workspaceId

  const [list, setList] = useState<PlanTemplateList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reordering, setReordering] = useState(false)
  // The template open in the side panel.
  const [openId, setOpenId] = useState<string | null>(null)
  // The templates «Выдать» was opened with; null = the panel is closed.
  const [assignIds, setAssignIds] = useState<string[] | null>(null)

  const refresh = async () => {
    if (!workspaceId) return
    try {
      setList(await listPlanTemplates({ workspaceId }))
      setError(null)
    } catch (err) {
      setError(errorMessage(err, "Не удалось загрузить шаблоны"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId])

  const templates = list?.items ?? []
  const canManage = list?.canManage ?? false

  // «Выше» / «Ниже»: shown at once, the whole order sent; a refusal reloads.
  const move = async (id: string, step: -1 | 1) => {
    if (!workspaceId || !list) return
    const order = moveWithinCategory(templates, id, step)
    if (!order) return
    setList({ ...list, items: applyOrder(templates, order) })
    setReordering(true)
    try {
      await reorderPlanTemplates({ workspaceId, templateIds: order })
    } catch (err) {
      setError(errorMessage(err, "Не удалось изменить порядок"))
      await refresh()
    } finally {
      setReordering(false)
    }
  }

  const groups = groupByCategory(templates)

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Шаблоны планов</h1>
        <p className="text-sm text-muted-foreground">
          Готовые планы клуба: видео по порядку, с отрезками и заметками. Выдайте их участникам или
          группам — каждый получит свою копию в «Мои планы».
        </p>
      </div>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg border border-border bg-muted" />
          ))}
        </div>
      ) : templates.length === 0 ? (
        !error && (
          <div className="space-y-1 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            <p>Шаблонов пока нет.</p>
            <p>
              Их делают в мобильном приложении: откройте свой план и нажмите «Сделать шаблоном
              клуба». Шаблон появится здесь.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.category ?? ""} className="space-y-2">
              <h2 className="text-sm font-medium text-muted-foreground">{group.label}</h2>
              <ul className="space-y-2">
                {group.items.map((t, index) => (
                  <li key={t.id} className="rounded-lg border border-border bg-card">
                    <div className="flex items-start gap-3 p-4">
                      <button
                        type="button"
                        className="block min-w-0 flex-1 text-left hover:opacity-80"
                        onClick={() => setOpenId(t.id)}
                      >
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-semibold">{t.title}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {itemCountLabel(t.itemCount)}
                          </span>
                        </span>
                        {t.description && (
                          <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">
                            {t.description}
                          </span>
                        )}
                      </button>
                      {canManage && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={`Выше: «${t.title}»`}
                            disabled={reordering || index === 0}
                            onClick={() => void move(t.id, -1)}
                          >
                            <ChevronUp className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={`Ниже: «${t.title}»`}
                            disabled={reordering || index === group.items.length - 1}
                            onClick={() => void move(t.id, 1)}
                          >
                            <ChevronDown className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setAssignIds([t.id])}
                          >
                            Выдать
                          </Button>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {workspaceId && (
        <>
          <PlanTemplateSheet
            workspaceId={workspaceId}
            templateId={openId}
            canManage={canManage}
            categorySuggestions={list?.categorySuggestions ?? []}
            onClose={() => setOpenId(null)}
            onOpenTemplate={setOpenId}
            onAssign={(template) => {
              setOpenId(null)
              setAssignIds([template.id])
            }}
            onChanged={() => void refresh()}
          />
          <AssignPlanTemplatesSheet
            workspaceId={workspaceId}
            open={assignIds !== null}
            templates={templates}
            initialTemplateIds={assignIds ?? []}
            onClose={() => setAssignIds(null)}
            onAssigned={() => void refresh()}
          />
        </>
      )}
    </div>
  )
}
