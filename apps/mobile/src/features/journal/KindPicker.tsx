import React from "react"
import { StyleSheet, Text, View } from "react-native"

import type { JournalKind } from "../../shared/api/journal"
import { Pressable } from "../../shared/components/Pressable"
import type { Theme } from "../../shared/theme"
import { useThemedStyles } from "../../shared/theme-context"
import { KIND_LABEL, KINDS } from "./journal-format"

/**
 * «Сработало» / «Ошибка» / «Попробовать» as one segmented row. Optional: a
 * tap on the chosen one clears it.
 */
export function KindPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: JournalKind | null
  onChange: (kind: JournalKind | null) => void
  disabled?: boolean
}) {
  const styles = useThemedStyles(makeStyles)
  return (
    <View style={styles.row} accessibilityLabel="Тип записи">
      {KINDS.map((kind, i) => {
        const label = KIND_LABEL[kind]
        const selected = value === kind
        return (
          <Pressable
            key={kind}
            onPress={() => onChange(selected ? null : kind)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={selected ? `${label}, выбрано — нажмите, чтобы убрать` : label}
            style={[styles.segment, i > 0 && styles.divider, selected && styles.selected]}
          >
            <Text
              style={[styles.text, selected && styles.textSelected]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      overflow: "hidden",
    },
    segment: {
      flex: 1,
      minHeight: 40,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: theme.spacing(1),
    },
    divider: { borderLeftWidth: 1, borderLeftColor: theme.colors.border },
    selected: { backgroundColor: theme.colors.accentSoft },
    text: { color: theme.colors.textSecondary, fontSize: 13, fontWeight: "500" },
    textSelected: { color: theme.colors.accent, fontWeight: "700" },
  })
