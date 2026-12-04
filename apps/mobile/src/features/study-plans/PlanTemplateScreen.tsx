import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, { useCallback, useEffect, useState } from "react"
import {
  ActivityIndicator,
  FlatList,
  Image,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { RootStackParamList } from "../../app/navigation"
import { showAlert } from "../../shared/alert"
import {
  addPlanTemplateToMyPlans,
  getPlanTemplate,
  type PlanTemplateItem,
} from "../../shared/api/plan-templates"
import { useAuth } from "../../shared/auth-context"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import {
  CenteredColumn,
  READABLE_WIDTH,
} from "../../shared/components/CenteredColumn"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { PlayGlyph } from "../../shared/components/PlayGlyph"
import { Pressable } from "../../shared/components/Pressable"
import { RefreshControl } from "../../shared/components/RefreshControl"
import { useToast } from "../../shared/components/Toast"
import { pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { formatBookmarkTime } from "../video/format-position"
import {
  planChanged,
  planEditErrorMessage,
  templateCacheKey,
  templatesChanged,
} from "./plan-store"

type Props = NativeStackScreenProps<RootStackParamList, "PlanTemplate">

// One of «Планы клуба», read-only: its items in order (a tap opens the lesson
// at that moment) and «Добавить в мои планы» — the member's own copy to play,
// reorder and annotate. With a copy already made: open it, or refresh it from
// the club's current version.
export function PlanTemplateScreen({ route, navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const { showToast } = useToast()
  const { templateId } = route.params
  const workspaceId = workspace?.workspaceId ?? null
  const resource = useCachedResource(
    workspaceId ? templateCacheKey(workspaceId, templateId) : null,
    useCallback(
      async () => await getPlanTemplate({ workspaceId: workspaceId!, templateId }),
      [workspaceId, templateId],
    ),
  )
  const template = resource.data
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (template) navigation.setOptions({ title: template.title })
  }, [navigation, template])

  const openMyPlan = (plan: { id: string; title?: string }) =>
    navigation.navigate("StudyPlan", { planId: plan.id, title: plan.title })

  const addToMyPlans = async () => {
    if (!workspaceId || busy) return
    setBusy(true)
    try {
      const copy = await addPlanTemplateToMyPlans({ workspaceId, templateId })
      await planChanged(workspaceId, copy)
      templatesChanged(workspaceId)
      showToast(template?.myPlanId ? "План обновлён" : "План добавлен в мои планы", "success")
      openMyPlan(copy)
    } catch (e) {
      showToast(planEditErrorMessage(e, "Не удалось добавить план."), "error")
    } finally {
      setBusy(false)
    }
  }

  const refreshMyPlan = () =>
    showAlert(
      "Обновить мой план?",
      "Ваша копия станет такой же, как этот план клуба сейчас.",
      [
        { text: "Отмена", style: "cancel" },
        { text: "Обновить", onPress: () => void addToMyPlans() },
      ],
    )

  const play = (item: PlanTemplateItem) => {
    if (!item.accessible) return
    navigation.navigate("Video", {
      videoId: item.videoId,
      title: item.video?.title ?? item.title,
      startAt: item.startSec,
    })
  }

  const openTemplate = (link: { id: string; title: string }) =>
    navigation.push("PlanTemplate", { templateId: link.id, title: link.title })

  if (!template) {
    return (
      <SafeAreaView style={styles.root} edges={["bottom"]}>
        {resource.error ? (
          <ErrorRetry message={resource.error} onRetry={resource.refetch} />
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        )}
      </SafeAreaView>
    )
  }

  const myPlanId = template.myPlanId
  const counter = template.counterTemplate

  const renderItem = ({ item, index }: { item: PlanTemplateItem; index: number }) => {
    const time = formatBookmarkTime({ positionSec: item.startSec, endSec: item.endSec })
    const name = item.title || item.video?.title || "Без названия"
    const next = item.nextTemplate
    return (
      <View style={styles.card}>
        <Pressable
          onPress={() => play(item)}
          disabled={!item.accessible}
          accessibilityRole="button"
          accessibilityLabel={
            item.accessible
              ? `Смотреть фрагмент ${index + 1}: ${name}, ${time}`
              : `Фрагмент ${index + 1} недоступен`
          }
          style={({ pressed }) => [styles.head, pressed && styles.pressed]}
        >
          <Text style={styles.index}>{index + 1}</Text>
          {item.video?.thumbnailUrl ? (
            <Image source={{ uri: item.video.thumbnailUrl }} style={styles.thumb} />
          ) : (
            <View style={[styles.thumb, styles.thumbPlaceholder]}>
              {item.accessible ? (
                <PlayGlyph />
              ) : (
                <Text style={styles.lockedText}>Недоступно</Text>
              )}
            </View>
          )}
          <View style={styles.headText}>
            <View style={styles.timeChip}>
              <Text style={styles.timeText}>{time}</Text>
            </View>
            <Text style={styles.itemTitle} numberOfLines={2}>
              {name}
            </Text>
            {item.title && item.video ? (
              <Text style={styles.muted} numberOfLines={1}>
                {item.video.title}
              </Text>
            ) : null}
            {item.branch ? (
              <Text style={styles.muted} numberOfLines={1}>
                Ситуация: {item.branch}
              </Text>
            ) : null}
            {!item.accessible && (
              <Text style={styles.muted}>Видео сейчас недоступно</Text>
            )}
          </View>
        </Pressable>
        {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
        {next ? (
          <Pressable
            onPress={() => openTemplate(next)}
            accessibilityRole="button"
            accessibilityLabel={`Дальше: план клуба «${next.title}»`}
            style={({ pressed }) => [styles.next, pressed && styles.pressed]}
          >
            <Text style={styles.nextText} numberOfLines={1}>
              Дальше → {next.title}
            </Text>
          </Pressable>
        ) : null}
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
        <FlatList
          data={template.items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          refreshControl={
            <RefreshControl
              refreshing={resource.refreshing}
              onRefresh={resource.refetch}
              tintColor={theme.colors.accent}
            />
          }
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.header}>
              {resource.stale && (
                <OfflineNotice message="Нет сети — показан сохранённый план" />
              )}
              {template.category ? (
                <Text style={styles.category}>{template.category}</Text>
              ) : null}
              {template.description ? (
                <Text style={styles.description}>{template.description}</Text>
              ) : null}
              {counter ? (
                <Pressable
                  onPress={() => openTemplate(counter)}
                  accessibilityRole="button"
                  accessibilityLabel={`Если это делают со мной: план клуба «${counter.title}»`}
                  style={({ pressed }) => [styles.next, pressed && styles.pressed]}
                >
                  <Text style={styles.nextText} numberOfLines={2}>
                    Если это делают со мной → {counter.title}
                  </Text>
                </Pressable>
              ) : null}
              <Text style={styles.muted}>
                {template.items.length}{" "}
                {pluralRu(template.items.length, "фрагмент", "фрагмента", "фрагментов")}
              </Text>
              <View style={styles.headerActions}>
                {myPlanId ? (
                  <>
                    <Pressable
                      onPress={() => openMyPlan({ id: myPlanId })}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                    >
                      <Text style={styles.primaryText}>Открыть мой план</Text>
                    </Pressable>
                    <Pressable
                      onPress={refreshMyPlan}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: busy }}
                      style={({ pressed }) => [
                        styles.secondaryButton,
                        busy && styles.disabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.secondaryText}>Обновить мой план</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    onPress={() => void addToMyPlans()}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busy }}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      busy && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator color={theme.colors.accentText} />
                    ) : (
                      <Text style={styles.primaryText}>Добавить в мои планы</Text>
                    )}
                  </Pressable>
                )}
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyHint}>В этом плане пока нет фрагментов.</Text>
            </View>
          }
        />
      </CenteredColumn>
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    list: { padding: theme.spacing(5), paddingTop: theme.spacing(3), gap: theme.spacing(3) },
    header: { gap: theme.spacing(2), marginBottom: theme.spacing(1) },
    category: { ...theme.typography.label },
    description: { ...theme.typography.body, color: theme.colors.text },
    headerActions: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: theme.spacing(2),
      marginTop: theme.spacing(1),
    },
    primaryButton: {
      minHeight: 40,
      justifyContent: "center",
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.accent,
    },
    primaryText: { color: theme.colors.accentText, fontSize: 15, fontWeight: "700" },
    secondaryButton: {
      minHeight: 40,
      justifyContent: "center",
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    secondaryText: { fontSize: 14, fontWeight: "600", color: theme.colors.text },
    card: {
      gap: theme.spacing(2),
      padding: theme.spacing(3),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    head: { flexDirection: "row", gap: theme.spacing(3), alignItems: "center" },
    pressed: { opacity: 0.85 },
    disabled: { opacity: 0.4 },
    index: {
      width: 20,
      textAlign: "center",
      fontSize: 13,
      fontWeight: "700",
      color: theme.colors.muted,
      fontVariant: ["tabular-nums"],
    },
    thumb: {
      width: 100,
      height: 60,
      borderRadius: theme.radius.sm,
      backgroundColor: theme.colors.surfaceMuted,
    },
    thumbPlaceholder: { alignItems: "center", justifyContent: "center" },
    lockedText: { fontSize: 11, color: theme.colors.muted },
    headText: { flex: 1, gap: 3, alignItems: "flex-start" },
    timeChip: {
      paddingHorizontal: theme.spacing(2),
      paddingVertical: 2,
      borderRadius: theme.radius.sm,
      backgroundColor: theme.colors.surfaceMuted,
    },
    timeText: {
      fontSize: 13,
      fontWeight: "700",
      color: theme.colors.accent,
      fontVariant: ["tabular-nums"],
    },
    itemTitle: { color: theme.colors.text, fontSize: 15, fontWeight: "600" },
    muted: { fontSize: 12, color: theme.colors.muted },
    note: { ...theme.typography.body, color: theme.colors.text },
    next: { minHeight: 44, justifyContent: "center" },
    nextText: { fontSize: 14, fontWeight: "600", color: theme.colors.accent },
    empty: { alignItems: "center", paddingHorizontal: theme.spacing(6), paddingTop: theme.spacing(8) },
    emptyHint: { ...theme.typography.body, color: theme.colors.muted, textAlign: "center" },
  })
