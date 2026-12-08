import React, { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"

import type { JournalCheckResult, JournalEntry } from "../../shared/api/journal"
import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { TextInput } from "../../shared/components/TextInput"
import type { Theme } from "../../shared/theme"
import { errorMessage } from "../../shared/error-message"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import {
  canCheckFocus,
  CHECK_AFTER_MS,
  CHECK_LABEL,
  CHECK_RESULTS,
  entryMetaLine,
} from "./journal-format"

/**
 * «Фокус на тренировку»: the one note chosen for the next training. A while
 * after it was chosen it asks «Проверил?» (Да / Частично / Нет, then an
 * optional note in a sheet); once checked it shows the answer until another
 * note becomes the focus.
 */
export function FocusCard({
  focus,
  onCheck,
  onClear,
}: {
  focus: JournalEntry
  onCheck: (result: JournalCheckResult, note: string) => Promise<void>
  onClear: () => void
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const vocabulary = useVocabulary()
  const meta = entryMetaLine(focus)
  const checkable = canCheckFocus(focus, Date.now())
  // The screen stays open across the training: re-render when «Проверил?»
  // is due, so it appears without leaving and coming back.
  const [, setTick] = useState(0)
  const checkAt =
    !focus.checkedAt && focus.focusedAt ? Date.parse(focus.focusedAt) + CHECK_AFTER_MS : null
  useEffect(() => {
    if (checkAt === null) return
    const wait = checkAt - Date.now()
    if (wait <= 0) return
    const timer = setTimeout(() => setTick((t) => t + 1), wait)
    return () => clearTimeout(timer)
  }, [checkAt])
  const sheet = useSheetAction()
  const [picked, setPicked] = useState<JournalCheckResult>("yes")

  const startCheck = (result: JournalCheckResult) => {
    setPicked(result)
    sheet.open()
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Icon name="flag" size={14} color={theme.colors.accent} />
        <Text style={styles.title}>Фокус на {vocabulary.session.acc}</Text>
        <Pressable
          onPress={onClear}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Снять фокус"
          style={styles.clear}
        >
          <Icon name="close" size={18} color={theme.colors.muted} />
        </Pressable>
      </View>
      <Text style={styles.body} numberOfLines={4}>
        {focus.body}
      </Text>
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
          {focus.checkNote ? ` — ${focus.checkNote}` : ""}
        </Text>
      ) : checkable ? (
        <View style={styles.checkRow}>
          <Text style={styles.ask}>Проверил?</Text>
          {CHECK_RESULTS.map((result) => (
            <Pressable
              key={result}
              onPress={() => startCheck(result)}
              accessibilityRole="button"
              accessibilityLabel={`Проверил: ${CHECK_LABEL[result]}`}
              style={styles.answer}
            >
              <Text style={styles.answerText}>{CHECK_LABEL[result]}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {sheet.mounted && (
        <CheckSheet
          initial={picked}
          onSave={async (result, note) => {
            await onCheck(result, note)
            sheet.close()
          }}
          sheetProps={sheet.sheetProps}
        />
      )}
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

function CheckSheet({
  initial,
  onSave,
  sheetProps,
}: {
  initial: JournalCheckResult
  onSave: (result: JournalCheckResult, note: string) => Promise<void>
  sheetProps: { visible: boolean; onClose: () => void; onDismiss: () => void }
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [result, setResult] = useState(initial)
  const [note, setNote] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      await onSave(result, note.trim())
    } catch (err) {
      setError(errorMessage(err, "Не удалось сохранить проверку"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title="Проверил?" {...sheetProps}>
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
    body: { color: theme.colors.text, fontSize: 15, lineHeight: 21 },
    meta: { color: theme.colors.muted, fontSize: 13 },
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
  })
