import { fromFirstSession, type ClubVocabulary } from "@clubspace/ui-kit/brand"
import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { RootStackParamList } from "../../app/navigation"
import { showAlert } from "../../shared/alert"
import {
  approveSubscriptionFreezeRequest,
  approveSubscriptionPurchaseRequest,
  assignSubscription,
  declineSubscriptionFreezeRequest,
  declineSubscriptionPurchaseRequest,
  endSubscriptionFreeze,
  freezeSubscription,
  listMemberSubscriptions,
  listPendingPurchaseRequests,
  listPlans,
  markSubscriptionPaid,
  type MemberAbonement,
  type MemberSubscription,
  type MemberSubscriptions,
  type Plan,
  type PendingPurchaseRequest,
} from "../../shared/api/member-subscriptions"
import {
  listSaleDiscounts,
  type SaleDiscountOption,
} from "../../shared/api/sale-discounts"
import { useAuth } from "../../shared/auth-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import { subscribeInvalidation } from "../../shared/cache/cache-events"
import { choiceA11y } from "../../shared/choice-a11y"
import {
  CenteredColumn,
  DASHBOARD_WIDTH,
} from "../../shared/components/CenteredColumn"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { KeyboardAvoidingContainer } from "../../shared/components/KeyboardAvoidingContainer"
import { Pressable } from "../../shared/components/Pressable"
import { RefreshControl } from "../../shared/components/RefreshControl"
import { ResponsiveGrid } from "../../shared/components/ResponsiveGrid"
import { SplitLayout } from "../../shared/components/SplitLayout"
import { TextInput } from "../../shared/components/TextInput"
import { useToast } from "../../shared/components/Toast"
import { Switch } from "../../shared/components/Switch"
import { isFeatureEnabled } from "../../shared/feature-flags"
import { errorMessage } from "../../shared/error-message"
import { formatMoney, formatRuDay } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useKeepFocusedInputVisible } from "../../shared/use-keep-focused-input-visible"
import {
  discountedPriceText,
  oneOffLine,
  saleOptionLabel,
  saleOptionsForPlan,
} from "../payments/payment-helpers"
import { AssignTemplatesModal } from "../study-plans/AssignTemplatesModal"
import { AbonementScopeChips, hasScoped } from "./AbonementScopeChips"
import {
  canSellAbonement,
  coachAbonementActions,
  parseWholeNumber,
  pastDebts,
  sellablePlans,
} from "./coach-subscription-actions"
import {
  CLUB_PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
  type ClubPaymentMethod,
} from "./payment-method"
import { loadPaymentMethod, savePaymentMethod } from "./payment-method-store"
import {
  approvalStartYmd,
  DECLINE_COMMENT_MAX,
  requestSummary,
} from "./freeze-request-helpers"
import {
  classesWord,
  freezeExtendsText,
  freezeLine,
  freezePhase,
  localYmd,
  paymentLine,
  periodText,
  toneColor,
} from "./subscription-state"

type Props = NativeStackScreenProps<RootStackParamList, "MemberSubscription">

type Mode =
  | "pay"
  | "assign"
  | "freeze"
  | "approve"
  | "decline"
  | "purchaseDecline"
  | null

// A club discount priced for the sale in an open form.
type SaleChoice = {
  option: SaleDiscountOption
  item: SaleDiscountOption["items"][number]
}

const MAX_AMOUNT = 10_000_000
const MAX_FREEZE_DAYS = 90
const DEFAULT_FREEZE_DAYS = 7

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "активен",
  CANCELLED: "отменён",
  EXPIRED: "истёк",
  SUSPENDED: "приостановлен",
}

const planLine = (p: Plan, vocabulary: ClubVocabulary): string =>
  [
    `${p.durationDays} дн.`,
    p.classCount != null
      ? `${p.classCount} ${classesWord(p.classCount)}`
      : "безлимит",
    p.startsOnFirstVisit ? fromFirstSession(vocabulary) : null,
    p.isFreeTrial ? "пробный, один раз" : null,
  ]
    .filter(Boolean)
    .join(" · ")

/**
 * A coach's view of one student's abonements: a card per current one, and — for a
 * student of the coach's own group (the server's `permissions.canManage`) —
 * mark the payment, sell a new abonement and freeze. Money writes go straight
 * to the server and are never queued offline: a payment that "succeeded" on a
 * phone with no network and then vanished would be worse than an error.
 */
