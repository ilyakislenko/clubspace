import React, { useEffect, useState, type ReactNode } from "react"
import { StyleSheet, Text, View } from "react-native"

import type {
  JournalCheckInput,
  JournalCheckResult,
  JournalEntry,
} from "../../shared/api/journal"
import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { TextInput } from "../../shared/components/TextInput"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import {
  canCheckFocus,
  CHECK_AFTER_MS,
  CHECK_LABEL,
  CHECK_RESULTS,
  entryMetaLine,
  KIND_LABEL,
} from "./journal-format"
import { groupFocuses, NO_POSITION } from "./focus-groups"
import {
  clampScore,
  DEFAULT_GAME_ROUNDS,
  deriveCheckResult,
  formatScore,
  lastScore,
  MAX_GAME_ROUNDS,
} from "./game-format"

type OnCheck = (entry: JournalEntry, input: JournalCheckInput) => Promise<void>

/**
 * The shared part of the journal's panel and the plan screen's «В фокусе»:
 * the current time, re-rendered when the next «Проверил?» is due (the screen
 * stays open across the training; only due times still ahead count, each
 * re-render schedules the one after), and the check sheet.
 */
function useFocusChecks(focuses: readonly JournalEntry[], onCheck: OnCheck) {
  const sheet = useSheetAction()
  // A plain note opens with the answer tapped; a game (result null) with its score.
  const [checking, setChecking] = useState<{
    entry: JournalEntry
    result: JournalCheckResult | null
  } | null>(null)
  const [tick, setTick] = useState(0)
  const now = Date.now()
  const nextCheckAt = Math.min(
    ...focuses.flatMap((f) => {
      const due = !f.checkedAt && f.focusedAt ? Date.parse(f.focusedAt) + CHECK_AFTER_MS : NaN
      return due > now ? [due] : []
    }),
  )
  useEffect(() => {
    if (!Number.isFinite(nextCheckAt)) return
    const timer = setTimeout(() => setTick((t) => t + 1), Math.max(0, nextCheckAt - Date.now()))
    return () => clearTimeout(timer)
  }, [nextCheckAt, tick])

  const startCheck = (entry: JournalEntry, result: JournalCheckResult | null) => {
    setChecking({ entry, result })
    sheet.open()
  }
  const checkSheet: ReactNode =
    sheet.mounted && checking ? (
      <CheckSheet
        game={checking.entry.kind === "game"}
        initial={checking.result ?? "yes"}
        onSave={async (input) => {
          await onCheck(checking.entry, input)
          sheet.close()
        }}
        sheetProps={sheet.sheetProps}
      />
    ) : null
  return { now, startCheck, checkSheet }
}

