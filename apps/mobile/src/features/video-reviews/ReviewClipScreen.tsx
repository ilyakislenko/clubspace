import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import { useFocusEffect } from "@react-navigation/native"
import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { RootStackParamList } from "../../app/navigation"
import { showAlert } from "../../shared/alert"
import {
  addMyReviewNote,
  addMyReviewNoteToJournal,
  deleteMyReviewClip,
  deleteMyReviewNote,
  getMyReviewClip,
  getMyReviewClipPlayback,
  type MyReviewClipDetail,
  type ReviewNote,
  updateMyReviewNote,
} from "../../shared/api/review-clips"
import { useAuth } from "../../shared/auth-context"
import { invalidateResource } from "../../shared/cache/cache-events"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import {
  CenteredColumn,
  READABLE_WIDTH,
} from "../../shared/components/CenteredColumn"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { KeyboardAvoidingContainer } from "../../shared/components/KeyboardAvoidingContainer"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { Pressable } from "../../shared/components/Pressable"
import { RefreshControl } from "../../shared/components/RefreshControl"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { useToast } from "../../shared/components/Toast"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useKeepFocusedInputVisible } from "../../shared/use-keep-focused-input-visible"
import { JOURNAL_RESOURCE } from "../journal/journal-format"
import { planChanged } from "../study-plans/plan-store"
import { formatBookmarkTime } from "../video/format-position"
import type { PlayerHandle } from "../video/player-types"
import {
  activeCommentId,
  myClipCacheKey,
  noteMetaLine,
  notePosition,
  REVIEW_CLIPS_RESOURCE,
} from "./review-helpers"
import { type NoteDraft, ReviewNoteEditor } from "./ReviewNoteEditor"
import { type CommentFocus, ReviewPlayer } from "./ReviewPlayer"

type Props = NativeStackScreenProps<RootStackParamList, "ReviewClip">

// While the clip is being transcoded it is re-read this often.
const PROCESSING_POLL_MS = 8_000
const TIME_POLL_MS = 500

