import { cap } from "@clubspace/ui-kit/brand"
import React, { useCallback, useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"

import { showAlert } from "../../shared/alert"
import {
  cancelSubscriptionPurchaseRequest,
  getMyPurchaseRequestOptions,
  requestSubscriptionPurchase,
  type CashPlan,
  type MyPurchaseRequestOptions,
} from "../../shared/api/subscriptions"
import { subscribeInvalidation } from "../../shared/cache/cache-events"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Pressable } from "../../shared/components/Pressable"
import { TextInput } from "../../shared/components/TextInput"
import { useToast } from "../../shared/components/Toast"
import { errorMessage } from "../../shared/error-message"
import { formatMoney, pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import { AbonementScopeChips, hasScoped } from "./AbonementScopeChips"
import { classesWord } from "./subscription-state"

const COMMENT_MAX = 200

type Props = {
  workspaceId: string
  // Bump to re-read the options (the host's pull-to-refresh).
  reloadKey?: number
  // A request changed: the host may re-read its own data.
  onChanged?: () => void
}

// «30 дней» / «12 занятий · 30 дней».
const cashPlanTerms = (plan: CashPlan): string => {
  const days = `${plan.durationDays} ${pluralRu(plan.durationDays, "день", "дня", "дней")}`
  return plan.classCount != null
    ? `${plan.classCount} ${classesWord(plan.classCount)} · ${days}`
    : days
}

/**
 * «Купить абонемент» for a club that takes no online payments: the tariffs
 * the member may ask for and the request itself — the coach sells the tariff
 * (paid in cash at a class) by approving it. Hidden when the club offers no
 * cash requests and nothing is pending (the server keeps this off whenever
 * «Оплатить онлайн» is the buy path). Writes are never queued offline.
 */
export function PurchaseRequestSection({
  workspaceId,
  reloadKey,
  onChanged,
}: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { coach, session } = useVocabulary()
  const { showToast } = useToast()

  const [options, setOptions] = useState<MyPurchaseRequestOptions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openPlanId, setOpenPlanId] = useState<string | null>(null)
  const [comment, setComment] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setOptions(await getMyPurchaseRequestOptions({ workspaceId }))
      setError(null)
    } catch (e) {
      setError(errorMessage(e, "Не удалось загрузить тарифы"))
    }
  }, [workspaceId])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  // The coach's decision arrives over realtime.
  useEffect(() => {
    const refetch = () => void load()
    const offs = [
      subscribeInvalidation(`purchase-requests:${workspaceId}`, refetch),
      subscribeInvalidation(`subscription:${workspaceId}`, refetch),
    ]
    return () => offs.forEach((off) => off())
  }, [load, workspaceId])

  const changed = () => {
    void load()
    onChanged?.()
  }

  const openForm = (planId: string) => {
    setComment("")
    setOpenPlanId(planId)
  }

  const send = async (planId: string) => {
    if (busy) return
    setBusy(true)
    try {
      const note = comment.trim()
      await requestSubscriptionPurchase({
        workspaceId,
        data: { planId, ...(note ? { comment: note } : {}) },
      })
      setOpenPlanId(null)
      showToast(`Заявка отправлена ${coach.dat}`, "success")
    } catch (e) {
      showToast(errorMessage(e, "Не удалось отправить заявку"), "error")
    } finally {
      setBusy(false)
      // Either way the state may have moved (a request already exists).
      changed()
    }
  }

  const confirmCancel = (requestId: string) => {
    showAlert("Отменить заявку?", `${cap(coach.nom)} её больше не увидит.`, [
      { text: "Оставить", style: "cancel" },
      {
        text: "Отменить заявку",
        style: "destructive",
        onPress: () => {
          void (async () => {
            if (busy) return
            setBusy(true)
            try {
              await cancelSubscriptionPurchaseRequest({ workspaceId, requestId })
              showToast("Заявка отменена", "success")
            } catch (e) {
              showToast(errorMessage(e, "Не удалось отменить заявку"), "error")
            } finally {
              setBusy(false)
              changed()
            }
          })()
        },
      },
    ])
  }

  if (error && !options) {
    return <ErrorRetry message={error} onRetry={() => void load()} />
  }
  if (!options) return null

  const { available, plans, request } = options
  const pending = request?.status === "PENDING" ? request : null
  const declined = request?.status === "DECLINED" ? request : null
  if (!available && !pending && !declined) return null

  return (
    <View style={styles.root}>
      {pending ? (
        <View style={styles.card}>
          <Text style={styles.title}>Заявка на абонемент</Text>
          <Text style={styles.status}>
            Заявка отправлена {coach.dat} — оплатите наличными на {session.prep}
          </Text>
          <Text style={styles.line}>
            {pending.planName} · {formatMoney(pending.price, pending.currency)}
          </Text>
          {pending.comment ? (
            <Text style={styles.meta}>Комментарий: {pending.comment}</Text>
          ) : null}
          <View style={styles.row}>
            <Pressable
              onPress={() => confirmCancel(pending.id)}
              disabled={busy}
              accessibilityRole="button"
              style={[styles.secondary, busy && styles.disabled]}
            >
              <Text style={styles.secondaryText}>Отменить</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          {declined && (
            <Text style={styles.meta}>
              Заявка на «{declined.planName}» отклонена
              {declined.decisionComment
                ? `. ${declined.decidedByName ?? cap(coach.nom)}: «${declined.decisionComment}»`
                : ""}
            </Text>
          )}
          {available && plans.length > 0 && (
            <>
              <Text style={styles.header}>Купить абонемент</Text>
              {plans.map((plan) => {
                const open = openPlanId === plan.id
                return (
                  <View key={plan.id} style={styles.card}>
                    <View style={styles.planHead}>
                      <Text style={styles.planName}>{plan.name}</Text>
                      <Text style={styles.price}>
                        {formatMoney(plan.price, plan.currency)}
                      </Text>
                    </View>
                    <AbonementScopeChips
                      directions={plan.directions}
                      showClubWide={hasScoped(plans)}
                    />
                    <Text style={styles.meta}>{cashPlanTerms(plan)}</Text>
                    {plan.description ? (
                      <Text style={styles.description}>{plan.description}</Text>
                    ) : null}
                    {plan.blockedReason ? (
                      <Text style={styles.blocked}>{plan.blockedReason}</Text>
                    ) : null}
                    {open ? (
                      <>
                        <TextInput
                          value={comment}
                          onChangeText={setComment}
                          placeholder={`Комментарий для ${coach.gen} (необязательно)`}
                          placeholderTextColor={theme.colors.muted}
                          maxLength={COMMENT_MAX}
                          accessibilityLabel="Комментарий к заявке"
                          style={styles.input}
                        />
                        <View style={styles.row}>
                          <Pressable
                            onPress={() => void send(plan.id)}
                            disabled={busy}
                            accessibilityRole="button"
                            style={[styles.primary, busy && styles.disabled]}
                          >
                            <Text style={styles.primaryText}>
                              {busy ? "Отправляю…" : `Отправить ${coach.dat}`}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => setOpenPlanId(null)}
                            disabled={busy}
                            accessibilityRole="button"
                            style={styles.secondary}
                          >
                            <Text style={styles.secondaryText}>Отмена</Text>
                          </Pressable>
                        </View>
                      </>
                    ) : (
                      <View style={styles.row}>
                        <Pressable
                          onPress={() => openForm(plan.id)}
                          disabled={!!plan.blockedReason || busy}
                          accessibilityRole="button"
                          accessibilityLabel={`Оставить заявку: ${plan.name}`}
                          style={[
                            styles.primary,
                            (!!plan.blockedReason || busy) && styles.disabled,
                          ]}
                        >
                          <Text style={styles.primaryText}>Оставить заявку</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                )
              })}
              <Text style={styles.hint}>
                {cap(coach.nom)} оформит абонемент, когда вы оплатите его
                наличными на {session.prep}.
              </Text>
            </>
          )}
        </>
      )}
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing(2) },
    header: { ...theme.typography.bodyStrong, color: theme.colors.text },
    card: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: theme.spacing(2),
    },
    title: { color: theme.colors.text, fontSize: 17, fontWeight: "700" },
    planHead: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "baseline",
      gap: theme.spacing(2),
    },
    planName: {
      flex: 1,
      color: theme.colors.text,
      fontSize: 16,
      fontWeight: "700",
    },
    price: { color: theme.colors.accent, fontSize: 16, fontWeight: "700" },
    line: { color: theme.colors.accent, fontSize: 14, fontWeight: "600" },
    meta: { color: theme.colors.muted, fontSize: 13 },
    status: { color: theme.colors.text, fontSize: 14, fontWeight: "600" },
    description: { color: theme.colors.text, fontSize: 13 },
    blocked: { color: theme.colors.accent, fontSize: 13, fontWeight: "600" },
    hint: { color: theme.colors.muted, fontSize: 12 },
    row: { flexDirection: "row", gap: theme.spacing(2), flexWrap: "wrap" },
    input: {
      color: theme.colors.text,
      fontSize: 15,
      padding: theme.spacing(3),
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surfaceMuted,
    },
    primary: {
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.accent,
    },
    primaryText: {
      color: theme.colors.accentText,
      fontSize: 14,
      fontWeight: "600",
    },
    secondary: {
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceMuted,
    },
    secondaryText: {
      color: theme.colors.text,
      fontSize: 14,
      fontWeight: "600",
    },
    disabled: { opacity: 0.5 },
  })
