import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from "react-native"
import { showAlert } from "../../shared/alert"
import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import { TextInput } from "../../shared/components/TextInput"
import { SafeAreaView } from "react-native-safe-area-context"
import {
  CenteredColumn,
  READABLE_WIDTH,
} from "../../shared/components/CenteredColumn"

import {
  createJournalEntry,
  deleteJournalEntry,
  getMyJournal,
  updateJournalEntry,
  type JournalEntry,
} from "../../shared/api/journal"
import { useAuth } from "../../shared/auth-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { KeyboardAvoidingContainer } from "../../shared/components/KeyboardAvoidingContainer"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useKeepFocusedInputVisible } from "../../shared/use-keep-focused-input-visible"

const fmtDate = (ymd: string): string =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })

export function JournalScreen() {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const scrollRef = useRef<ScrollViewInstance>(null)
  const keyboardScroll = useKeepFocusedInputVisible(scrollRef)
  const { workspace } = useAuth()
  const vocabulary = useVocabulary()

  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [body, setBody] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What the ErrorRetry button re-runs: a failed save must retry the save
  // (the draft is still in the box), not reload the list.
  const [failedAction, setFailedAction] = useState<"load" | "save" | "edit">("load")
  // The one entry being edited in place (tap an entry), and its draft.
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)

  const load = useCallback(async () => {
    if (!workspace) return
    setError(null)
    try {
      const res = await getMyJournal({ workspaceId: workspace.workspaceId })
      setEntries(res.entries)
    } catch (err) {
      setFailedAction("load")
      setError(errorMessage(err, "Не удалось загрузить дневник"))
    }
  }, [workspace])

  useEffect(() => {
    void load()
  }, [load])

  const add = async () => {
    if (!workspace || saving) return
    const text = body.trim()
    if (!text) return
    setSaving(true)
    setError(null)
    try {
      const entry = await createJournalEntry({
        workspaceId: workspace.workspaceId,
        body: text,
      })
      setEntries((prev) => [entry, ...(prev ?? [])])
      setBody("")
      // Put the keyboard away so the saved entry is visible under the form.
      Keyboard.dismiss()
    } catch (err) {
      setFailedAction("save")
      setError(errorMessage(err, "Не удалось сохранить запись"))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (entry: JournalEntry) => {
    // One entry at a time: Save or Cancel the open one first, so a stray tap
    // never drops an unsaved edit.
    if (editing) return
    setError(null)
    // A fresh keyboard show for the entry's field, so it scrolls into view
    // even when the composer had the keyboard open.
    Keyboard.dismiss()
    setEditing({ id: entry.id, draft: entry.body })
  }

  const cancelEdit = () => {
    setEditing(null)
    if (failedAction === "edit") setError(null)
  }

  const saveEdit = async () => {
    if (!workspace || !editing || savingEdit) return
    const text = editing.draft.trim()
    const current = entries?.find((e) => e.id === editing.id)
    if (!text) return
    if (current && current.body === text) {
      setEditing(null)
      return
    }
    setSavingEdit(true)
    setError(null)
    try {
      const updated = await updateJournalEntry({
        workspaceId: workspace.workspaceId,
        entryId: editing.id,
        body: text,
      })
      setEntries((list) => (list ?? []).map((e) => (e.id === updated.id ? updated : e)))
      setEditing(null)
      Keyboard.dismiss()
    } catch (err) {
      // The draft stays open, so «Повторить» saves it again.
      setFailedAction("edit")
      setError(errorMessage(err, "Не удалось сохранить изменения"))
    } finally {
      setSavingEdit(false)
    }
  }

  const remove = (entry: JournalEntry) => {
    if (!workspace) return
    showAlert("Удалить запись?", undefined, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: () => {
          void (async () => {
            const prev = entries
            // Optimistic removal.
            setEntries((list) => (list ?? []).filter((e) => e.id !== entry.id))
            try {
              await deleteJournalEntry({
                workspaceId: workspace.workspaceId,
                entryId: entry.id,
              })
            } catch (err) {
              setEntries(prev)
              setFailedAction("load")
              setError(errorMessage(err, "Не удалось удалить запись"))
            }
          })()
        },
      },
    ])
  }

  if (!workspace) return null

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
      <KeyboardAvoidingContainer
        style={styles.flex}
      >
      <ScrollView
        ref={scrollRef}
        {...keyboardScroll}
        contentContainerStyle={styles.body}
        // Without this the first tap on «Добавить запись» only closes the
        // keyboard and the entry isn't saved.
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.subtitle}>
          Личные заметки после {vocabulary.session.genPl} — видны только вам.
        </Text>

        <View style={styles.composer}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Что отработали, что получилось, над чем поработать…"
            placeholderTextColor={theme.colors.muted}
            multiline
            maxLength={5000}
            style={styles.input}
          />
          <Pressable
            style={({ pressed }) => [
              styles.addBtn,
              (pressed || saving || !body.trim()) && styles.addBtnDim,
            ]}
            onPress={() => void add()}
            disabled={saving || !body.trim()}
          >
            <Text style={styles.addBtnText}>
              {saving ? "Сохраняем…" : "Добавить запись"}
            </Text>
          </Pressable>
        </View>

        {error && failedAction !== "edit" && (
          <ErrorRetry
            message={error}
            onRetry={() => void (failedAction === "save" ? add() : load())}
          />
        )}

        {!entries && !error ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        ) : entries && entries.length === 0 ? (
          <Text style={styles.empty}>
            Пока пусто. Добавьте первую запись после {vocabulary.session.gen}.
          </Text>
        ) : (
          <View style={styles.rows}>
            {entries?.map((entry) =>
              editing?.id === entry.id ? (
                <View key={entry.id} style={styles.card}>
                  <Text style={styles.cardDate}>{fmtDate(entry.entryDate)}</Text>
                  <TextInput
                    value={editing.draft}
                    onChangeText={(draft) => setEditing({ id: entry.id, draft })}
                    multiline
                    autoFocus
                    maxLength={5000}
                    style={styles.input}
                    accessibilityLabel="Текст записи"
                  />
                  {error && failedAction === "edit" && (
                    <Text style={styles.editError}>{error}</Text>
                  )}
                  <View style={styles.editActions}>
                    <Pressable
                      onPress={cancelEdit}
                      disabled={savingEdit}
                      style={styles.cancelBtn}
                    >
                      <Text style={styles.cancelText}>Отмена</Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.addBtn,
                        (pressed || savingEdit || !editing.draft.trim()) && styles.addBtnDim,
                      ]}
                      onPress={() => void saveEdit()}
                      disabled={savingEdit || !editing.draft.trim()}
                    >
                      <Text style={styles.addBtnText}>
                        {savingEdit ? "Сохраняем…" : "Сохранить"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View key={entry.id} style={styles.card}>
                  <View style={styles.cardHead}>
                    <Text style={styles.cardDate}>{fmtDate(entry.entryDate)}</Text>
                    <View style={styles.cardActions}>
                      <Pressable
                        onPress={() => startEdit(entry)}
                        hitSlop={8}
                        accessibilityLabel="Изменить запись"
                      >
                        <Icon name="create-outline" size={18} color={theme.colors.muted} />
                      </Pressable>
                      <Pressable
                        onPress={() => remove(entry)}
                        hitSlop={8}
                        accessibilityLabel="Удалить запись"
                      >
                        <Text style={styles.delete}>✕</Text>
                      </Pressable>
                    </View>
                  </View>
                  <Pressable
                    onPress={() => startEdit(entry)}
                    accessibilityRole="button"
                    accessibilityHint="Изменить запись"
                  >
                    <Text style={styles.cardBody}>{entry.body}</Text>
                  </Pressable>
                </View>
              ),
            )}
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingContainer>
      </CenteredColumn>
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    flex: { flex: 1 },
    body: { padding: theme.spacing(5), gap: theme.spacing(3) },
    center: { paddingVertical: theme.spacing(6), alignItems: "center" },
    subtitle: {
      ...theme.typography.body,
      color: theme.colors.muted,
      marginTop: -theme.spacing(1),
    },
    composer: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: theme.spacing(3),
    },
    input: {
      minHeight: 72,
      // Grows to ~7 lines, then scrolls inside, so the caret never slips
      // under the keyboard on a short (landscape) screen.
      maxHeight: 160,
      color: theme.colors.text,
      fontSize: 15,
      textAlignVertical: "top",
      padding: 0,
    },
    addBtn: {
      alignSelf: "flex-start",
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.accent,
    },
    addBtnDim: { opacity: 0.5 },
    addBtnText: {
      color: theme.colors.accentText,
      fontWeight: "700",
      fontSize: 14,
    },
    empty: { color: theme.colors.muted, fontSize: 14, lineHeight: 20 },
    rows: { gap: theme.spacing(3) },
    card: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: theme.spacing(2),
    },
    cardHead: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    cardDate: { ...theme.typography.label, color: theme.colors.muted },
    delete: { color: theme.colors.muted, fontSize: 16, fontWeight: "700" },
    editActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      alignItems: "center",
      gap: theme.spacing(2),
    },
    cancelBtn: {
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(2),
      minHeight: 44,
      justifyContent: "center",
    },
    cancelText: { color: theme.colors.muted, fontWeight: "600", fontSize: 14 },
    editError: { color: theme.colors.danger, fontSize: 13, lineHeight: 18 },
    cardActions: { flexDirection: "row", alignItems: "center", gap: theme.spacing(4) },
    cardBody: {
      color: theme.colors.text,
      fontSize: 15,
      lineHeight: 21,
    },
  })
