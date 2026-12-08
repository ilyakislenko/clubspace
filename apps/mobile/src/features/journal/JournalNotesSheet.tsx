import React, { useEffect, useState } from "react"
import { ActivityIndicator, StyleSheet, Text, View } from "react-native"

import { getMyJournal, type JournalEntry } from "../../shared/api/journal"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { fmtJournalDate, KIND_LABEL } from "./journal-format"

/**
 * The member's journal notes about one plan step, read-only, from the plan
 * screen. «Открыть в дневнике» opens the journal filtered to that step, where
 * they can be edited. The caller mounts it and unmounts it on `onClosed`.
 */
export function JournalNotesSheet({
  workspaceId,
  planItemId,
  title,
  onOpenJournal,
  onClosed,
}: {
  workspaceId: string
  planItemId: string
  title: string
  onOpenJournal: () => void
  onClosed: () => void
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const sheet = useSheetAction({ initiallyOpen: true, onClosed })
  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getMyJournal({ workspaceId, planItemId })
      .then((res) => alive && setEntries(res.entries))
      .catch((e: unknown) => alive && setError(errorMessage(e, "Не удалось загрузить заметки")))
    return () => {
      alive = false
    }
  }, [workspaceId, planItemId])

  return (
    <Sheet title={`Заметки: ${title}`} {...sheet.sheetProps}>
      {error ? <Text style={styles.muted}>{error}</Text> : null}
      {!entries && !error ? (
        <ActivityIndicator style={styles.loading} color={theme.colors.accent} />
      ) : null}
      {entries?.length === 0 ? <Text style={styles.muted}>Заметок нет</Text> : null}
      {entries?.map((e) => (
        <View key={e.id} style={styles.entry}>
          <Text style={styles.meta}>
            {fmtJournalDate(e.entryDate)}
            {e.kind ? ` · ${KIND_LABEL[e.kind]}` : ""}
          </Text>
          <Text style={styles.body} numberOfLines={6}>
            {e.body}
          </Text>
        </View>
      ))}
      {entries && entries.length > 0 ? (
        <Pressable
          onPress={() => sheet.run(onOpenJournal)}
          accessibilityRole="button"
          style={styles.open}
        >
          <Text style={styles.openText}>Открыть в дневнике</Text>
        </Pressable>
      ) : null}
    </Sheet>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    loading: { paddingVertical: theme.spacing(4) },
    muted: { color: theme.colors.muted, fontSize: 14, paddingVertical: theme.spacing(2) },
    entry: {
      gap: theme.spacing(1),
      paddingVertical: theme.spacing(3),
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
    },
    meta: { ...theme.typography.label, color: theme.colors.muted },
    body: { color: theme.colors.text, fontSize: 15, lineHeight: 21 },
    open: { minHeight: 44, justifyContent: "center", marginTop: theme.spacing(2) },
    openText: { color: theme.colors.accent, fontSize: 15, fontWeight: "600" },
  })
