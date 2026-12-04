"use client"

import { X } from "lucide-react"
import { useEffect, useState } from "react"

import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@clubspace/ui-kit/ui"
import { cn } from "@clubspace/ui-kit/util"

import { listGroups, type GroupSummary } from "../../shared/api/groups"
import { fetchMe } from "../../shared/api/me"
import type { WorkspaceMember } from "../../shared/api/members"
import {
  assignPlanTemplates,
  type PlanTemplateAssignResult,
  type PlanTemplateSummary,
} from "../../shared/api/plan-templates"
import { FORM_LIMITS } from "../../shared/lib/contract-limits"
import { errorMessage } from "../../shared/lib/error-message"
import { groupOptionLabel } from "../../shared/lib/group-label"
import { isSportLead } from "../../shared/lib/permissions"
import { confirmLeave, useDirtyGuard } from "../../shared/lib/use-dirty-guard"
import { useMyMembership } from "../../shared/lib/use-my-membership"
import { toggleId } from "../directions/direction-scope"
import { formatMemberLabel } from "../groups/helpers"
import { MemberSearchPicker } from "../groups/MemberSearchPicker"
import { assignResultText } from "./plan-template-view"

const L = FORM_LIMITS.planTemplateAssign

const chipClass = (active: boolean) =>
  cn(
    "rounded-full border px-3 py-1 text-xs font-medium transition",
    active
      ? "border-primary bg-primary/10 text-primary"
      : "border-border bg-muted/30 text-muted-foreground hover:bg-muted/50",
  )

// «Выдать»: copies of the chosen templates go to the chosen members and to
// everyone in the chosen groups (each gets a notification). A coach or a
// direction manager hands out only to their own groups and their members
// (server rule), so only those groups are offered.
export function AssignPlanTemplatesSheet({
  workspaceId,
  open,
  templates,
  initialTemplateIds,
  onClose,
  onAssigned,
}: {
  workspaceId: string
  open: boolean
  templates: readonly PlanTemplateSummary[]
  // Chosen when the panel opens.
  initialTemplateIds: readonly string[]
  onClose: () => void
  onAssigned: () => void
}) {
  const membership = useMyMembership(workspaceId)
  const lead = isSportLead(membership)
  const managed = membership?.managedDirectionIds ?? []
  const [groups, setGroups] = useState<GroupSummary[]>([])
  const [meId, setMeId] = useState<string | null>(null)
  const [templateIds, setTemplateIds] = useState<string[]>([])
  const [members, setMembers] = useState<WorkspaceMember[]>([])
  const [groupIds, setGroupIds] = useState<string[]>([])
  const [result, setResult] = useState<PlanTemplateAssignResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // One per hand-out: a retry after a failed send repeats it, so the server
  // does not notify the members twice. New on each opening and after success.
  const [operationId, setOperationId] = useState(() => crypto.randomUUID())

  // Each opening starts from the templates it was opened with.
  useEffect(() => {
    if (!open) return
    setTemplateIds([...initialTemplateIds])
    setMembers([])
    setGroupIds([])
    setResult(null)
    setError(null)
    setOperationId(crypto.randomUUID())
    listGroups({ workspaceId })
      .then((res) => setGroups(res.data))
      .catch(() => setGroups([]))
    void fetchMe()
      .then((me) => setMeId(me.id))
      .catch(() => undefined)
    // `initialTemplateIds` is read at the opening edge, on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspaceId])

  const offeredGroups = lead
    ? groups
    : groups.filter(
        (g) =>
          g.coaches.some((c) => c.userId === meId) ||
          (g.direction !== null && managed.includes(g.direction.id)),
      )

  const dirty = open && result === null && (members.length > 0 || groupIds.length > 0)
  useDirtyGuard(dirty)

  const requestClose = async () => {
    if (await confirmLeave()) onClose()
  }

  const ready = templateIds.length > 0 && (members.length > 0 || groupIds.length > 0)

  const submit = async () => {
    if (!ready) return
    setSending(true)
    setError(null)
    try {
      const answer = await assignPlanTemplates({
        workspaceId,
        data: {
          templateIds,
          userIds: members.map((m) => m.userId),
          groupIds,
          operationId,
        },
      })
      setResult(answer)
      setOperationId(crypto.randomUUID())
      onAssigned()
    } catch (err) {
      setError(errorMessage(err, "Не удалось выдать план"))
    } finally {
      setSending(false)
    }
  }

  const chosenIds = new Set(members.map((m) => m.userId))

  return (
    <Sheet open={open} onOpenChange={(next) => !next && void requestClose()}>
      <SheetContent className="flex w-full flex-col gap-6 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Выдать план</SheetTitle>
          <SheetDescription>
            Каждый получит свою копию в «Мои планы» и уведомление. У кого план уже есть — он
            обновится.
          </SheetDescription>
        </SheetHeader>

        {result ? (
          <div className="flex-1 space-y-3 text-sm">
            <p role="status" className="rounded-md border border-border bg-muted/40 px-3 py-2">
              {assignResultText(result)}
            </p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto text-sm">
            <section className="space-y-2">
              <h3 className="text-xs text-muted-foreground">Шаблоны</h3>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Шаблоны">
                {templates.map((t) => {
                  const active = templateIds.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      disabled={!active && templateIds.length >= L.templateIds.max}
                      onClick={() => setTemplateIds(toggleId(templateIds, t.id))}
                      className={chipClass(active)}
                    >
                      {t.title}
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-xs text-muted-foreground">Участники</h3>
              <MemberSearchPicker
                workspaceId={workspaceId}
                excludeIds={chosenIds}
                disabled={sending || members.length >= L.userIds.max}
                onPick={(m) => setMembers((prev) => [...prev, m])}
              />
              {members.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {members.map((m) => (
                    <li
                      key={m.userId}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/30 py-0.5 pl-3 pr-1 text-xs"
                    >
                      {formatMemberLabel(m)}
                      <button
                        type="button"
                        aria-label={`Убрать ${formatMemberLabel(m)}`}
                        className="rounded-full p-0.5 text-muted-foreground hover:bg-muted"
                        onClick={() =>
                          setMembers((prev) => prev.filter((p) => p.userId !== m.userId))
                        }
                      >
                        <X className="size-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {offeredGroups.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs text-muted-foreground">Группы — всем, кто в них</h3>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Группы">
                  {offeredGroups.map((g) => {
                    const active = groupIds.includes(g.id)
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={active}
                        disabled={!active && groupIds.length >= L.groupIds.max}
                        onClick={() => setGroupIds(toggleId(groupIds, g.id))}
                        className={chipClass(active)}
                      >
                        {groupOptionLabel(g)}
                      </button>
                    )
                  })}
                </div>
              </section>
            )}

            {error && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        <SheetFooter>
          <div className="flex w-full items-center justify-end gap-2">
            {result ? (
              <Button type="button" onClick={onClose}>
                Готово
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void requestClose()}
                  disabled={sending}
                >
                  Отмена
                </Button>
                <Button type="button" onClick={() => void submit()} disabled={sending || !ready}>
                  {sending ? "Выдаём…" : "Выдать"}
                </Button>
              </>
            )}
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