export function CoachMemberSubscriptionScreen({ navigation, route }: Props) {
  const { userId } = route.params
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const vocabulary = useVocabulary()
  const { showToast } = useToast()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const keyboardScroll = useKeepFocusedInputVisible(scrollRef)

  const [data, setData] = useState<MemberSubscriptions | null>(null)
  const [plans, setPlans] = useState<Plan[]>([])
  // The club discounts this student may get at a sale (manager only).
  const [saleOptions, setSaleOptions] = useState<SaleDiscountOption[]>([])
  const [error, setError] = useState<string | null>(null)
  // 403: the caller may not read this student at all (not an error to retry).
  const [forbidden, setForbidden] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [mode, setMode] = useState<Mode>(null)
  // The abonement a payment is being marked on: a current one or a past debt.
  const [payFor, setPayFor] = useState<MemberSubscription | null>(null)
  // The current abonement a freeze / request decision is about (by id: the
  // row is re-read from fresh data on every render).
  const [targetId, setTargetId] = useState<string | null>(null)
  // A renewal of that abonement starts here; null = a new (parallel) sale.
  const [renewFromYmd, setRenewFromYmd] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // The student's pending cash purchase request (clubs without online payments).
  const [purchase, setPurchase] = useState<PendingPurchaseRequest | null>(null)

  const [payText, setPayText] = useState("")
  const [planId, setPlanId] = useState<string | null>(null)
  const [amountText, setAmountText] = useState("")
  const [paid, setPaid] = useState(true)
  // The club discount picked in the open sell / pay form; null = none.
  const [discountId, setDiscountId] = useState<string | null>(null)
  // How a payment at the club was taken: kept across the forms of this
  // screen, starting from the last pick on this device.
  const [method, setMethod] = useState<ClubPaymentMethod>("CASH")
  const [daysText, setDaysText] = useState(String(DEFAULT_FREEZE_DAYS))
  const [reason, setReason] = useState("")
  const [approveDaysText, setApproveDaysText] = useState("")
  const [declineComment, setDeclineComment] = useState("")
  // «Выдать план» to this student (club plans live with the videos).
  const [assigning, setAssigning] = useState(false)

  const workspaceId = workspace?.workspaceId

  const load = useCallback(async () => {
    if (!workspaceId) return
    try {
      const subs = await listMemberSubscriptions({ workspaceId, userId })
      // Tariffs and discounts are only needed to sell or mark a payment,
      // which only a manager may do; so is deciding a purchase request.
      const [tariffs, discounts, pendingPurchase] = subs.permissions.canManage
        ? await Promise.all([
            listPlans({ workspaceId }).then((r) => r.data),
            listSaleDiscounts({ workspaceId, userId }).then((r) => r.options),
            listPendingPurchaseRequests({ workspaceId }).then(
              (r) => r.data.find((p) => p.userId === userId) ?? null,
            ),
          ])
        : ([[], [], null] as [
            Plan[],
            SaleDiscountOption[],
            PendingPurchaseRequest | null,
          ])
      setData(subs)
      setPlans(tariffs)
      setSaleOptions(discounts)
      setPurchase(pendingPurchase)
      setError(null)
      setForbidden(false)
    } catch (e) {
      const status = (e as { response?: { status?: unknown } }).response?.status
      if (status === 403) setForbidden(true)
      setError(errorMessage(e, "Не удалось загрузить абонемент ученика"))
    } finally {
      setLoading(false)
    }
  }, [workspaceId, userId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadPaymentMethod().then(setMethod)
  }, [])

  useEffect(() => {
    if (!workspaceId) return
    const refetch = () => void load()
    const offs = [
      subscribeInvalidation(`subscription:${workspaceId}`, refetch),
      subscribeInvalidation(`purchase-requests:${workspaceId}`, refetch),
    ]
    return () => offs.forEach((off) => off())
  }, [workspaceId, load])

  // «Написать»: the students the caller may manage here are the ones they may
  // write to (own groups for a coach; the server checks again).
  const messageName = data?.permissions.canManage ? data.memberName : null
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: messageName
        ? () => (
            <Pressable
              onPress={() =>
                navigation.navigate("ComposeClubMessage", {
                  segment: "MEMBERS",
                  memberIds: [userId],
                  audienceLabel: messageName,
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Написать сообщение"
              hitSlop={8}
              style={styles.headerButton}
            >
              <Icon
                name="chatbubble-outline"
                size={22}
                color={theme.colors.text}
              />
            </Pressable>
          )
        : undefined,
    })
  }, [navigation, messageName, userId, styles, theme])

  if (!workspace) return null

  if (loading && !data) {
    return (
      <SafeAreaView style={styles.center} edges={["bottom"]}>
        <ActivityIndicator color={theme.colors.accent} />
      </SafeAreaView>
    )
  }

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await load()
    } finally {
      setRefreshing(false)
    }
  }

  // Per render, never memoized: the device day decides what is "open".
  const now = new Date()
  const today = localYmd(now)
  const abonements = data?.abonements ?? []
  const several = abonements.length > 1
  const actionsOf = (a: MemberAbonement) =>
    coachAbonementActions(a, data!, today)
  const canManage = data?.permissions.canManage ?? false
  const canSell = data ? canSellAbonement(data, plans) : false
  const hasLive = abonements.some(
    (a) => a.classesTotal === null || (a.classesRemaining ?? 0) > 0,
  )
  // A renewal may go on any tariff; a new sale only on one that doesn't
  // collide with a live abonement of the same directions.
  const formPlans = renewFromYmd ? plans : sellablePlans(plans, abonements)
  const target = abonements.find((a) => a.id === targetId) ?? null

  const debts = data ? pastDebts(data) : []

  // A sale without a club discount and with its list price may get one at
  // payment, repriced by the server from that list price (family first).
  const payChoicesOf = (target: MemberSubscription) =>
    target.discountId === null && target.listPrice !== null
      ? saleOptionsForPlan(saleOptions, target.planId, target.listPrice)
      : []

  // Nothing preselected: the price was agreed at the sale; the coach may
  // still pick a discount here.
  const openPay = (target: MemberSubscription) => {
    setPayFor(target)
    setDiscountId(null)
    setPayText(String(target.amountPaid))
    setMode("pay")
  }

  const openAssign = (renewFrom: string | null) => {
    setRenewFromYmd(renewFrom)
    setPlanId(null)
    setDiscountId(null)
    setAmountText("")
    setPaid(true)
    setMode("assign")
  }

  // A tariff picked in the sell form: the family discount preselected when
  // the student qualifies, the amount prefilled with its price.
  const pickPlan = (p: Plan) => {
    const family = saleOptionsForPlan(saleOptions, p.id).find(
      (c) => c.option.isFamily,
    )
    setPlanId(p.id)
    setDiscountId(family?.option.discountId ?? null)
    setAmountText(String(family?.item.amount ?? p.price))
  }

  const openMode = (
    next: "freeze" | "approve" | "decline",
    on: MemberAbonement,
  ) => {
    setTargetId(on.id)
    if (next === "freeze") {
      setDaysText(String(DEFAULT_FREEZE_DAYS))
      setReason("")
    }
    if (next === "approve") {
      setApproveDaysText(String(on.freezeRequest?.days ?? DEFAULT_FREEZE_DAYS))
    }
    if (next === "decline") setDeclineComment("")
    setMode(next)
  }

  const run = async (
    action: () => Promise<unknown>,
    done: string,
    failed: string,
  ) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      setMode(null)
      showToast(done, "success")
      await load()
    } catch (e) {
      showToast(errorMessage(e, failed), "error")
    } finally {
      setBusy(false)
    }
  }

  const payAmount = parseWholeNumber(payText, { min: 0, max: MAX_AMOUNT })
  const sellAmount = parseWholeNumber(amountText, { min: 0, max: MAX_AMOUNT })
  const freezeDays = parseWholeNumber(daysText, {
    min: 1,
    max: MAX_FREEZE_DAYS,
  })

  const request = target?.freezeRequest ?? null
  // The request (or the abonement) can vanish under an open form (the student
  // cancelled, another coach decided): fall back to the buttons, not a blank panel.
  const shownMode =
    ((mode === "approve" || mode === "decline") && !request) ||
    (mode === "freeze" && !target) ||
    (mode === "purchaseDecline" && !purchase)
      ? null
      : mode
  const approveDays = parseWholeNumber(approveDaysText, {
    min: 1,
    max: MAX_FREEZE_DAYS,
  })

  const submitApprove = () => {
    if (!request || approveDays === null) return
    // Only the length is sent: the server picks the club-day start (today when
    // the requested day has passed).
    void run(
      () =>
        approveSubscriptionFreezeRequest({
          workspaceId: workspace.workspaceId,
          requestId: request.id,
          data: { days: approveDays },
        }),
      "Заморозка одобрена",
      "Не удалось одобрить заявку",
    )
  }

  const submitDecline = () => {
    if (!request) return
    const note = declineComment.trim()
    void run(
      () =>
        declineSubscriptionFreezeRequest({
          workspaceId: workspace.workspaceId,
          requestId: request.id,
          data: note ? { comment: note } : {},
        }),
      "Заявка отклонена",
      "Не удалось отклонить заявку",
    )
  }

  // Approving sells the requested tariff as a paid cash abonement at its price.
  const confirmApprovePurchase = () => {
    if (!purchase) return
    const requestId = purchase.id
    showAlert(
      "Одобрить заявку?",
      `Оформит «${purchase.planName}» как оплаченный наличными: ${formatMoney(purchase.price, purchase.currency)}.`,
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Одобрить",
          onPress: () =>
            void run(
              () =>
                approveSubscriptionPurchaseRequest({
                  workspaceId: workspace.workspaceId,
                  requestId,
                }),
              "Абонемент оформлен",
              "Не удалось одобрить заявку",
            ),
        },
      ],
    )
  }

  const openPurchaseDecline = () => {
    setDeclineComment("")
    setMode("purchaseDecline")
  }

  const submitPurchaseDecline = () => {
    if (!purchase) return
    const note = declineComment.trim()
    void run(
      () =>
        declineSubscriptionPurchaseRequest({
          workspaceId: workspace.workspaceId,
          requestId: purchase.id,
          data: note ? { comment: note } : {},
        }),
      "Заявка отклонена",
      "Не удалось отклонить заявку",
    )
  }

  const submitPay = () => {
    if (!payFor || payAmount === null) return
    void run(
      () =>
        markSubscriptionPaid({
          workspaceId: workspace.workspaceId,
          userId,
          subscriptionId: payFor.id,
          data: {
            amount: payAmount,
            method,
            ...(discountId ? { discountId } : {}),
          },
        }).then(() => savePaymentMethod(method)),
      "Оплата отмечена",
      "Не удалось отметить оплату",
    )
  }

  const submitAssign = () => {
    if (!planId || sellAmount === null) return
    void run(
      () =>
        assignSubscription({
          workspaceId: workspace.workspaceId,
          userId,
          data: {
            planId,
            amountPaid: sellAmount,
            ...(discountId ? { discountId } : {}),
            paid,
            ...(paid ? { paymentMethod: method } : {}),
            // A renewal starts the day the renewed abonement ends.
            ...(renewFromYmd ? { startDate: renewFromYmd } : {}),
          },
        }).then(() => (paid ? savePaymentMethod(method) : undefined)),
      renewFromYmd ? "Абонемент продлён" : "Абонемент оформлен",
      renewFromYmd
        ? "Не удалось продлить абонемент"
        : "Не удалось оформить абонемент",
    )
  }

  const submitFreeze = () => {
    if (!target || freezeDays === null) return
    const note = reason.trim()
    void run(
      () =>
        freezeSubscription({
          workspaceId: workspace.workspaceId,
          userId,
          subscriptionId: target.id,
          data: { days: freezeDays, ...(note ? { reason: note } : {}) },
        }),
      "Абонемент заморожен",
      "Не удалось заморозить абонемент",
    )
  }

  const confirmEndFreeze = (on: MemberAbonement) => {
    const openFreeze = actionsOf(on).openFreeze
    if (!openFreeze) return
    const freezeId = openFreeze.id
    showAlert(
      "Снять заморозку?",
      "Срок абонемента сократится на дни, которые вернутся в работу.",
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Снять",
          style: "destructive",
          onPress: () =>
            void run(
              () =>
                endSubscriptionFreeze({
                  workspaceId: workspace.workspaceId,
                  userId,
                  subscriptionId: on.id,
                  freezeId,
                }),
              "Заморозка снята",
              "Не удалось снять заморозку",
            ),
        },
      ],
    )
  }

  const requestCard = (a: MemberAbonement) => {
    const r = a.freezeRequest
    if (!r) return null
    return (
      <View key={`${a.id}:request`} style={styles.card}>
        <Text style={styles.planName}>
          {several ? `Заявка на заморозку · ${a.planName}` : "Заявка на заморозку"}
        </Text>
        <Text style={styles.freeze}>{requestSummary(r)}</Text>
        <Text style={styles.meta}>Причина: {r.reason}</Text>
        <Text style={styles.meta}>
          Отправлена {formatRuDay(localYmd(new Date(r.createdAt)))}
        </Text>
      </View>
    )
  }

  // «Весь клуб» only contrasts a club-wide abonement with scoped neighbours.
  const showClubWide = several && hasScoped(abonements)

  const abonementCard = (a: MemberAbonement) => {
    const openFreeze = actionsOf(a).openFreeze
    const freezeText = freezeLine(openFreeze, now)
    const frozenNow =
      openFreeze !== null && freezePhase(openFreeze, now) === "current"
    const payment = paymentLine(a)
    const discount = discountedPriceText(a)
    return (
      <View key={a.id} style={styles.card}>
        <Text style={styles.planName}>{a.planName}</Text>
        <AbonementScopeChips
          directions={a.directions}
          showClubWide={showClubWide}
        />
        {a.classesRemaining != null && (
          <Text style={styles.classes}>
            Осталось занятий: {a.classesRemaining}
            {a.classesTotal != null ? ` из ${a.classesTotal}` : ""}
          </Text>
        )}
        {/* «активен» on a current abonement says nothing; a freeze does. */}
        {(frozenNow || a.status !== "ACTIVE") && (
          <Text style={styles.meta}>
            Статус:{" "}
            {frozenNow ? "заморожен" : (STATUS_LABEL[a.status] ?? a.status)}
          </Text>
        )}
        <Text style={styles.meta}>Период: {periodText(a, vocabulary)}</Text>
        {openFreeze && freezeText && (
          <>
            <Text style={styles.freeze}>{freezeText}</Text>
            <Text style={styles.meta}>{freezeExtendsText(openFreeze.days)}</Text>
          </>
        )}
        <Text
          style={[styles.meta, { color: toneColor(theme.colors, payment.tone) }]}
        >
          {discount ? `${payment.text} · ${discount}` : payment.text}
        </Text>
      </View>
    )
  }

  const currentCards =
    abonements.length === 0 ? (
      <View style={styles.card}>
        <Text style={styles.meta}>Нет действующего абонемента</Text>
      </View>
    ) : (
      abonements.flatMap((a) => [abonementCard(a), requestCard(a)])
    )

  const purchaseCard = purchase && (
    <View style={styles.card}>
      <Text style={styles.planName}>Заявка на покупку абонемента</Text>
      <Text style={styles.freeze}>
        {purchase.planName} · {formatMoney(purchase.price, purchase.currency)}
      </Text>
      {purchase.comment ? (
        <Text style={styles.meta}>Комментарий: {purchase.comment}</Text>
      ) : null}
      <Text style={styles.meta}>
        Отправлена {formatRuDay(localYmd(new Date(purchase.createdAt)))}
      </Text>
    </View>
  )

  const button = (
    label: string,
    onPress: () => void,
    variant: "primary" | "secondary" = "secondary",
    disabled = false,
  ) => (
    <Pressable
      key={label}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      style={[
        variant === "primary" ? styles.primary : styles.secondary,
        (disabled || busy) && styles.disabled,
      ]}
    >
      <Text
        style={variant === "primary" ? styles.primaryText : styles.secondaryText}
      >
        {label}
      </Text>
    </Pressable>
  )

  const closeButton = button("Отмена", () => setMode(null))

  const methodPicker = (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Способ оплаты">
      {CLUB_PAYMENT_METHODS.map((m) => (
        <Pressable
          key={m}
          onPress={() => setMethod(m)}
          disabled={busy}
          {...choiceA11y("radio", method === m)}
          style={[styles.methodChip, method === m && styles.methodChipOn]}
        >
          <Text style={method === m ? styles.primaryText : styles.secondaryText}>
            {PAYMENT_METHOD_LABEL[m]}
          </Text>
        </Pressable>
      ))}
    </View>
  )

  const debtsCard =
    debts.length > 0 ? (
      <View style={styles.card}>
        <Text style={styles.planName}>
          {debts.length === 1 ? "Неоплаченный абонемент" : "Неоплаченные абонементы"}
        </Text>
        {debts.map((d) => (
          <View key={d.id} style={styles.debt}>
            <Text style={styles.meta}>
              {d.planName} · {periodText(d, vocabulary)} ·{" "}
              {formatMoney(d.amountPaid, d.currency)}
            </Text>
            {data?.permissions.canManage &&
              button("Отметить оплату", () => openPay(d))}
          </View>
        ))}
      </View>
    ) : null

  const abonementButtons = (a: MemberAbonement) => {
    const act = actionsOf(a)
    const items = [
      act.canMarkPaid && button("Отметить оплату", () => openPay(a), "primary"),
      act.renewFromYmd &&
        button("Продлить", () => openAssign(act.renewFromYmd)),
      a.freezeRequest &&
        button("Одобрить", () => openMode("approve", a), "primary"),
      a.freezeRequest && button("Отклонить", () => openMode("decline", a)),
      act.canFreeze && button("Заморозить", () => openMode("freeze", a)),
      act.canEndFreeze &&
        button("Снять заморозку", () => confirmEndFreeze(a)),
    ].filter(Boolean)
    if (items.length === 0 && !act.waitsForClasses) return null
    return (
      <View key={a.id} style={styles.form}>
        {several && <Text style={styles.label}>{a.planName}</Text>}
        <View style={styles.row}>
          {items}
          {act.waitsForClasses && (
            <Text style={styles.hint}>
              Продлить можно, когда закончатся занятия
            </Text>
          )}
        </View>
      </View>
    )
  }

  // Which abonement an open form is about, when there are several.
  const formTitle = (planName: string | undefined) =>
    several && planName ? (
      <Text style={styles.label}>Абонемент: {planName}</Text>
    ) : null

  // «Скидка»: «Без скидки» and the club discounts priced for this sale, shown
  // only when there are any. The family one comes first (preselected at a sale).
  const discountPicker = (
    choices: SaleChoice[],
    onPick: (choice: SaleChoice | null) => void,
  ) =>
    choices.length === 0 ? null : (
      <>
        <Text style={styles.label}>Скидка</Text>
        <View
          style={styles.row}
          accessibilityRole="radiogroup"
          accessibilityLabel="Скидка"
        >
          {[null, ...choices].map((c) => {
            const id = c?.option.discountId ?? null
            const on = discountId === id
            return (
              <Pressable
                key={id ?? "none"}
                onPress={() => onPick(c)}
                disabled={busy}
                {...choiceA11y("radio", on)}
                style={[styles.methodChip, on && styles.methodChipOn]}
              >
                <Text style={on ? styles.primaryText : styles.secondaryText}>
                  {c ? saleOptionLabel(c.option, c.item) : "Без скидки"}
                </Text>
              </Pressable>
            )
          })}
        </View>
        {choices.some((c) => c.option.isFamily) && (
          <Text style={styles.hint}>
            У члена семьи есть действующий абонемент
          </Text>
        )}
      </>
    )

  // The open forms' prices: a typed amount below the tariff's (or the picked
  // discount's) price shows the one-off line.
  const sellPlan = plans.find((p) => p.id === planId) ?? null
  const sellChoices = sellPlan ? saleOptionsForPlan(saleOptions, sellPlan.id) : []
  const sellChoice =
    sellChoices.find((c) => c.option.discountId === discountId) ?? null
  const sellOneOff = sellPlan
    ? oneOffLine(
        sellChoice?.item.amount ?? sellPlan.price,
        sellAmount,
        sellPlan.currency,
      )
    : null
  const payChoices = payFor ? payChoicesOf(payFor) : []
  const payChoice =
    payChoices.find((c) => c.option.discountId === discountId) ?? null
  // Without a new discount: the sale's list price less its own discount (a
  // sale from before prices were kept has none to compare with).
  const payPrice =
    payChoice?.item.amount ??
    (payFor?.listPrice != null ? payFor.listPrice - payFor.discountAmount : null)
  const payOneOff =
    payFor && payPrice !== null
      ? oneOffLine(payPrice, payAmount, payFor.currency)
      : null

  const actionsPanel = !data ? null : !canManage ? (
    <Text style={styles.hint}>
      Этот ученик не из ваших групп — управлять его абонементом может{" "}
      {vocabulary.coach.nom} группы или администратор клуба.
    </Text>
  ) : (
    <View style={styles.panel}>
      {shownMode === null && (
        <>
          {abonements.map(abonementButtons)}
          {canSell && (
            <View style={styles.row}>
              {button(
                hasLive ? "Оформить ещё абонемент" : "Оформить абонемент",
                () => openAssign(null),
              )}
            </View>
          )}
        </>
      )}
      {shownMode === null && purchase && (
        <View style={styles.form}>
          <Text style={styles.label}>Заявка: {purchase.planName}</Text>
          <View style={styles.row}>
            {button("Одобрить", confirmApprovePurchase, "primary")}
            {button("Отклонить", openPurchaseDecline)}
          </View>
          <Text style={styles.hint}>
            Одобрение оформит абонемент как оплаченный наличными
          </Text>
        </View>
      )}

      {shownMode === "pay" && payFor && (
        <View style={styles.form}>
          {formTitle(payFor.planName)}
          {discountPicker(payChoices, (c) => {
            setDiscountId(c?.option.discountId ?? null)
            setPayText(String(c?.item.amount ?? payFor.amountPaid))
          })}
          <Text style={styles.label}>
            Получено, {payFor.currency === "RUB" ? "₽" : payFor.currency}
          </Text>
          <TextInput
            value={payText}
            onChangeText={setPayText}
            keyboardType="number-pad"
            placeholder="Сумма"
            placeholderTextColor={theme.colors.muted}
            accessibilityLabel="Полученная сумма"
            style={styles.input}
          />
          {payAmount === null && (
            <Text style={styles.invalid}>Введите сумму от 0 до 10 000 000</Text>
          )}
          {payOneOff && <Text style={styles.hint}>{payOneOff}</Text>}
          <Text style={styles.label}>Способ оплаты</Text>
          {methodPicker}
          <View style={styles.row}>
            {button(
              busy ? "Сохраняю…" : "Оплачено",
              submitPay,
              "primary",
              payAmount === null,
            )}
            {closeButton}
          </View>
        </View>
      )}

      {shownMode === "assign" && (
        <View style={styles.form}>
          {renewFromYmd && (
            <Text style={styles.hint}>
              Новый абонемент начнётся {formatRuDay(renewFromYmd)}, когда
              закончится текущий
            </Text>
          )}
          {formPlans.length === 0 ? (
            <Text style={styles.hint}>
              В клубе нет тарифов — попросите администратора создать тариф
            </Text>
          ) : (
            <ResponsiveGrid columns={{ medium: 2, expanded: 2 }}>
              {formPlans.map((p) => (
                <Pressable
                  key={p.id}
                  onPress={() => pickPlan(p)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: planId === p.id }}
                  style={[styles.plan, planId === p.id && styles.planOn]}
                >
                  <Text style={styles.planTitle}>{p.name}</Text>
                  <Text style={styles.planPrice}>
                    {formatMoney(p.price, p.currency)}
                  </Text>
                  <Text style={styles.caption}>{planLine(p, vocabulary)}</Text>
                  <AbonementScopeChips
                    directions={p.directions}
                    showClubWide={hasScoped(formPlans)}
                  />
                </Pressable>
              ))}
            </ResponsiveGrid>
          )}
          {sellPlan !== null && (
            <>
              {discountPicker(sellChoices, (c) => {
                setDiscountId(c?.option.discountId ?? null)
                setAmountText(String(c?.item.amount ?? sellPlan.price))
              })}
              <Text style={styles.label}>Сумма</Text>
              <TextInput
                value={amountText}
                onChangeText={setAmountText}
                keyboardType="number-pad"
                placeholder="Сумма"
                placeholderTextColor={theme.colors.muted}
                accessibilityLabel="Сумма абонемента"
                style={styles.input}
              />
              {sellAmount === null && (
                <Text style={styles.invalid}>
                  Введите сумму от 0 до 10 000 000
                </Text>
              )}
              {sellOneOff && <Text style={styles.hint}>{sellOneOff}</Text>}
              <View style={styles.switchRow}>
                <Text style={styles.label}>Оплата получена</Text>
                <Switch
                  accessibilityLabel="Оплата получена"
                  value={paid}
                  onValueChange={setPaid}
                />
              </View>
              {paid && methodPicker}
            </>
          )}
          <View style={styles.row}>
            {button(
              busy ? "Оформляю…" : "Оформить",
              submitAssign,
              "primary",
              sellPlan === null || sellAmount === null,
            )}
            {closeButton}
          </View>
        </View>
      )}

      {shownMode === "approve" && request && (
        <View style={styles.form}>
          {formTitle(target?.planName)}
          <Text style={styles.label}>Дней заморозки (до {MAX_FREEZE_DAYS})</Text>
          <TextInput
            value={approveDaysText}
            onChangeText={setApproveDaysText}
            keyboardType="number-pad"
            accessibilityLabel="Дней заморозки"
            placeholderTextColor={theme.colors.muted}
            style={styles.input}
          />
          {approveDays === null && (
            <Text style={styles.invalid}>
              Введите число от 1 до {MAX_FREEZE_DAYS}
            </Text>
          )}
          <Text style={styles.meta}>
            Начало: {formatRuDay(approvalStartYmd(request.fromDate, today))}
          </Text>
          {request.fromDate < today && (
            <Text style={styles.hint}>
              Дата начала из заявки прошла — заморозка начнётся сегодня
            </Text>
          )}
          <View style={styles.row}>
            {button(
              busy ? "Одобряю…" : "Одобрить",
              submitApprove,
              "primary",
              approveDays === null,
            )}
            {closeButton}
          </View>
        </View>
      )}

      {shownMode === "decline" && request && (
        <View style={styles.form}>
          {formTitle(target?.planName)}
          <Text style={styles.label}>Комментарий (виден ученику)</Text>
          <TextInput
            value={declineComment}
            onChangeText={setDeclineComment}
            placeholder={`Например: приходите на ${vocabulary.session.nomPl}, обсудим`}
            placeholderTextColor={theme.colors.muted}
            maxLength={DECLINE_COMMENT_MAX}
            accessibilityLabel="Комментарий к отказу"
            style={styles.input}
          />
          <View style={styles.row}>
            {button(busy ? "Отклоняю…" : "Отклонить", submitDecline, "primary")}
            {closeButton}
          </View>
        </View>
      )}

      {shownMode === "purchaseDecline" && purchase && (
        <View style={styles.form}>
          <Text style={styles.label}>Заявка: {purchase.planName}</Text>
          <Text style={styles.label}>Комментарий (виден ученику)</Text>
          <TextInput
            value={declineComment}
            onChangeText={setDeclineComment}
            placeholder={`Например: приходите на ${vocabulary.session.nomPl}, обсудим`}
            placeholderTextColor={theme.colors.muted}
            maxLength={DECLINE_COMMENT_MAX}
            accessibilityLabel="Комментарий к отказу"
            style={styles.input}
          />
          <View style={styles.row}>
            {button(
              busy ? "Отклоняю…" : "Отклонить",
              submitPurchaseDecline,
              "primary",
            )}
            {closeButton}
          </View>
        </View>
      )}

      {shownMode === "freeze" && target && (
        <View style={styles.form}>
          {formTitle(target.planName)}
          <Text style={styles.label}>Дней заморозки (до {MAX_FREEZE_DAYS})</Text>
          <TextInput
            value={daysText}
            onChangeText={setDaysText}
            keyboardType="number-pad"
            accessibilityLabel="Дней заморозки"
            placeholderTextColor={theme.colors.muted}
            style={styles.input}
          />
          {freezeDays === null && (
            <Text style={styles.invalid}>
              Введите число от 1 до {MAX_FREEZE_DAYS}
            </Text>
          )}
          <Text style={styles.label}>Причина (видна ученику)</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="Например: травма, отпуск"
            placeholderTextColor={theme.colors.muted}
            maxLength={200}
            accessibilityLabel="Причина заморозки"
            style={styles.input}
          />
          <View style={styles.row}>
            {button(
              busy ? "Замораживаю…" : "Заморозить",
              submitFreeze,
              "primary",
              freezeDays === null,
            )}
            {closeButton}
          </View>
        </View>
      )}
    </View>
  )

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={DASHBOARD_WIDTH}>
        <KeyboardAvoidingContainer style={styles.flex}>
          <ScrollView
            ref={scrollRef}
            {...keyboardScroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={theme.colors.accent}
              />
            }
          >
            {forbidden && !data ? (
              <Text style={styles.hint}>
                Этот ученик не из ваших групп — его абонемент вам недоступен.
              </Text>
            ) : (
              error && !data && <ErrorRetry message={error} onRetry={load} />
            )}

            {data?.memberName ? (
              <View style={styles.nameRow}>
                <Text style={[styles.name, styles.flex]} numberOfLines={2}>
                  {data.memberName}
                </Text>
                {canManage && isFeatureEnabled(workspace, "videos") && (
                  <Pressable
                    onPress={() => setAssigning(true)}
                    accessibilityRole="button"
                    accessibilityLabel={`Выдать план: ${data.memberName}`}
                    style={({ pressed }) => [styles.assignButton, pressed && styles.assignPressed]}
                  >
                    <Text style={styles.assignText}>Выдать план</Text>
                  </Pressable>
                )}
              </View>
            ) : null}

            {data && (
              <SplitLayout
                stackSideFirst
                side={
                  <View style={styles.sideStack}>
                    {currentCards}
                    {purchaseCard}
                    {debtsCard}
                  </View>
                }
                main={actionsPanel}
              />
            )}
          </ScrollView>
        </KeyboardAvoidingContainer>
      </CenteredColumn>
      {assigning && workspaceId && (
        <AssignTemplatesModal
          workspaceId={workspaceId}
          audienceLabel={data?.memberName ?? "Ученик"}
          userIds={[userId]}
          onClose={() => setAssigning(false)}
        />
      )}
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    flex: { flex: 1 },
    headerButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    center: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.background,
    },
    body: { padding: theme.spacing(5), gap: theme.spacing(3) },
    name: { ...theme.typography.bodyStrong, color: theme.colors.text },
    nameRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
    },
    assignButton: {
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(1) + 2,
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    assignPressed: { opacity: 0.85 },
    assignText: { fontSize: 13, fontWeight: "600", color: theme.colors.text },
    card: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: 4,
    },
    planName: { color: theme.colors.text, fontSize: 17, fontWeight: "700" },
    classes: {
      color: theme.colors.accent,
      fontSize: 15,
      fontWeight: "700",
      marginTop: 2,
    },
    meta: { color: theme.colors.muted, fontSize: 13 },
    freeze: { color: theme.colors.accent, fontSize: 14, fontWeight: "600" },
    hint: {
      ...theme.typography.body,
      color: theme.colors.muted,
      fontSize: 13,
    },
    caption: { ...theme.typography.caption, color: theme.colors.muted },
    sideStack: { gap: theme.spacing(3) },
    debt: { gap: theme.spacing(2), marginTop: theme.spacing(2) },
    panel: { gap: theme.spacing(3) },
    form: { gap: theme.spacing(2) },
    row: { flexDirection: "row", gap: theme.spacing(2), flexWrap: "wrap" },
    switchRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    label: { ...theme.typography.bodyStrong, color: theme.colors.text },
    invalid: { ...theme.typography.caption, color: theme.colors.danger },
    input: {
      color: theme.colors.text,
      fontSize: 15,
      padding: theme.spacing(3),
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surfaceMuted,
    },
    plan: {
      padding: theme.spacing(3),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: 2,
    },
    planOn: { borderColor: theme.colors.accent, borderWidth: 2 },
    planTitle: { color: theme.colors.text, fontSize: 15, fontWeight: "700" },
    planPrice: { color: theme.colors.accent, fontSize: 14, fontWeight: "600" },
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
    methodChip: {
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceMuted,
    },
    methodChipOn: { backgroundColor: theme.colors.accent },
  })
