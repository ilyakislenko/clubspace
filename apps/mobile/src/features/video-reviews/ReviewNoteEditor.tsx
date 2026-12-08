import React, { useEffect, useRef, useState } from "react"
import { StyleSheet, Text, View, type TextInputInstance } from "react-native"

import type { JournalKind } from "../../shared/api/journal"
import { Pressable } from "../../shared/components/Pressable"
import { TextInput } from "../../shared/components/TextInput"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import type { JournalPosition } from "../journal/journal-format"
import { KindPicker } from "../journal/KindPicker"
import { PositionField } from "../journal/PositionField"
import { formatPosition } from "../video/format-position"

export type NoteDraft = {
  // Set when editing an existing note.
  noteId?: string
  atSec: number
  text: string
  kind: JournalKind | null
  position: JournalPosition | null
}

type Props = {
  workspaceId: string
  draft: NoteDraft
  // Throws to keep the editor open with the error.
  onSave: (draft: NoteDraft) => Promise<void>
  onCancel: () => void
}

// The member's note at a moment of their own clip — the shape of the coach's
// ReviewCommentModal (a draft at a moment, save throws to stay open), but in
// place under the player like the journal's composer: the type and
// «Позиция» pickers are the journal's own, and «Позиция» opens a sheet, which
// must not stack on a modal.
export function ReviewNoteEditor({ workspaceId, draft, onSave, onCancel }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [text, setText] = useState(draft.text)
  const [kind, setKind] = useState(draft.kind)
  const [position, setPosition] = useState(draft.position)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<TextInputInstance>(null)

  // Same as ReviewCommentModal: focusing once the layout settled opens the
  // Android keyboard (`autoFocus` alone doesn't).
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 250)
    return () => clearTimeout(timer)
  }, [])

  const canSave = text.trim().length > 0 && !saving

  const save = async () => {
    if (!canSave) return
    setSaving(true)
    setError(null)
    try {
      await onSave({ ...draft, text: text.trim(), kind, position })
    } catch (e) {
      setError(errorMessage(e, "Не удалось сохранить заметку."))
      setSaving(false)
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>
        {draft.noteId ? "Заметка" : "Заметка здесь"} · {formatPosition(draft.atSec)}
      </Text>
      <TextInput
        ref={inputRef}
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="Что тут было: прошли, поймал, ошибся…"
        placeholderTextColor={theme.colors.muted}
        multiline
        textAlignVertical="top"
        maxLength={2000}
        editable={!saving}
      />
      <KindPicker value={kind} onChange={setKind} disabled={saving} />
      <PositionField
        workspaceId={workspaceId}
        text={text}
        value={position}
        onChange={setPosition}
        disabled={saving}
      />
      {error && <Text style={styles.error}>{error}</Text>}
      <View style={styles.actions}>
        <Pressable
          onPress={onCancel}
          disabled={saving}
          accessibilityRole="button"
          style={styles.cancel}
        >
          <Text style={styles.cancelText}>Отмена</Text>
        </Pressable>
        <Pressable
          onPress={() => void save()}
          disabled={!canSave}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSave }}
          style={({ pressed }) => [styles.save, (pressed || !canSave) && styles.dim]}
        >
          <Text style={styles.saveText}>{saving ? "Сохраняем…" : "Сохранить"}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    box: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: theme.spacing(3),
    },
    title: { ...theme.typography.label, color: theme.colors.text },
    input: {
      minHeight: 72,
      maxHeight: 160,
      color: theme.colors.text,
      fontSize: 15,
      textAlignVertical: "top",
      padding: 0,
    },
    error: { color: theme.colors.danger, fontSize: 13 },
    actions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      alignItems: "center",
      gap: theme.spacing(2),
    },
    cancel: {
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(2),
      minHeight: 44,
      justifyContent: "center",
    },
    cancelText: { color: theme.colors.muted, fontWeight: "600", fontSize: 14 },
    save: {
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.accent,
    },
    dim: { opacity: 0.5 },
    saveText: { color: theme.colors.accentText, fontWeight: "700", fontSize: 14 },
  })