/** A focus's quiet line, its answer or «Проверил?», and «Снять фокус» when given. */
function FocusDetails({
  focus,
  meta,
  now,
  onStartCheck,
  onClear,
}: {
  focus: JournalEntry
  meta: string | null
  now: number
  onStartCheck: (entry: JournalEntry, result: JournalCheckResult | null) => void
  onClear?: (entry: JournalEntry) => void
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const score = focus.kind === "game" ? lastScore(focus.checks) : null
  return (
    <>
      {meta ? (
        <Text style={styles.meta} numberOfLines={1}>
          {meta}
        </Text>
      ) : null}
      {focus.checkResult ? (
        <Text style={styles.result} numberOfLines={2}>
          Проверил:{" "}
          <Text style={[styles.resultValue, resultColor(theme, focus.checkResult)]}>
            {CHECK_LABEL[focus.checkResult]}
          </Text>
          {score ? ` · ${formatScore(score)}` : ""}
          {focus.checkNote ? ` — ${focus.checkNote}` : ""}
        </Text>
      ) : canCheckFocus(focus, now) ? (
        <View style={styles.checkRow}>
          <Text style={styles.ask}>Проверил?</Text>
          {focus.kind === "game" ? (
            <Pressable
              onPress={() => onStartCheck(focus, null)}
              accessibilityRole="button"
              style={styles.answer}
            >
              <Text style={styles.answerText}>Записать счёт</Text>
            </Pressable>
          ) : (
            CHECK_RESULTS.map((result) => (
              <Pressable
                key={result}
                onPress={() => onStartCheck(focus, result)}
                accessibilityRole="button"
                accessibilityLabel={`Проверил: ${CHECK_LABEL[result]}`}
                style={styles.answer}
              >
                <Text style={styles.answerText}>{CHECK_LABEL[result]}</Text>
              </Pressable>
            ))
          )}
        </View>
      ) : null}
      {onClear ? (
        <Pressable
          onPress={() => onClear(focus)}
          accessibilityRole="button"
          style={styles.clearLink}
        >
          <Text style={styles.clearText}>Снять фокус</Text>
        </Pressable>
      ) : null}
    </>
  )
}

/**
 * «Фокус на тренировку» in the journal: the notes chosen for the next
 * training. One focus shows whole; several show as one line each, grouped by
 * plan (tap a line to open it; one open at a time). A while after a note was
 * chosen it asks «Проверил?» (Да / Частично / Нет, then an optional note in a
 * sheet); a checked one shows its answer for a day.
 */
export function FocusPanel({
  focuses,
  onCheck,
  onClear,
}: {
  // Newest first, never empty.
  focuses: readonly JournalEntry[]
  onCheck: OnCheck
  onClear: (entry: JournalEntry) => void
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const vocabulary = useVocabulary()
  const [openId, setOpenId] = useState<string | null>(null)
  const { now, startCheck, checkSheet } = useFocusChecks(focuses, onCheck)

  const single = focuses.length === 1 ? focuses[0] : null
  const groups = single ? [] : groupFocuses(focuses)
  // One group of notes with no plan: its header would say nothing.
  const showGroupTitles = groups.length > 1 || groups[0]?.planId != null

  const line = (focus: JournalEntry) => {
    const open = openId === focus.id
    const due = canCheckFocus(focus, now)
    return (
      <View key={focus.id} style={styles.item}>
        <Pressable
          onPress={() => setOpenId(open ? null : focus.id)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${focus.body}${
            focus.checkResult
              ? `, проверил: ${CHECK_LABEL[focus.checkResult]}`
              : due
                ? ", пора проверить"
                : ""
          }`}
          style={styles.line}
        >
          {focus.checkResult ? (
            <Icon
              name="checkmark-circle"
              size={16}
              color={resultColor(theme, focus.checkResult).color}
            />
          ) : (
            <Icon
              name={due ? "ellipse" : "ellipse-outline"}
              size={10}
              color={due ? theme.colors.accent : theme.colors.muted}
              style={styles.dot}
            />
          )}
          <Text style={styles.lineText} numberOfLines={open ? undefined : 1}>
            {focus.body}
          </Text>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={16} color={theme.colors.muted} />
        </Pressable>
        {open ? (
          <View style={styles.details}>
            <FocusDetails
              focus={focus}
              // The group says the plan; the type and step are left.
              meta={
                [focus.kind ? KIND_LABEL[focus.kind] : null, focus.planItemTitle]
                  .filter(Boolean)
                  .join(" · ") || null
              }
              now={now}
              onStartCheck={startCheck}
              onClear={onClear}
            />
          </View>
        ) : null}
      </View>
    )
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Icon name="flag" size={14} color={theme.colors.accent} />
        <Text style={styles.title}>
          Фокус на {vocabulary.session.acc}
          {single ? "" : ` · ${focuses.length}`}
        </Text>
        {single ? (
          <Pressable
            onPress={() => onClear(single)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Снять фокус"
            style={styles.clear}
          >
            <Icon name="close" size={18} color={theme.colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {single ? (
        <View style={styles.details}>
          <Text style={styles.body} numberOfLines={4}>
            {single.body}
          </Text>
          <FocusDetails
            focus={single}
            meta={entryMetaLine(single)}
            now={now}
            onStartCheck={startCheck}
          />
        </View>
      ) : (
        groups.map((group) => (
          <View key={group.planId ?? NO_POSITION} style={styles.group}>
            {showGroupTitles ? (
              <Text style={styles.groupTitle} numberOfLines={1}>
                {group.title} · {group.items.length}
              </Text>
            ) : null}
            {group.items.map(line)}
          </View>
        ))
      )}
      {checkSheet}
    </View>
  )
}

/**
 * «В фокусе» on a plan screen: this plan's focuses, each its text (up to two
 * lines) with its step, «Проверил?» when due or the answer. Changing the
 * focuses stays in the journal.
 */
export function PlanFocusList({
  focuses,
  onCheck,
}: {
  // Newest first, never empty.
  focuses: readonly JournalEntry[]
  onCheck: OnCheck
}) {
  const styles = useThemedStyles(makeStyles)
  const { now, startCheck, checkSheet } = useFocusChecks(focuses, onCheck)
  return (
    <View style={styles.planList}>
      {focuses.map((focus) => (
        <View key={focus.id} style={styles.details}>
          <Text style={styles.body} numberOfLines={2}>
            {focus.body}
          </Text>
          <FocusDetails
            focus={focus}
            meta={focus.planItemTitle}
            now={now}
            onStartCheck={startCheck}
          />
        </View>
      ))}
      {checkSheet}
    </View>
  )
}

const resultColor = (theme: Theme, result: JournalCheckResult) => ({
  color:
    result === "yes"
      ? theme.colors.success
      : result === "partly"
        ? theme.colors.warning
        : theme.colors.danger,
})

/**
 * «Проверил?»: the answer (a plain note) or, for a «Специфика», the score —
 * «Раундов» and «Выиграл» steppers, the answer they give shown under them —
 * plus an optional short note.
 */
function CheckSheet({
  game,
  initial,
  onSave,
  sheetProps,
}: {
  game: boolean
  initial: JournalCheckResult
  onSave: (input: JournalCheckInput) => Promise<void>
  sheetProps: { visible: boolean; onClose: () => void; onDismiss: () => void }
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [result, setResult] = useState(initial)
  const [rounds, setRounds] = useState(DEFAULT_GAME_ROUNDS)
  const [wins, setWins] = useState(0)
  const [note, setNote] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (saving) return
    setSaving(true)
    setError(null)
    const text = note.trim()
    try {
      await onSave({
        ...(game ? { wins, rounds } : { result }),
        ...(text ? { note: text } : {}),
      })
    } catch (err) {
      setError(errorMessage(err, "Не удалось сохранить проверку"))
    } finally {
      setSaving(false)
    }
  }

  const stepper = (
    label: string,
    value: number,
    min: number,
    max: number,
    onChange: (next: number) => void,
  ) => (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <Pressable
        onPress={() => onChange(clampScore(value - 1, min, max))}
        disabled={value <= min}
        accessibilityRole="button"
        accessibilityLabel={`${label}: меньше`}
        style={[styles.stepButton, value <= min && styles.dim]}
      >
        <Icon name="remove" size={20} color={theme.colors.text} />
      </Pressable>
      <Text style={styles.stepValue} accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Text>
      <Pressable
        onPress={() => onChange(clampScore(value + 1, min, max))}
        disabled={value >= max}
        accessibilityRole="button"
        accessibilityLabel={`${label}: больше`}
        style={[styles.stepButton, value >= max && styles.dim]}
      >
        <Icon name="add" size={20} color={theme.colors.text} />
      </Pressable>
    </View>
  )

  return (
    <Sheet title={game ? "Счёт специфики" : "Проверил?"} {...sheetProps}>
      {game ? (
        <View style={styles.steppers}>
          {stepper("Раундов", rounds, 1, MAX_GAME_ROUNDS, (next) => {
            setRounds(next)
            setWins((w) => Math.min(w, next))
          })}
          {stepper("Выиграл", wins, 0, rounds, setWins)}
          <Text style={styles.derived}>
            Это «{CHECK_LABEL[deriveCheckResult(wins, rounds)]}»
          </Text>
        </View>
      ) : (
        <View style={styles.segments}>
          {CHECK_RESULTS.map((r, i) => (
            <Pressable
              key={r}
              onPress={() => setResult(r)}
              accessibilityRole="radio"
              accessibilityState={{ checked: result === r }}
              accessibilityLabel={CHECK_LABEL[r]}
              style={[styles.segment, i > 0 && styles.divider, result === r && styles.segmentOn]}
            >
              <Text style={[styles.segmentText, result === r && styles.segmentTextOn]}>
                {CHECK_LABEL[r]}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Коротко, что вышло (необязательно)"
        placeholderTextColor={theme.colors.muted}
        multiline
        maxLength={2000}
        style={styles.note}
        accessibilityLabel="Заметка к проверке"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        onPress={() => void save()}
        disabled={saving}
        accessibilityRole="button"
        style={[styles.save, saving && styles.dim]}
      >
        <Text style={styles.saveText}>{saving ? "Сохраняем…" : "Сохранить"}</Text>
      </Pressable>
    </Sheet>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.accentSoft,
      gap: theme.spacing(2),
    },
    head: { flexDirection: "row", alignItems: "center", gap: theme.spacing(1) + 2 },
    title: { ...theme.typography.label, flex: 1, color: theme.colors.accent },
    clear: { minWidth: 32, minHeight: 32, alignItems: "flex-end", justifyContent: "center" },
    details: { gap: theme.spacing(2) },
    item: { gap: theme.spacing(1) },
    line: { flexDirection: "row", alignItems: "center", gap: theme.spacing(2), minHeight: 44 },
    dot: { width: 16, textAlign: "center" },
    lineText: { flex: 1, color: theme.colors.text, fontSize: 15 },
    group: { gap: theme.spacing(1) },
    groupTitle: { ...theme.typography.label, color: theme.colors.muted, marginTop: theme.spacing(1) },
    planList: { gap: theme.spacing(3) },
    body: { color: theme.colors.text, fontSize: 15, lineHeight: 21 },
    meta: { color: theme.colors.muted, fontSize: 13 },
    clearLink: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
    clearText: { color: theme.colors.muted, fontSize: 14, fontWeight: "600" },
    result: { color: theme.colors.textSecondary, fontSize: 14, lineHeight: 20 },
    resultValue: { fontWeight: "700" },
    checkRow: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: theme.spacing(2),
      marginTop: theme.spacing(1),
    },
    ask: { color: theme.colors.text, fontSize: 14, fontWeight: "600", marginRight: theme.spacing(1) },
    answer: {
      minHeight: 36,
      paddingHorizontal: theme.spacing(3),
      borderRadius: theme.radius.full,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      backgroundColor: theme.colors.surface,
      justifyContent: "center",
    },
    answerText: { color: theme.colors.text, fontSize: 14, fontWeight: "500" },
    segments: {
      flexDirection: "row",
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      overflow: "hidden",
    },
    segment: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" },
    divider: { borderLeftWidth: 1, borderLeftColor: theme.colors.border },
    segmentOn: { backgroundColor: theme.colors.accentSoft },
    segmentText: { color: theme.colors.textSecondary, fontSize: 15, fontWeight: "500" },
    segmentTextOn: { color: theme.colors.accent, fontWeight: "700" },
    note: {
      minHeight: 64,
      maxHeight: 140,
      marginTop: theme.spacing(3),
      padding: theme.spacing(3),
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      color: theme.colors.text,
      fontSize: 15,
      textAlignVertical: "top",
    },
    error: { color: theme.colors.danger, fontSize: 13, marginTop: theme.spacing(2) },
    save: {
      marginTop: theme.spacing(3),
      minHeight: 44,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    dim: { opacity: 0.5 },
    saveText: { color: theme.colors.accentText, fontWeight: "700", fontSize: 15 },
    steppers: { gap: theme.spacing(2) },
    stepper: { flexDirection: "row", alignItems: "center", gap: theme.spacing(3) },
    stepperLabel: { flex: 1, color: theme.colors.text, fontSize: 15 },
    stepButton: {
      width: 44,
      height: 44,
      borderRadius: theme.radius.full,
      borderWidth: 1,
      borderColor: theme.colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    stepValue: {
      minWidth: 32,
      textAlign: "center",
      color: theme.colors.text,
      fontSize: 18,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },
    derived: { color: theme.colors.muted, fontSize: 13 },
  })
