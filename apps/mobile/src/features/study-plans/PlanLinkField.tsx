import React, { useCallback, useMemo, useState } from "react"
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native"

import { listMyStudyPlans } from "../../shared/api/study-plans"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Pressable } from "../../shared/components/Pressable"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { plansCacheKey } from "./plan-store"

export type PlanLink = { id: string; title: string }

type Props = {
  workspaceId: string
  // The plan being edited: it can't point back at itself.
  planId: string
  // «Дальше», «Если это делают со мной».
  label: string
  // What picking does, for screen readers.
  hint: string
  value: PlanLink | null
  onChange: (next: PlanLink | null) => void
}

// A link to another of the member's plans — an item's «Дальше», a plan's «Если
// это делают со мной». The list unfolds in place: the edit sheet never opens a
// second sheet.
export function PlanLinkField({ workspaceId, planId, label, hint, value, onChange }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [open, setOpen] = useState(false)
  const plans = useCachedResource(
    plansCacheKey(workspaceId),
    useCallback(async () => await listMyStudyPlans({ workspaceId }), [workspaceId]),
  )
  // By title, numbers in order («A2» before «A10»), so a series of plans
  // reads like its numbering.
  const choices = useMemo(
    () =>
      (plans.data?.items ?? [])
        .filter((p) => p.id !== planId)
        .sort((a, b) => a.title.localeCompare(b.title, "ru", { numeric: true })),
    [plans.data, planId],
  )

  const pick = (next: PlanLink | null) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? `план «${value.title}»` : "нет"}`}
        accessibilityHint={hint}
        accessibilityState={{ expanded: open }}
        style={styles.select}
      >
        <Text style={[styles.value, !value && styles.none]} numberOfLines={1}>
          {value?.title ?? "Нет"}
        </Text>
        <Text style={styles.chevron}>{open ? "▴" : "▾"}</Text>
      </Pressable>
      {open && (
        <ScrollView
          style={styles.list}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          <Choice label="Нет" selected={!value} onPress={() => pick(null)} />
          {choices.map((p) => (
            <Choice
              key={p.id}
              label={p.title}
              selected={value?.id === p.id}
              onPress={() => pick({ id: p.id, title: p.title })}
            />
          ))}
          {!plans.data &&
            (plans.error ? (
              <ErrorRetry message={plans.error} onRetry={plans.refetch} />
            ) : (
              <ActivityIndicator color={theme.colors.accent} style={styles.loading} />
            ))}
        </ScrollView>
      )}
    </View>
  )
}

function Choice({
  label,
  selected,
  onPress,
}: {
  label: string
  selected: boolean
  onPress: () => void
}) {
  const styles = useThemedStyles(makeStyles)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
    >
      <Text style={[styles.choiceText, selected && styles.selected]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    field: { gap: theme.spacing(1) },
    label: { ...theme.typography.label },
    select: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(3),
    },
    value: { flex: 1, fontSize: 16, color: theme.colors.text },
    none: { color: theme.colors.muted },
    chevron: { fontSize: 14, color: theme.colors.muted },
    list: {
      maxHeight: 200,
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
    },
    choice: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: theme.spacing(3),
    },
    pressed: { opacity: 0.6 },
    choiceText: { fontSize: 15, color: theme.colors.text },
    selected: { color: theme.colors.accent, fontWeight: "700" },
    loading: { padding: theme.spacing(3) },
  })