// One of the member's own clips: the player with their notes as marks, «+
// Заметка» at the current moment (text, type, «Позиция» — like the journal),
// the notes in time order (tap = seek; «⋯»: change, «В дневник», delete).
// Only the member ever sees it. Online only (the clip streams).
export function ReviewClipScreen({ route, navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const { showToast } = useToast()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const keyboardScroll = useKeepFocusedInputVisible(scrollRef)
  const { clipId } = route.params
  const workspaceId = workspace?.workspaceId ?? null
  const resource = useCachedResource(
    workspaceId ? myClipCacheKey(workspaceId, clipId) : null,
    useCallback(
      async () => await getMyReviewClip({ workspaceId: workspaceId!, clipId }),
      [workspaceId, clipId],
    ),
  )
  const clip = resource.data
  const [hlsUrl, setHlsUrl] = useState<string | null>(null)
  const [playbackError, setPlaybackError] = useState<string | null>(null)
  const [focus, setFocus] = useState<CommentFocus | null>(null)
  const [draft, setDraft] = useState<NoteDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [time, setTime] = useState(0)
  // The note whose «⋯» menu is open.
  const [menuFor, setMenuFor] = useState<ReviewNote | null>(null)
  const menu = useSheetAction({ onClosed: () => setMenuFor(null) })
  const playerRef = useRef<PlayerHandle | null>(null)
  const onPlayer = useCallback((p: PlayerHandle) => {
    playerRef.current = p
  }, [])

  useEffect(() => {
    if (clip) navigation.setOptions({ title: clip.title })
  }, [navigation, clip])

  const playable = clip?.status === "ready"
  useEffect(() => {
    if (!playable || hlsUrl || !workspaceId) return
    let cancelled = false
    getMyReviewClipPlayback({ workspaceId, clipId })
      .then((res) => !cancelled && setHlsUrl(res.hlsUrl))
      .catch((err: unknown) => {
        if (!cancelled) setPlaybackError(errorMessage(err, "Не удалось открыть видео."))
      })
    return () => {
      cancelled = true
    }
  }, [playable, hlsUrl, workspaceId, clipId])

  // Uploaded but not transcoded yet: look again until it is.
  const { refetch } = resource
  useFocusEffect(
    useCallback(() => {
      if (!clip || playable || clip.status === "failed") return
      const id = setInterval(refetch, PROCESSING_POLL_MS)
      return () => clearInterval(id)
    }, [clip, playable, refetch]),
  )

  useEffect(() => {
    const id = setInterval(() => {
      const t = playerRef.current?.currentTime
      if (typeof t === "number") setTime(t)
    }, TIME_POLL_MS)
    return () => clearInterval(id)
  }, [])

  const changed = (updated: MyReviewClipDetail) => {
    resource.mutate(updated)
    if (workspaceId) invalidateResource(REVIEW_CLIPS_RESOURCE, workspaceId)
  }

  const run = async (fn: () => Promise<MyReviewClipDetail>, failure: string) => {
    if (busy) return
    setBusy(true)
    try {
      changed(await fn())
    } catch (err) {
      showToast(errorMessage(err, failure), "error")
    } finally {
      setBusy(false)
    }
  }

  const seekTo = (note: ReviewNote) =>
    setFocus((prev) => ({ commentId: note.id, nonce: (prev?.nonce ?? 0) + 1 }))

  const noteHere = () => {
    const player = playerRef.current
    player?.pause()
    setDraft({
      atSec: Math.floor(player?.currentTime ?? time),
      text: "",
      kind: null,
      position: null,
    })
  }

  const saveDraft = async (d: NoteDraft) => {
    if (!workspaceId) return
    const links = { planId: d.position?.planId ?? null, stepId: d.position?.planItemId ?? null }
    const updated = d.noteId
      ? await updateMyReviewNote({
          workspaceId,
          clipId,
          noteId: d.noteId,
          data: { text: d.text, kind: d.kind, ...links },
        })
      : await addMyReviewNote({
          workspaceId,
          clipId,
          data: { atSec: d.atSec, endSec: null, text: d.text, kind: d.kind, ...links },
        })
    changed(updated)
    setDraft(null)
  }

  const toJournal = (note: ReviewNote) =>
    void run(async () => {
      const updated = await addMyReviewNoteToJournal({
        workspaceId: workspaceId!,
        clipId,
        noteId: note.id,
      })
      invalidateResource(JOURNAL_RESOURCE, workspaceId!)
      // Plan screens count the journal notes of each step.
      if (note.planId) void planChanged(workspaceId!)
      showToast("Добавлено в дневник", "success")
      return updated
    }, "Не удалось добавить в дневник.")

  const removeNote = (note: ReviewNote) =>
    showAlert("Удалить заметку?", note.text, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: () =>
          void run(
            () => deleteMyReviewNote({ workspaceId: workspaceId!, clipId, noteId: note.id }),
            "Не удалось удалить заметку.",
          ),
      },
    ])

  const removeClip = () =>
    showAlert("Удалить видео?", "Видео и заметки к нему удалятся. Записи в дневнике останутся.", [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteMyReviewClip({ workspaceId: workspaceId!, clipId })
            if (workspaceId) invalidateResource(REVIEW_CLIPS_RESOURCE, workspaceId)
            showToast("Видео удалено")
            navigation.goBack()
          } catch (err) {
            showToast(errorMessage(err, "Не удалось удалить видео."), "error")
          }
        },
      },
    ])

  const openMenu = (note: ReviewNote) => {
    if (draft) return
    setMenuFor(note)
    menu.open()
  }

  if (!clip || !workspaceId) {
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

  const active = activeCommentId(clip.notes, time)

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
        <KeyboardAvoidingContainer style={styles.flex}>
          <ScrollView
            ref={scrollRef}
            {...keyboardScroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={resource.refreshing}
                onRefresh={resource.refetch}
                tintColor={theme.colors.accent}
              />
            }
          >
            {resource.stale && (
              <OfflineNotice message="Нет сети — видео откроется, когда появится интернет" />
            )}

            {playable ? (
              playbackError ? (
                <ErrorRetry
                  message={playbackError}
                  onRetry={() => {
                    setPlaybackError(null)
                    setHlsUrl(null)
                  }}
                />
              ) : (
                <ReviewPlayer
                  uri={hlsUrl}
                  comments={clip.notes}
                  focus={focus}
                  editing={null}
                  onPlayer={onPlayer}
                />
              )
            ) : (
              <View style={styles.pending}>
                {clip.status === "failed" ? (
                  <Text style={styles.pendingText}>
                    {clip.errorMessage ?? "Не удалось обработать видео."}
                  </Text>
                ) : (
                  <>
                    <ActivityIndicator color={theme.colors.accent} />
                    <Text style={styles.pendingText}>
                      Видео обрабатывается — обычно это пара минут.
                    </Text>
                  </>
                )}
              </View>
            )}

            {draft ? (
              <ReviewNoteEditor
                // A new draft (another moment or note) starts fresh.
                key={draft.noteId ?? `new-${draft.atSec}`}
                workspaceId={workspaceId}
                draft={draft}
                onSave={saveDraft}
                onCancel={() => setDraft(null)}
              />
            ) : (
              playable && (
                <Pressable
                  onPress={noteHere}
                  disabled={busy || !hlsUrl}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy || !hlsUrl }}
                  style={({ pressed }) => [
                    styles.primary,
                    (busy || !hlsUrl) && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.primaryText}>
                    + Заметка · {formatBookmarkTime({ positionSec: time, endSec: null })}
                  </Text>
                </Pressable>
              )
            )}

            {clip.notes.length > 0 && (
              <View style={styles.notes}>
                {clip.notes.map((n) => {
                  const meta = noteMetaLine(n)
                  return (
                    <View
                      key={n.id}
                      style={[styles.note, n.id === active && styles.noteActive]}
                    >
                      <Pressable
                        onPress={() => seekTo(n)}
                        onLongPress={() => openMenu(n)}
                        accessibilityRole="button"
                        accessibilityLabel={`${formatBookmarkTime({ positionSec: n.atSec, endSec: n.endSec })}: ${n.text}`}
                        style={({ pressed }) => [styles.noteBody, pressed && styles.pressed]}
                      >
                        <View style={styles.noteHead}>
                          <View style={styles.timeChip}>
                            <Text style={styles.timeText}>
                              {formatBookmarkTime({ positionSec: n.atSec, endSec: n.endSec })}
                            </Text>
                          </View>
                          {n.journalEntryId && (
                            <Text style={styles.inJournal}>в дневнике</Text>
                          )}
                        </View>
                        <Text style={styles.noteText}>{n.text}</Text>
                        {meta ? (
                          <Text style={styles.meta} numberOfLines={1}>
                            {meta}
                          </Text>
                        ) : null}
                      </Pressable>
                      <Pressable
                        onPress={() => openMenu(n)}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel="Действия с заметкой"
                        style={styles.more}
                      >
                        <Icon name="ellipsis-horizontal" size={20} color={theme.colors.muted} />
                      </Pressable>
                    </View>
                  )
                })}
              </View>
            )}

            <Pressable
              onPress={removeClip}
              disabled={busy}
              accessibilityRole="button"
              style={styles.deleteClip}
            >
              <Text style={styles.linkDanger}>Удалить видео</Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingContainer>
      </CenteredColumn>

      {menu.mounted && menuFor ? (
        <Sheet title="Заметка" {...menu.sheetProps}>
          <MenuRow
            icon="create-outline"
            label="Изменить"
            onPress={() =>
              menu.apply(() =>
                setDraft({
                  noteId: menuFor.id,
                  atSec: menuFor.atSec,
                  text: menuFor.text,
                  kind: menuFor.kind,
                  position: notePosition(menuFor),
                }),
              )
            }
          />
          {!menuFor.journalEntryId && (
            <MenuRow
              icon="book-outline"
              label="В дневник"
              onPress={() => menu.apply(() => toJournal(menuFor))}
            />
          )}
          <MenuRow
            icon="trash-outline"
            label="Удалить"
            destructive
            onPress={() => menu.run(() => removeNote(menuFor))}
          />
        </Sheet>
      ) : null}
    </SafeAreaView>
  )
}

