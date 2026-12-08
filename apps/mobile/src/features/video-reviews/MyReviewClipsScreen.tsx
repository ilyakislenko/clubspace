import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import { useFocusEffect } from "@react-navigation/native"
import React, { useCallback } from "react"
import { ActivityIndicator, FlatList, Image, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { RootStackParamList } from "../../app/navigation"
import { listMyReviewClips, type MyReviewClip } from "../../shared/api/review-clips"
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
import { pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import { formatPosition } from "../video/format-position"
import { clipStatusLabel, myClipsCacheKey } from "./review-helpers"

type Props = NativeStackScreenProps<RootStackParamList, "MyReviewClips">

// While a clip of the list is still being transcoded it is re-read this often.
const PROCESSING_POLL_MS = 10_000

// «Разбор своих видео» (from the journal): the member's own clips, newest
// first, and the way to upload one. Only the member sees them.
export function MyReviewClipsScreen({ navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const vocabulary = useVocabulary()
  const workspaceId = workspace?.workspaceId ?? null
  const clips = useCachedResource(
    workspaceId ? myClipsCacheKey(workspaceId) : null,
    useCallback(async () => await listMyReviewClips({ workspaceId: workspaceId! }), [workspaceId]),
  )
  const items = clips.data?.items ?? []
  const processing = items.some((i) => i.status === "uploading" || i.status === "processing")

  const { refetch } = clips
  useFocusEffect(
    useCallback(() => {
      if (!processing) return
      const id = setInterval(refetch, PROCESSING_POLL_MS)
      return () => clearInterval(id)
    }, [processing, refetch]),
  )

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
        <View style={styles.top}>
          <Pressable
            onPress={() => navigation.navigate("NewVideoReview", { personal: true })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          >
            <Text style={styles.primaryText}>+ Загрузить видео</Text>
          </Pressable>
          {clips.stale && <OfflineNotice message="Нет сети — показан сохранённый список" />}
        </View>

        {clips.loading && !clips.data ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        ) : clips.error && !clips.data ? (
          <ErrorRetry message={clips.error} onRetry={clips.refetch} />
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <ClipRow
                item={item}
                onPress={() =>
                  navigation.navigate("ReviewClip", { clipId: item.id, title: item.title })
                }
              />
            )}
            refreshControl={
              <RefreshControl
                refreshing={clips.refreshing}
                onRefresh={clips.refetch}
                tintColor={theme.colors.accent}
              />
            }
            contentContainerStyle={items.length === 0 ? styles.emptyWrap : styles.list}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>Пока нет видео</Text>
                <Text style={styles.emptyHint}>
                  Загрузите запись с {vocabulary.session.gen} и отмечайте моменты: что сработало,
                  где ошиблись.
                </Text>
              </View>
            }
          />
        )}
      </CenteredColumn>
    </SafeAreaView>
  )
}

// Cover, title, then the status while it isn't watchable, else length and notes.
function ClipRow({ item, onPress }: { item: MyReviewClip; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles)
  const status = clipStatusLabel(item.status)
  const meta = status
    ? status
    : [
        item.duration != null ? formatPosition(item.duration) : null,
        item.notesCount > 0
          ? `${item.notesCount} ${pluralRu(item.notesCount, "заметка", "заметки", "заметок")}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={meta ? `${item.title}, ${meta}` : item.title}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      {item.thumbnailUrl ? (
        <Image source={{ uri: item.thumbnailUrl }} style={styles.thumb} />
      ) : (
        <View style={[styles.thumb, styles.thumbPlaceholder]}>
          <PlayGlyph />
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>
        {meta ? (
          <Text style={[styles.muted, item.status === "failed" && styles.failed]}>{meta}</Text>
        ) : null}
      </View>
    </Pressable>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    top: { paddingHorizontal: theme.spacing(5), paddingTop: theme.spacing(3), gap: theme.spacing(2) },
    primary: {
      alignSelf: "flex-start",
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.accent,
    },
    primaryText: { color: theme.colors.accentText, fontSize: 14, fontWeight: "700" },
    pressed: { opacity: 0.85 },
    list: { padding: theme.spacing(5), paddingTop: theme.spacing(3), gap: theme.spacing(3) },
    empty: { alignItems: "center", paddingHorizontal: theme.spacing(8) },
    emptyWrap: { flex: 1, justifyContent: "center" },
    emptyTitle: {
      ...theme.typography.heading,
      color: theme.colors.text,
      marginBottom: theme.spacing(2),
    },
    emptyHint: { ...theme.typography.body, color: theme.colors.muted, textAlign: "center" },
    card: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      padding: theme.spacing(3),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    thumb: {
      width: 100,
      height: 60,
      borderRadius: theme.radius.sm,
      backgroundColor: theme.colors.surfaceMuted,
    },
    thumbPlaceholder: { alignItems: "center", justifyContent: "center" },
    text: { flex: 1, gap: 4 },
    title: { color: theme.colors.text, fontSize: 15, fontWeight: "600" },
    muted: { fontSize: 12, color: theme.colors.muted },
    failed: { color: theme.colors.danger },
  })
