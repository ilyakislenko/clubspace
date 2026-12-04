"use client"

import { MoreHorizontal } from "lucide-react"
import { useEffect, useState } from "react"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@clubspace/ui-kit/ui"

import {
  deletePlanTemplate,
  getPlanTemplate,
  updatePlanTemplate,
  type PlanTemplate,
} from "../../shared/api/plan-templates"
import { FORM_LIMITS } from "../../shared/lib/contract-limits"
import { errorMessage } from "../../shared/lib/error-message"
import { inputClsFull } from "../../shared/lib/input-class"
import { confirmLeave, sameData, useDirtyGuard } from "../../shared/lib/use-dirty-guard"
import { confirmDialog } from "../../shared/ui/confirm-dialog"
import { isStaleUpdate, StaleUpdateNotice } from "../../shared/ui/stale-update-notice"
import { formatTimeRange } from "./plan-template-view"

const L = FORM_LIMITS.planTemplate

type Form = { title: string; description: string; category: string }

const formOf = (t: PlanTemplate): Form => ({
  title: t.title,
  description: t.description ?? "",
  category: t.category ?? "",
})

// One club template in a side panel: its items (read-only — they are edited
// in the app, where the template is made from a plan) and, for staff, the
// title, description and category. A save sends the version the panel loaded;
// while the form differs from it, leaving asks first.
export function PlanTemplateSheet({
  workspaceId,
  templateId,
  canManage,
  categorySuggestions,
  onClose,
  onOpenTemplate,
  onAssign,
  onChanged,
}: {
  workspaceId: string
  // The template shown; null = the panel is closed.
  templateId: string | null
  canManage: boolean
  categorySuggestions: readonly string[]
  onClose: () => void
  // «Дальше → …» and the counter template open that template here.
  onOpenTemplate: (templateId: string) => void
  onAssign: (template: PlanTemplate) => void
  // After a save or a delete: the list reloads.
  onChanged: () => void
}) {
  const open = templateId !== null
  // The template as last read: the form starts from it and a save sends its
  // `updatedAt`.
  const [current, setCurrent] = useState<PlanTemplate | null>(null)
  const [form, setForm] = useState<Form>({ title: "", description: "", category: "" })
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [titleError, setTitleError] = useState<string | null>(null)
  const [stale, setStale] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!templateId) return
    let alive = true
    setCurrent(null)
    setLoadError(null)
    setError(null)
    setTitleError(null)
    setStale(null)
    getPlanTemplate({ workspaceId, templateId })
      .then((t) => {
        if (!alive) return
        setCurrent(t)
        setForm(formOf(t))
      })
      .catch((err) => alive && setLoadError(errorMessage(err, "Не удалось загрузить шаблон")))
    return () => {
      alive = false
    }
  }, [workspaceId, templateId])

  const dirty = open && canManage && current !== null && !sameData(form, formOf(current))
  useDirtyGuard(dirty)

  const requestClose = async () => {
    if (await confirmLeave()) onClose()
  }
  const openOther = async (id: string) => {
    if (await confirmLeave()) onOpenTemplate(id)
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!current) return
    const title = form.title.trim()
    if (!title) {
      setTitleError("Введите название")
      return
    }
    setTitleError(null)
    setSaving(true)
    setError(null)
    setStale(null)
    try {
      const saved = await updatePlanTemplate({
        workspaceId,
        templateId: current.id,
        data: {
          title,
          description: form.description.trim() || null,
          category: form.category.trim() || null,
          expectedUpdatedAt: current.updatedAt,
        },
      })
      setCurrent(saved)
      setForm(formOf(saved))
      onChanged()
    } catch (err) {
      if (isStaleUpdate(err)) setStale(err)
      else setError(errorMessage(err, "Не удалось сохранить шаблон"))
    } finally {
      setSaving(false)
    }
  }

  // «Обновить» after a 409: the stored template replaces the draft.
  const reload = async () => {
    if (!current) return
    try {
      const fresh = await getPlanTemplate({ workspaceId, templateId: current.id })
      setCurrent(fresh)
      setForm(formOf(fresh))
      setStale(null)
      setError(null)
    } catch (err) {
      setError(errorMessage(err, "Не удалось загрузить шаблон"))
    }
  }

  const remove = async () => {
    if (!current) return
    const ok = await confirmDialog({
      title: `Удалить шаблон «${current.title}»?`,
      description:
        "Шаблон пропадёт из списка клуба. Участники, которым его выдали, сохранят свои копии плана.",
      destructive: true,
    })
    if (!ok) return
    setSaving(true)
    setError(null)
    try {
      await deletePlanTemplate({ workspaceId, templateId: current.id })
      onChanged()
      onClose()
    } catch (err) {
      setError(errorMessage(err, "Не удалось удалить шаблон"))
    } finally {
      setSaving(false)
    }
  }

  const assign = async () => {
    if (current && (await confirmLeave())) onAssign(current)
  }

  const items = current ? [...current.items].sort((a, b) => a.position - b.position) : []

  return (
    <Sheet open={open} onOpenChange={(next) => !next && void requestClose()}>
      <SheetContent className="flex w-full flex-col gap-6 sm:max-w-lg">
        <SheetHeader>
          <div className="flex items-start gap-2 pr-6">
            <SheetTitle className="flex-1">{current?.title ?? "Шаблон плана"}</SheetTitle>
            {current && canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    disabled={saving}
                    aria-label={`Действия с шаблоном «${current.title}»`}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => void remove()}
                  >
                    Удалить
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <SheetDescription className="sr-only">
            Пункты шаблона, его название, описание и категория
          </SheetDescription>
        </SheetHeader>

        {loadError ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {loadError}
          </p>
        ) : !current ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg border border-border bg-muted" />
            ))}
          </div>
        ) : (
          <form
            id="plan-template-form"
            onSubmit={submit}
            className="flex flex-1 flex-col gap-5 overflow-y-auto text-sm"
          >
            {canManage ? (
              <>
                <label className="space-y-1">
                  <span className="text-xs text-muted-foreground">Название</span>
                  <input
                    className={inputClsFull}
                    maxLength={L.title.max}
                    value={form.title}
                    onChange={(e) => set("title", e.target.value)}
                  />
                  {titleError && <span className="block text-xs text-destructive">{titleError}</span>}
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-muted-foreground">Описание</span>
                  <textarea
                    className={inputClsFull}
                    rows={3}
                    maxLength={L.description.max}
                    value={form.description}
                    onChange={(e) => set("description", e.target.value)}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-muted-foreground">Категория</span>
                  <input
                    className={inputClsFull}
                    list="plan-template-categories"
                    placeholder="Без категории — в конце списка"
                    maxLength={L.category.max}
                    value={form.category}
                    onChange={(e) => set("category", e.target.value)}
                  />
                  <datalist id="plan-template-categories">
                    {categorySuggestions.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
              </>
            ) : (
              current.description && <p className="whitespace-pre-wrap">{current.description}</p>
            )}

            {current.counterTemplate && (
              <p>
                <span className="text-muted-foreground">Если это делают со мной → </span>
                <button
                  type="button"
                  className="font-medium text-primary hover:underline"
                  onClick={() => current.counterTemplate && void openOther(current.counterTemplate.id)}
                >
                  {current.counterTemplate.title}
                </button>
              </p>
            )}

            <section className="space-y-2">
              <h3 className="text-xs font-medium uppercase text-muted-foreground">Пункты</h3>
              {items.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-muted-foreground">
                  В шаблоне пока нет пунктов.
                </p>
              ) : (
                <ol className="space-y-2">
                  {items.map((item, index) => (
                    <li key={item.id} className="rounded-lg border border-border bg-card p-3">
                      <div className="flex items-start gap-2">
                        <span className="w-5 shrink-0 tabular-nums text-muted-foreground">
                          {index + 1}.
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{item.title || item.video?.title}</span>
                            {item.branch && (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                {item.branch}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {item.video && item.accessible ? item.video.title : "Видео недоступно"}
                            <span className="tabular-nums">
                              {" · "}
                              {formatTimeRange(item.startSec, item.endSec)}
                            </span>
                          </p>
                          {item.note && <p className="whitespace-pre-wrap">{item.note}</p>}
                          {item.nextTemplate && (
                            <p>
                              <span className="text-muted-foreground">Дальше → </span>
                              <button
                                type="button"
                                className="font-medium text-primary hover:underline"
                                onClick={() => item.nextTemplate && void openOther(item.nextTemplate.id)}
                              >
                                {item.nextTemplate.title}
                              </button>
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              <p className="text-xs text-muted-foreground">
                Пункты меняются в мобильном приложении: в своём плане — «Обновить шаблон».
              </p>
            </section>

            {error && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
                {error}
              </p>
            )}
            {stale !== null && <StaleUpdateNotice error={stale} onReload={reload} />}
          </form>
        )}

        <SheetFooter>
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {current && canManage && (
              <Button
                type="button"
                variant="secondary"
                className="mr-auto"
                disabled={saving}
                onClick={() => void assign()}
              >
                Выдать
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={() => void requestClose()} disabled={saving}>
              {canManage ? "Отмена" : "Закрыть"}
            </Button>
            {current && canManage && (
              <Button type="submit" form="plan-template-form" disabled={saving || !dirty}>
                {saving ? "Сохранение…" : "Сохранить"}
              </Button>
            )}
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