function MenuRow({
  icon,
  label,
  destructive = false,
  onPress,
}: {
  icon: "create-outline" | "book-outline" | "trash-outline"
  label: string
  destructive?: boolean
  onPress: () => void
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const color = destructive ? theme.colors.danger : theme.colors.text
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.menuRow}>
      <Icon name={icon} size={20} color={color} />
      <Text style={[styles.menuText, { color }]}>{label}</Text>
    </Pressable>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    flex: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    body: { padding: theme.spacing(4), gap: theme.spacing(3) },
    pending: {
      aspectRatio: 16 / 9,
      maxHeight: 360,
      alignItems: "center",
      justifyContent: "center",
      gap: theme.spacing(2),
      padding: theme.spacing(4),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceMuted,
    },
    pendingText: { ...theme.typography.body, color: theme.colors.muted, textAlign: "center" },
    primary: {
      alignSelf: "flex-start",
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.accent,
    },
    primaryText: { fontSize: 14, fontWeight: "600", color: theme.colors.accentText },
    disabled: { opacity: 0.5 },
    pressed: { opacity: 0.85 },
    notes: { gap: theme.spacing(2) },
    note: {
      flexDirection: "row",
      alignItems: "flex-start",
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    noteActive: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accentSoft },
    noteBody: { flex: 1, gap: theme.spacing(1), padding: theme.spacing(3) },
    noteHead: { flexDirection: "row", alignItems: "center", gap: theme.spacing(2) },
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
    inJournal: { fontSize: 12, color: theme.colors.muted },
    noteText: { ...theme.typography.body, color: theme.colors.text },
    meta: { fontSize: 13, color: theme.colors.muted },
    more: { padding: theme.spacing(3), minHeight: 44, justifyContent: "center" },
    deleteClip: {
      alignSelf: "flex-start",
      minHeight: 44,
      justifyContent: "center",
      marginTop: theme.spacing(2),
    },
    linkDanger: { fontSize: 14, fontWeight: "600", color: theme.colors.danger },
    menuRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 48,
    },
    menuText: { fontSize: 16 },
  })
