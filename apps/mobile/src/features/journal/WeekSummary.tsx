import React, { useState } from "react"
import { StyleSheet, Text, View } from "react-native"

import type { JournalSummary } from "../../shared/api/journal"
import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import { pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { formatScore, formatWinRate } from "./game-format"
import { CHECK_LABEL, KIND_LABEL, KINDS } from "./journal-format"

const NO_ACTIVITY = { notes: 0, focuses: 0 }

/**
 * «За неделю»: one folded row; opened, the counts by type, the plans written
 * about most, the «Попробовать» not yet done (a tap adds one to the focus) and
 * the last focus check. The caller hides it when the week has no notes.
 */
export function WeekSummary({
  summary,
  focusIds,
  showLastCheck,
  onFocus,
}: {
  summary: JournalSummary
  // The unchecked focuses, marked in the tries.
  focusIds: ReadonlySet<string>
  // False while the focus panel already shows that check.
  showLastCheck: boolean
  onFocus: (entryId: string) => void
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [open, setOpen] = useState(false)
  // A server from before «Основа» and «Специфики» (during the rollout) sends
  // neither: no core line, no games.
  const {
    counts,
    topPlans,
    openTries,
    lastCheck,
    total,
    core = NO_ACTIVITY,
    other = NO_ACTIVITY,
    games = [],
  } = summary
  // Only for a member who marks core plans; otherwise it would say nothing.
  const coreLine =
    core.notes + core.focuses > 0
      ? `${core.notes} ${pluralRu(core.notes, "заметка", "заметки", "заметок")} · ${core.focuses} ${pluralRu(core.focuses, "фокус", "фокуса", "фокусов")}, остальное: ${other.notes} · ${other.focuses}`
      : null
  const kinds = [
    ...KINDS.filter((k) => counts[k] > 0).map((k) => `${KIND_LABEL[k]} ${counts[k]}`),
    ...(counts.none > 0 ? [`без типа ${counts.none}`] : []),
  ]
  const totalLabel = `${total} ${pluralRu(total, "запись", "записи", "записей")}`

  return (
    <View style={styles.box}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`За неделю: ${totalLabel}`}
        style={styles.head}
      >
        <Text style={styles.title}>За неделю</Text>
        <Text style={styles.count}>{totalLabel}</Text>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={16} color={theme.colors.muted} />
      </Pressable>
      {open ? (
        <View style={styles.content}>
          {kinds.length > 0 ? <Text style={styles.line}>{kinds.join(" · ")}</Text> : null}
          {topPlans.length > 0 ? (
            <Text style={styles.line} numberOfLines={2}>
              <Text style={styles.lead}>Чаще всего: </Text>
              {topPlans.map((p) => `${p.title} ${p.count}`).join(" · ")}
            </Text>
          ) : null}
          {coreLine ? (
            <Text style={styles.line} numberOfLines={2}>
              <Text style={styles.lead}>Основа: </Text>
              {coreLine}
            </Text>
          ) : null}
          {games.length > 0 ? (
            <View>
              <Text style={styles.section}>Специфики</Text>
              {games.map((g) => (
                <View key={g.id} style={styles.game}>
                  <Text style={[styles.tryBody, styles.grow]} numberOfLines={1}>
                    {g.title}
                  </Text>
                  {g.lastScore ? (
                    <Text style={styles.score}>
                      {formatScore(g.lastScore)}
                      {g.winRate !== null ? ` · ${formatWinRate(g.winRate)}` : ""}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
          {showLastCheck && lastCheck ? (
            <Text style={styles.line}>
              <Text style={styles.lead}>Последняя проверка фокуса: </Text>
              {CHECK_LABEL[lastCheck.result]}
            </Text>
          ) : null}
          {openTries.length > 0 ? (
            <View>
              <Text style={styles.section}>Попробовать — ещё не получилось</Text>
              {openTries.map((t) => {
                const focused = focusIds.has(t.id)
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => onFocus(t.id)}
                    disabled={focused}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: focused }}
                    accessibilityLabel={
                      focused ? `${t.excerpt}, уже в фокусе` : `Сделать фокусом: ${t.excerpt}`
                    }
                    style={styles.try}
                  >
                    <View style={styles.tryText}>
                      <Text style={styles.tryBody} numberOfLines={2}>
                        {t.excerpt}
                      </Text>
                      {t.planTitle ? (
                        <Text style={styles.tryPlan} numberOfLines={1}>
                          {t.planTitle}
                        </Text>
                      ) : null}
                    </View>
                    <Icon
                      name={focused ? "flag" : "flag-outline"}
                      size={18}
                      color={focused ? theme.colors.accent : theme.colors.muted}
                    />
                  </Pressable>
                )
              })}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    box: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
    },
    head: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      minHeight: 44,
    },
    title: { color: theme.colors.text, fontSize: 15, fontWeight: "600" },
    count: { flex: 1, color: theme.colors.muted, fontSize: 14 },
    content: { gap: theme.spacing(2), paddingBottom: theme.spacing(3) },
    line: { color: theme.colors.textSecondary, fontSize: 14, lineHeight: 20 },
    lead: { color: theme.colors.muted },
    section: { ...theme.typography.label, color: theme.colors.muted, marginTop: theme.spacing(1) },
    try: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 48,
      paddingVertical: theme.spacing(2),
    },
    tryText: { flex: 1, gap: 2 },
    tryBody: { color: theme.colors.text, fontSize: 14, lineHeight: 20 },
    tryPlan: { color: theme.colors.muted, fontSize: 13 },
    game: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 36,
    },
    score: { color: theme.colors.muted, fontSize: 13, fontVariant: ["tabular-nums"] },
    grow: { flex: 1 },
  })
