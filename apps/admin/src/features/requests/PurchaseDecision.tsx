"use client"

import { useState } from "react"

import { Button, Label, Textarea } from "@clubspace/ui-kit/ui"

import {
  approveSubscriptionPurchaseRequest,
  declineSubscriptionPurchaseRequest,
} from "../../shared/api/subscriptions"
import { FORM_LIMITS } from "../../shared/lib/contract-limits"
import { confirmLeave, useDirtyGuard } from "../../shared/lib/use-dirty-guard"
import { formatAmount } from "../subscriptions/subscription-display"
import { ErrorNote, Fact, Facts, useDecision, type DecisionProps } from "./decision-kit"
import { formatSentAt } from "./request-view"

const DECLINE = FORM_LIMITS.purchase.declineComment

/**
 * «Покупка абонемента» (a club without online payments): approve sells the
 * tariff as a paid cash abonement at its price, or decline with a comment the
 * member sees.
 */
export function PurchaseDecision(props: DecisionProps) {
  const { workspaceId, request } = props
  const purchase = request.purchase
  const [mode, setMode] = useState<"view" | "decline">("view")
  const [comment, setComment] = useState("")
  const { busy, error, decide } = useDecision(props)

  useDirtyGuard(mode === "decline" && comment.trim() !== "")

  if (!purchase) return null

  const cancelDecline = async () => {
    if (await confirmLeave()) {
      setMode("view")
      setComment("")
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Facts>
        <Fact label="Тариф">{purchase.planName}</Fact>
        <Fact label="Цена">{formatAmount(purchase.price, purchase.currency)}</Fact>
        {purchase.comment && <Fact label="Комментарий">{purchase.comment}</Fact>}
        <Fact label="Отправлена">{formatSentAt(request.createdAt, new Date())}</Fact>
      </Facts>

      {error && <ErrorNote message={error} />}

      {mode === "view" && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            Абонемент будет оформлен как оплаченный наличными
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void decide(
                  () =>
                    approveSubscriptionPurchaseRequest({
                      workspaceId,
                      requestId: request.requestId,
                    }),
                  "Не удалось одобрить заявку",
                )
              }
            >
              {busy ? "Оформляем…" : "Одобрить"}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setMode("decline")}>
              Отклонить
            </Button>
          </div>
        </div>
      )}

      {mode === "decline" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void decide(
              () =>
                declineSubscriptionPurchaseRequest({
                  workspaceId,
                  requestId: request.requestId,
                  data: { comment: comment.trim() || undefined },
                }),
              "Не удалось отклонить заявку",
            )
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="purchase-decline-comment">Комментарий (увидит ученик)</Label>
            <Textarea
              id="purchase-decline-comment"
              rows={3}
              value={comment}
              maxLength={DECLINE.max}
              disabled={busy}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? "Отклоняем…" : "Отклонить заявку"}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void cancelDecline()}>
              Отмена
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
