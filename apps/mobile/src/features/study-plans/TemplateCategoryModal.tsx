import React, { useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"

import { Pressable } from "../../shared/components/Pressable"
import { TextInput } from "../../shared/components/TextInput"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { planEditErrorMessage } from "./plan-store"

type Props = {
  heading: string
  hint: string
  initial: string | null
  // The club's categories so far, to file the template under one of them.
  suggestions: readonly string[]
  submitLabel: string
  // Throws to keep the sheet open with the error shown. Empty = no category.
  onSubmit: (category: string | null) => Promise<void>
  onClose: () => void
}

// «Сделать шаблоном клуба» / «Обновить шаблон»: the category the template is
// listed under in «Планы клуба» — typed, or one of the club's tapped.
export function TemplateCategoryModal({
  heading,
  hint,
  initial,
  suggestions,
  submitLabel,
  onSubmit,
  onClose,
}: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [category, setCategory] = useState(initial ?? "")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      await onSubmit(category.trim() || null)
    } catch (e) {
      setError(planEditErrorMessage(e, "Не удалось сохранить шаблон."))
      setSaving(false)
    }
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          onAccessibilityEscape={onClose}
          accessibilityRole="none"
        >
          <Pressable
            style={styles.sheet}
            accessibilityRole="none"
            onPress={() => {
              /* swallow, so a tap inside the sheet doesn't dismiss it */
            }}
          >
            <Text style={styles.title}>{heading}</Text>
            <ScrollView
              style={styles.body}
              contentContainerStyle={styles.bodyContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.hint}>{hint}</Text>
              <View style={styles.field}>
                <Text style={styles.label}>Категория</Text>
                <TextInput
                  style={styles.input}
                  value={category}
                  onChangeText={setCategory}
                  placeholder="Без категории"
                  placeholderTextColor={theme.colors.muted}
                  maxLength={80}
                />
              </View>
              {suggestions.length > 0 && (
                <View style={styles.chips}>
                  {suggestions.map((s) => {
                    const on = s === category.trim()
                    return (
                      <Pressable
                        key={s}
                        onPress={() => setCategory(on ? "" : s)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        style={({ pressed }) => [
                          styles.chip,
                          on && styles.chipOn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{s}</Text>
                      </Pressable>
                    )
                  })}
                </View>
              )}
              {error && <Text style={styles.error}>{error}</Text>}
            </ScrollView>

            <View style={styles.actions}>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                style={[styles.button, styles.buttonSecondary]}
              >
                <Text style={styles.buttonSecondaryText}>Отмена</Text>
              </Pressable>
              <Pressable
                onPress={() => void save()}
                disabled={saving}
                accessibilityRole="button"
                accessibilityState={{ disabled: saving }}
                style={[styles.button, styles.buttonPrimary]}
              >
                {saving ? (
                  <ActivityIndicator color={theme.colors.accentText} />
                ) : (
                  <Text style={styles.buttonPrimaryText}>{submitLabel}</Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    flex: { flex: 1 },
    backdrop: {
      flex: 1,
      backgroundColor: theme.colors.overlay,
      justifyContent: "center",
      alignItems: "center",
      padding: theme.spacing(5),
    },
    sheet: {
      width: "100%",
      maxWidth: 460,
      maxHeight: "100%",
      backgroundColor: theme.colors.surfaceElevated,
      borderRadius: theme.radius.lg,
      padding: theme.spacing(5),
      gap: theme.spacing(3),
      ...theme.shadows.sm,
    },
    title: { fontSize: 20, fontWeight: "700", color: theme.colors.text },
    body: { flexGrow: 0, flexShrink: 1 },
    bodyContent: { gap: theme.spacing(3) },
    hint: { ...theme.typography.body, color: theme.colors.muted },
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
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing(2) },
    chip: {
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(1) + 2,
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    chipOn: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
    chipText: { fontSize: 13, fontWeight: "600", color: theme.colors.text },
    chipTextOn: { color: theme.colors.accentText },
    pressed: { opacity: 0.85 },
    error: { color: theme.colors.danger, fontSize: 13 },
    actions: {
      flexDirection: "row",
      gap: theme.spacing(2),
      marginTop: theme.spacing(1),
    },
    button: {
      flex: 1,
      paddingVertical: theme.spacing(3),
      borderRadius: theme.radius.md,
      alignItems: "center",
      justifyContent: "center",
    },
    buttonSecondary: {
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    buttonSecondaryText: {
      color: theme.colors.text,
      fontSize: 15,
      fontWeight: "600",
    },
    buttonPrimary: { backgroundColor: theme.colors.accent },
    buttonPrimaryText: {
      color: theme.colors.accentText,
      fontSize: 15,
      fontWeight: "700",
    },
  })
