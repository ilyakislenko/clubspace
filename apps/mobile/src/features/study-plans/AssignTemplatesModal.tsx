import React, { useState } from "react"
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"

import {
  assignPlanTemplates,
  type PlanTemplateSummary,
} from "../../shared/api/plan-templates"
import { choiceA11y } from "../../shared/choice-a11y"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Pressable } from "../../shared/components/Pressable"
import { useToast } from "../../shared/components/Toast"
import { pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { randomUuid } from "../../shared/uuid"
import { planEditErrorMessage } from "./plan-store"
import { groupTemplatesByCategory } from "./template-groups"
import { usePlanTemplates } from "./use-plan-templates"

// The server takes at most this many templates per hand-out.
const MAX_TEMPLATES = 20

type Props = {
  workspaceId: string
  // Who gets the plans, read-only («Иван Петров», «Группа: Утро»).
  audienceLabel: string
  userIds?: string[]
  groupIds?: string[]
  onClose: () => void
}

// «Выдать план»: a coach picks club templates (grouped by category) and hands
// them to a member or a whole group — each gets their own copy in «Мои планы»
// and a notification; a copy they already had is refreshed.
export function AssignTemplatesModal({
  workspaceId,
  audienceLabel,
  userIds,
  groupIds,
  onClose,
}: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { showToast } = useToast()
  const templates = usePlanTemplates(workspaceId)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // One per hand-out: a retry after a failed send repeats it, so the server
  // does not notify the members twice. The modal closes on success.
  const [operationId] = useState(randomUuid)

  const items = templates.data?.items ?? []
  const groups = groupTemplatesByCategory(items)

  const toggle = (t: PlanTemplateSummary) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(t.id)) next.delete(t.id)
      else if (next.size < MAX_TEMPLATES) next.add(t.id)
      return next
    })

  const submit = async () => {
    if (saving || picked.size === 0) return
    setSaving(true)
    setError(null)
    try {
      const result = await assignPlanTemplates({
        workspaceId,
        data: { templateIds: [...picked], userIds, groupIds, operationId },
      })
      const heading = picked.size === 1 ? "План выдан" : "Планы выданы"
      showToast(
        `${heading}: ${result.members} ${pluralRu(result.members, "участнику", "участникам", "участникам")} · новых ${result.created}, обновлено ${result.updated}`,
        "success",
      )
      onClose()
    } catch (e) {
      setError(planEditErrorMessage(e, "Не удалось выдать план."))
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
          <Text style={styles.title}>Выдать план</Text>
          <Text style={styles.muted} numberOfLines={2}>
            Кому: {audienceLabel}
          </Text>
          {templates.loading && !templates.data ? (
            <View style={styles.center}>
              <ActivityIndicator color={theme.colors.accent} />
            </View>
          ) : templates.error && !templates.data ? (
            <ErrorRetry message={templates.error} onRetry={templates.refetch} />
          ) : items.length === 0 ? (
            <Text style={styles.hint}>
              Планов клуба пока нет. Откройте свой план в «Мои планы» и нажмите
              «Сделать шаблоном клуба».
            </Text>
          ) : (
            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
              {groups.map((g) => (
                <View key={g.category} style={styles.group}>
                  <Text style={styles.groupTitle}>{g.category}</Text>
                  {g.items.map((t) => {
                    const on = picked.has(t.id)
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => toggle(t)}
                        {...choiceA11y("checkbox", on)}
                        accessibilityLabel={t.title}
                        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                      >
                        <View style={[styles.box, on && styles.boxOn]}>
                          {on ? <Text style={styles.boxMark}>✓</Text> : null}
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle} numberOfLines={2}>
                            {t.title}
                          </Text>
                          <Text style={styles.muted}>
                            {t.itemCount}{" "}
                            {pluralRu(t.itemCount, "фрагмент", "фрагмента", "фрагментов")}
                          </Text>
                        </View>
                      </Pressable>
                    )
                  })}
                </View>
              ))}
            </ScrollView>
          )}
          {error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.actions}>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              style={[styles.button, styles.buttonSecondary]}
            >
              <Text style={styles.buttonSecondaryText}>Отмена</Text>
            </Pressable>
            <Pressable
              onPress={() => void submit()}
              disabled={saving || picked.size === 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving || picked.size === 0 }}
              style={[
                styles.button,
                styles.buttonPrimary,
                picked.size === 0 && styles.buttonDisabled,
              ]}
            >
              {saving ? (
                <ActivityIndicator color={theme.colors.accentText} />
              ) : (
                <Text style={styles.buttonPrimaryText}>
                  {picked.size > 1 ? `Выдать (${picked.size})` : "Выдать"}
                </Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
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
    center: { paddingVertical: theme.spacing(6), alignItems: "center" },
    hint: { ...theme.typography.body, color: theme.colors.muted },
    body: { flexGrow: 0, flexShrink: 1 },
    bodyContent: { gap: theme.spacing(3) },
    group: { gap: theme.spacing(1) },
    groupTitle: { ...theme.typography.label },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 48,
      paddingVertical: theme.spacing(1),
    },
    pressed: { opacity: 0.85 },
    box: {
      width: 24,
      height: 24,
      borderRadius: theme.radius.sm,
      borderWidth: 2,
      borderColor: theme.colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    boxOn: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
    boxMark: { color: theme.colors.accentText, fontSize: 14, fontWeight: "700" },
    rowText: { flex: 1, gap: 2 },
    rowTitle: { fontSize: 15, fontWeight: "600", color: theme.colors.text },
    muted: { fontSize: 12, color: theme.colors.muted },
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
    buttonDisabled: { opacity: 0.5 },
    buttonPrimaryText: {
      color: theme.colors.accentText,
      fontSize: 15,
      fontWeight: "700",
    },
  })
