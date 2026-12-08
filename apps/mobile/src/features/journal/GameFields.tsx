import React from "react"
import { StyleSheet, View } from "react-native"

import { TextInput } from "../../shared/components/TextInput"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"

export type GameDraft = { gameStart: string; gameMyGoal: string; gameTheirGoal: string }

export const EMPTY_GAME: GameDraft = { gameStart: "", gameMyGoal: "", gameTheirGoal: "" }

/** A draft is ready to save once it has a start and the member's goal. */
export const gameReady = (game: GameDraft): boolean =>
  !!game.gameStart.trim() && !!game.gameMyGoal.trim()

const GAME_FIELD_MAX = 200

/**
 * A «Специфика»'s three short fields: «Старт», «Моя цель» (both needed) and
 * «Его цель». One line each, under the type row.
 */
export function GameFields({
  value,
  onChange,
  disabled = false,
}: {
  value: GameDraft
  onChange: (value: GameDraft) => void
  disabled?: boolean
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const field = (key: keyof GameDraft, placeholder: string) => (
    <TextInput
      value={value[key]}
      onChangeText={(text) => onChange({ ...value, [key]: text })}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.muted}
      maxLength={GAME_FIELD_MAX}
      editable={!disabled}
      style={styles.input}
      accessibilityLabel={placeholder}
    />
  )
  return (
    <View style={styles.fields}>
      {field("gameStart", "Старт")}
      {field("gameMyGoal", "Моя цель")}
      {field("gameTheirGoal", "Его цель (необязательно)")}
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    fields: { gap: theme.spacing(2) },
    input: {
      minHeight: 40,
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      color: theme.colors.text,
      fontSize: 14,
    },
  })
