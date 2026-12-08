import React, { useMemo, useState } from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"

import type { StudyPlanItem } from "../../shared/api/study-plans"
import { Pressable } from "../../shared/components/Pressable"
import { TextInput } from "../../shared/components/TextInput"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { comboLine, comboOf } from "./plan-combo"

// A list longer than this gets a search box.
const SEARCH_OVER = 8
const nameOf = (item: StudyPlanItem) => item.title || item.video?.title || "Без названия"

export type ComboValue = { itemId: string | null; reaction: string }

type Props = {
  // The plan's steps and the one being edited (never its own follow-up).
  items: readonly StudyPlanItem[]
  index: number
  categories: ReadonlySet<string>
  value: ComboValue
  onChange: (next: ComboValue) => void
}

// «Связка» of a plan item: the step of the same plan to go to when the
// partner answers this one, and how he answers. The steps unfold in place
// (the edit sheet never opens a second sheet); the answer is asked once a
// step is picked.
export function ComboField({ items, index, categories, value, onChange }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const choices = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("ru")
    return items.flatMap((item, at) =>
      at !== index && (!q || nameOf(item).toLocaleLowerCase("ru").includes(q))
        ? [{ item, at }]
        : [],
    )
  }, [items, index, query])
  // The pick as the plan shows it, before it's saved.
  const picked = value.itemId
    ? comboOf(
        items.map((item, at) =>
          at === index ? { ...item, comboItemId: value.itemId, comboReaction: value.reaction } : item,
        ),
        index,
        categories,
      )
    : null

  const pick = (itemId: string | null) => {
    onChange({ itemId, reaction: itemId ? value.reaction : "" })
    setOpen(false)
    setQuery("")
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>Связка</Text>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`Связка: ${picked ? comboLine(picked) : "нет"}`}
        accessibilityHint="Выбрать фрагмент этого плана, если партнёр защищается"
        accessibilityState={{ expanded: open }}
        style={styles.select}
      >
        <Text style={[styles.value, !picked && styles.none]} numberOfLines={2}>
          {picked ? comboLine(picked) : "Нет"}
        </Text>
        <Text style={styles.chevron}>{open ? "▴" : "▾"}</Text>
      </Pressable>
      {open && (
        <View style={styles.picker}>
          {items.length > SEARCH_OVER && (
            <TextInput
              style={styles.input}
              value={query}
              onChangeText={setQuery}
              placeholder="Найти фрагмент"
              placeholderTextColor={theme.colors.muted}
              accessibilityLabel="Найти фрагмент"
            />
          )}
          <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            <Choice label="Нет" selected={!value.itemId} onPress={() => pick(null)} />
            {choices.map(({ item, at }) => (
              <Choice
                key={item.id}
                label={`${at + 1}. ${nameOf(item)}`}
                selected={value.itemId === item.id}
                onPress={() => pick(item.id)}
              />
            ))}
          </ScrollView>
        </View>
      )}
      {value.itemId && (
        <>
          <Text style={[styles.label, styles.subLabel]}>Как защищается</Text>
          <TextInput
            style={styles.input}
            value={value.reaction}
            onChangeText={(reaction) => onChange({ ...value, reaction })}
            placeholder="Например: встаёт"
            placeholderTextColor={theme.colors.muted}
            accessibilityLabel="Как защищается"
            maxLength={200}
          />
        </>
      )}
    </View>
  )
}

function Choice({
  label,
  selected,
  onPress,
}: {
  label: string
  selected: boolean
  onPress: () => void
}) {
  const styles = useThemedStyles(makeStyles)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
    >
      <Text style={[styles.choiceText, selected && styles.selected]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    field: { gap: theme.spacing(1) },
    label: { ...theme.typography.label },
    subLabel: { marginTop: theme.spacing(2) },
    select: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(3),
    },
    value: { flex: 1, fontSize: 16, color: theme.colors.text },
    none: { color: theme.colors.muted },
    chevron: { fontSize: 14, color: theme.colors.muted },
    picker: { gap: theme.spacing(1) },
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
    list: {
      maxHeight: 220,
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
    },
    choice: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(1),
    },
    pressed: { opacity: 0.6 },
    choiceText: { fontSize: 15, color: theme.colors.text },
    selected: { color: theme.colors.accent, fontWeight: "700" },
  })
