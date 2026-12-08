import React, { useCallback, useMemo, useState } from "react"
import { ActivityIndicator, StyleSheet, Text, View } from "react-native"

import { listMyStudyPlans, type StudyPlan } from "../../shared/api/study-plans"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import { Chevron } from "../../shared/components/Chevron"
import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { loadStudyPlan, plansCacheKey } from "../study-plans/plan-store"
import { groupPlanItems } from "../study-plans/plan-tree"
import { type JournalPosition, positionLabel } from "./journal-format"
import { suggestPlans } from "./suggest-plans"

/**
 * «Позиция» of a note: one quiet row; a tap opens a sheet with the member's
 * plans (the one matching the note's text on top), then that plan's steps
 * grouped by situation. Renders nothing while the member has no plans.
 */
export function PositionField({
  workspaceId,
  text,
  value,
  onChange,
  disabled = false,
}: {
  workspaceId: string
  // The note so far, for the suggestion.
  text: string
  value: JournalPosition | null
  onChange: (value: JournalPosition | null) => void
  disabled?: boolean
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const plans = useCachedResource(
    plansCacheKey(workspaceId),
    useCallback(async () => await listMyStudyPlans({ workspaceId }), [workspaceId]),
  )
  const sheet = useSheetAction()
  const list = plans.data?.items ?? []
  if (list.length === 0 && !value) return null

  return (
    <>
      <Pressable
        onPress={sheet.open}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={value ? `Позиция: ${positionLabel(value)}. Изменить` : "Выбрать позицию"}
        style={styles.field}
      >
        <Icon name="git-branch-outline" size={16} color={theme.colors.muted} />
        <Text style={value ? styles.value : styles.placeholder} numberOfLines={1}>
          {value ? positionLabel(value) : "Позиция"}
        </Text>
        <Chevron style={styles.chev} />
      </Pressable>
      {sheet.mounted && (
        <PositionSheet
          workspaceId={workspaceId}
          text={text}
          plans={list}
          value={value}
          onPick={(picked) => sheet.apply(() => onChange(picked))}
          sheetProps={sheet.sheetProps}
        />
      )}
    </>
  )
}

type PlanRow = { id: string; title: string; branches: readonly string[] }

function PositionSheet({
  workspaceId,
  text,
  plans,
  value,
  onPick,
  sheetProps,
}: {
  workspaceId: string
  text: string
  plans: readonly { id: string; title: string; branches?: readonly string[] }[]
  value: JournalPosition | null
  onPick: (value: JournalPosition | null) => void
  sheetProps: { visible: boolean; onClose: () => void; onDismiss: () => void }
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  // A list cached before `branches` existed has none: no situations to match.
  const rows: PlanRow[] = useMemo(
    () => plans.map((p) => ({ id: p.id, title: p.title, branches: p.branches ?? [] })),
    [plans],
  )
  const suggested = useMemo(() => suggestPlans(text, rows)[0] ?? null, [text, rows])
  const [open, setOpen] = useState<{ plan: PlanRow; detail: StudyPlan | null; error: string | null } | null>(null)

  const openPlan = (plan: PlanRow) => {
    setOpen({ plan, detail: null, error: null })
    loadStudyPlan(workspaceId, plan.id)
      .then((detail) =>
        setOpen((cur) => (cur?.plan.id === plan.id ? { ...cur, detail } : cur)),
      )
      .catch((e: unknown) =>
        setOpen((cur) =>
          cur?.plan.id === plan.id
            ? { ...cur, error: errorMessage(e, "Не удалось загрузить шаги плана") }
            : cur,
        ),
      )
  }

  const row = (key: string, label: string, onPress: () => void, opts: { selected?: boolean; hint?: string; chevron?: boolean } = {}) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!opts.selected }}
      accessibilityLabel={opts.hint ? `${label}, ${opts.hint}` : label}
      style={styles.row}
    >
      <Text style={[styles.rowText, opts.selected && styles.rowSelected]} numberOfLines={2}>
        {label}
      </Text>
      {opts.selected ? <Icon name="checkmark" size={18} color={theme.colors.accent} /> : null}
      {opts.chevron ? <Chevron style={styles.chev} /> : null}
    </Pressable>
  )

  if (open) {
    const { plan, detail, error } = open
    const groups = detail ? groupPlanItems(detail.items) : null
    const stepRow = (item: StudyPlan["items"][number]) =>
      row(
        item.id,
        item.title || item.video?.title || "Без названия",
        () =>
          onPick({
            planId: plan.id,
            planTitle: plan.title,
            planItemId: item.id,
            planItemTitle: item.title || item.video?.title || null,
          }),
        { selected: value?.planItemId === item.id },
      )
    return (
      <Sheet title={plan.title} {...sheetProps}>
        <Pressable
          onPress={() => setOpen(null)}
          accessibilityRole="button"
          accessibilityLabel="Назад к планам"
          style={styles.back}
        >
          <Icon name="chevron-back" size={18} color={theme.colors.accent} />
          <Text style={styles.backText}>Все планы</Text>
        </Pressable>
        {row(
          "whole",
          "Весь план",
          () => onPick({ planId: plan.id, planTitle: plan.title, planItemId: null, planItemTitle: null }),
          { selected: value?.planId === plan.id && !value.planItemId, hint: "без шага" },
        )}
        {error ? <Text style={styles.muted}>{error}</Text> : null}
        {!detail && !error ? (
          <ActivityIndicator style={styles.loading} color={theme.colors.accent} />
        ) : null}
        {detail && groups
          ? groups.map((g) => (
              <View key={g.branch ?? "\u0000none"}>
                <Text style={styles.section}>{g.branch ?? "Без ситуации"}</Text>
                {g.items.map(({ item }) => stepRow(item))}
              </View>
            ))
          : detail?.items.map(stepRow)}
      </Sheet>
    )
  }

  const others = rows.filter((p) => p.id !== suggested?.id)
  return (
    <Sheet title="Позиция" {...sheetProps}>
      {value ? row("none", "Без позиции", () => onPick(null)) : null}
      {suggested ? (
        <>
          <Text style={styles.section}>Подходит по тексту</Text>
          {row(suggested.id, suggested.title, () => openPlan(suggested), {
            selected: value?.planId === suggested.id,
            chevron: true,
          })}
          {others.length > 0 ? <Text style={styles.section}>Все планы</Text> : null}
        </>
      ) : null}
      {others.map((p) =>
        row(p.id, p.title, () => openPlan(p), { selected: value?.planId === p.id, chevron: true }),
      )}
    </Sheet>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    field: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      minHeight: 44,
    },
    placeholder: { flex: 1, color: theme.colors.muted, fontSize: 14 },
    value: { flex: 1, color: theme.colors.text, fontSize: 14, fontWeight: "500" },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      minHeight: 48,
      paddingVertical: theme.spacing(2),
    },
    rowText: { flex: 1, color: theme.colors.text, fontSize: 15 },
    rowSelected: { color: theme.colors.accent, fontWeight: "600" },
    section: {
      ...theme.typography.label,
      color: theme.colors.muted,
      marginTop: theme.spacing(3),
      marginBottom: theme.spacing(1),
    },
    back: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(1),
      minHeight: 44,
      alignSelf: "flex-start",
    },
    backText: { color: theme.colors.accent, fontSize: 15, fontWeight: "600" },
    loading: { paddingVertical: theme.spacing(4) },
    muted: { color: theme.colors.muted, fontSize: 14, paddingVertical: theme.spacing(2) },
    chev: { fontSize: 20, color: theme.colors.mutedFaint, lineHeight: 20 },
  })
