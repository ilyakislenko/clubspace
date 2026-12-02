import React, { useState } from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"

import { Pressable } from "../../shared/components/Pressable"
import { TextInput } from "../../shared/components/TextInput"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"

type Props = {
  value: string
  onChange: (value: string) => void
  // The plan's other situations, to file the item under one of them.
  existing: readonly string[]
}

// «Ситуация» of a plan item — what the partner does that this moment answers
// («Колено стоит»). Typed, or picked from the plan's situations unfolded in
// place (the edit sheet never opens a second sheet).
export function BranchField({ value, onChange, existing }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [open, setOpen] = useState(false)
  const choices = existing.filter((b) => b !== value.trim())
  return (
    <View style={styles.field}>
      <Text style={styles.label}>Ситуация</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder="Например: колено стоит"
        placeholderTextColor={theme.colors.muted}
        maxLength={80}
      />
      {choices.length > 0 && (
        <Pressable
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          style={styles.toggle}
        >
          <Text style={styles.toggleText}>Ситуации плана {open ? "▴" : "▾"}</Text>
        </Pressable>
      )}
      {open && (
        <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {choices.map((b) => (
            <Pressable
              key={b}
              onPress={() => {
                onChange(b)
                setOpen(false)
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
            >
              <Text style={styles.choiceText} numberOfLines={1}>
                {b}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    field: { gap: theme.spacing(1) },
    label: { ...theme.typography.label },
    input: {
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(3),
      fontSize: 16,
      color: theme.colors.text,
    },
    toggle: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
    toggleText: { fontSize: 13, fontWeight: "600", color: theme.colors.accent },
    list: {
      maxHeight: 200,
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
    },
    choice: { minHeight: 44, justifyContent: "center", paddingHorizontal: theme.spacing(3) },
    pressed: { opacity: 0.6 },
    choiceText: { fontSize: 15, color: theme.colors.text },
  })
