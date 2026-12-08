import { useFocusEffect } from "@react-navigation/native"
import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  checkJournalFocus,
  getJournalFocuses,
  getMyJournal,
  setJournalFocus,
  type JournalCheckInput,
  type JournalEntry,
} from "../../shared/api/journal"
import { publishStudyPlanTemplate } from "../../shared/api/plan-templates"
import {
  deleteMyStudyPlan,
  deleteMyStudyPlanItem,
  getMyStudyPlan,
  reorderMyStudyPlanItems,
  type StudyPlan,
  type StudyPlanItem,
  updateMyStudyPlan,
  updateMyStudyPlanItem,
} from "../../shared/api/study-plans"
import { useAuth } from "../../shared/auth-context"
import { isFeatureEnabled } from "../../shared/feature-flags"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import {
  CenteredColumn,
  READABLE_WIDTH,
} from "../../shared/components/CenteredColumn"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { PlayGlyph } from "../../shared/components/PlayGlyph"
import { Pressable } from "../../shared/components/Pressable"
import { RefreshControl } from "../../shared/components/RefreshControl"
import { Switch } from "../../shared/components/Switch"
import { useToast } from "../../shared/components/Toast"
import { errorMessage } from "../../shared/error-message"
import { pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useOfflineDownloadsAllowed } from "../../shared/use-offline-downloads"
import { PlanFocusList } from "../journal/FocusPanel"
import { formatScore, formatWinRate, lastScore } from "../journal/game-format"
import { JournalNotesSheet } from "../journal/JournalNotesSheet"
import { uniqueTargets } from "../offline/bulk-download"
import { BulkDownloadPanel } from "../offline/BulkDownloadPanel"
import {
  useBulkDownload,
  type BulkDownloadCopy,
} from "../offline/use-bulk-download"
import { formatBookmarkTime } from "../video/format-position"
import { BranchField } from "./BranchField"
import { ComboField, type ComboValue } from "./ComboField"
import { type PlanLink, PlanLinkField } from "./PlanLinkField"
import { comboLine, comboOf } from "./plan-combo"
import { adjacentPlayableIndex } from "./plan-playback"
import { swapIds } from "./plan-order"
import {
  planCacheKey,
  planChanged,
  planEditErrorMessage,
  templatesChanged,
} from "./plan-store"
import { groupPlanItems, todayItems } from "./plan-tree"
import { categoryHeads } from "./plan-tree-label"
import { PlanTextModal } from "./PlanTextModal"
import { TemplateCategoryModal } from "./TemplateCategoryModal"
import { usePlanTemplates } from "./use-plan-templates"

type Props = NativeStackScreenProps<RootStackParamList, "StudyPlan">

type Editing = { kind: "plan" } | { kind: "item"; item: StudyPlanItem }

// A row of the list: a situation's header (when the plan has situations) or a
// moment.
type Row =
  | { kind: "group"; key: string; branch: string | null; count: number; open: boolean }
  // `prev`/`next`: the indexes ↑/↓ swap with — the neighbours in its situation.
  | { kind: "item"; item: StudyPlanItem; index: number; prev: number | null; next: number | null }

const NO_BRANCH = "\u0000none"

const PLAN_BULK_COPY: BulkDownloadCopy = {
  confirmTitle: "Скачать план?",
  allDoneTitle: "План уже скачан",
  allDoneMessage: "Видео всех доступных фрагментов уже в загруженном.",
}

// A description taller than this is clamped with «Ещё», so the items stay in
// view.
const DESCRIPTION_LINES = 4

// One study plan: its items in play order (reorder with ↑/↓), «Играть план»
// from the first item or from any item tapped; an item's «Дальше» opens the
// plan it leads to. Items filed under situations show as a tree: each
// situation unfolds to its answers. «На сегодня» offers the next few to drill
// (Jozef Chen's three a session) with a «получилось» mark. Cached for offline
// viewing and playing; edits need the network.
export function StudyPlanScreen({ route, navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const { showToast } = useToast()
  const { planId } = route.params
  const workspaceId = workspace?.workspaceId ?? null
  const resource = useCachedResource(
    workspaceId ? planCacheKey(workspaceId, planId) : null,
    useCallback(
      async () => await getMyStudyPlan({ workspaceId: workspaceId!, planId }),
      [workspaceId, planId],
    ),
  )
  const plan = resource.data
  const offlineDownloads = useOfflineDownloadsAllowed()
  // For the gym: every playable item's lesson, each once. Opening this
  // screen caches the plan (planCacheKey), which is what plan playback reads
  // offline (loadStudyPlan).
  const bulkTargets = useMemo(
    () =>
      uniqueTargets(
        (plan?.items ?? [])
          .filter((item) => item.accessible)
          .map((item) => ({
            videoId: item.videoId,
            thumbnailUrl: item.video?.thumbnailUrl,
          })),
      ),
    [plan],
  )
  const bulk = useBulkDownload({
    workspaceId,
    targets: bulkTargets,
    copy: PLAN_BULK_COPY,
  })
  const [editing, setEditing] = useState<Editing | null>(null)
  // The links and situation picked in the editor, saved with the texts.
  const [nextPlan, setNextPlan] = useState<PlanLink | null>(null)
  const [branch, setBranch] = useState("")
  const [counterPlan, setCounterPlan] = useState<PlanLink | null>(null)
  // The «Связка» picked in the item's editor, saved with the texts.
  const [combo, setCombo] = useState<ComboValue>({ itemId: null, reaction: "" })
  // «Основа», toggled in the plan's editor, saved with the texts.
  const [isCore, setIsCore] = useState(false)
  const [openBranches, setOpenBranches] = useState<ReadonlySet<string>>(new Set())
  // A «Связка» tapped: its follow-up is scrolled to once its row shows, then
  // lit for a moment.
  const listRef = useRef<FlatList<Row>>(null)
  const [jumpTo, setJumpTo] = useState<string | null>(null)
  const [lit, setLit] = useState<string | null>(null)
  // Today's picks, fixed when the plan first shows: marking one «получилось»
  // ticks it instead of swapping it for the next.
  const [todayIds, setTodayIds] = useState<string[] | null>(null)
  const [descriptionOpen, setDescriptionOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // Staff (every coach: the templates list's `canManage`) may publish their
  // plan as one of «Планы клуба».
  const templates = usePlanTemplates(workspaceId)
  const canPublish = templates.data?.canManage === true
  const [publishing, setPublishing] = useState(false)
  // The journal's notes about this plan and its steps (when the club has the
  // journal): «Мои заметки: N» opens them in the journal, a step's count in a
  // sheet.
  const journalOn = isFeatureEnabled(workspace, "journal")
  const [notesFor, setNotesFor] = useState<StudyPlanItem | null>(null)
  // «В фокусе» and «Специфики»: this plan's focuses and positional games from
  // the journal, read each time the screen shows (they change there).
  // Secondary: on failure they stay hidden.
  const [planFocuses, setPlanFocuses] = useState<JournalEntry[]>([])
  const [planGames, setPlanGames] = useState<JournalEntry[]>([])
  const loadJournal = useCallback(
    async (isAlive: () => boolean = () => true) => {
      if (!journalOn || !workspaceId) return
      const [focuses, games] = await Promise.all([
        getJournalFocuses({ workspaceId, planId }).catch(() => undefined),
        getMyJournal({ workspaceId, planId, kind: "game" }).catch(() => undefined),
      ])
      if (!isAlive()) return
      if (focuses) setPlanFocuses(focuses)
      if (games) setPlanGames(games.entries)
    },
    [journalOn, workspaceId, planId],
  )
  useFocusEffect(
    useCallback(() => {
      let alive = true
      void loadJournal(() => alive)
      return () => {
        alive = false
      }
    }, [loadJournal]),
  )
  // Throws on failure: the check sheet keeps the answer and says so.
  const checkPlanFocus = async (entry: JournalEntry, input: JournalCheckInput) => {
    if (!workspaceId) return
    const updated = await checkJournalFocus({ workspaceId, entryId: entry.id, data: input })
    setPlanFocuses((list) => list.map((f) => (f.id === updated.id ? updated : f)))
    setPlanGames((list) => list.map((g) => (g.id === updated.id ? updated : g)))
  }
  // «В фокус» on a game: play it at the next training.
  const focusGame = async (game: JournalEntry) => {
    if (!workspaceId) return
    try {
      await setJournalFocus({ workspaceId, entryId: game.id })
      await loadJournal()
      showToast("Добавлено в фокус")
    } catch (e) {
      showToast(errorMessage(e, "Не удалось сделать фокусом"), "error")
    }
  }

  // «Дерево плана» once there is a tree: situations, links to other plans or «Связки».
  const hasTree = !!plan?.items.some((i) => i.branch || i.nextPlan || i.comboItemId)
  useEffect(() => {
    if (!plan) return
    navigation.setOptions({
      title: plan.title,
      headerRight: hasTree
        ? () => (
            <Pressable
              onPress={() =>
                navigation.navigate("PlanTree", { planId: plan.id, title: plan.title })
              }
              accessibilityRole="button"
              accessibilityLabel="Дерево"
              style={styles.headerButton}
            >
              <Icon name="git-branch-outline" size={22} color={theme.colors.text} />
            </Pressable>
          )
        : undefined,
    })
  }, [navigation, plan, hasTree, styles, theme])

  useEffect(() => {
    if (plan && todayIds === null) {
      setTodayIds(todayItems(plan.items).map((i) => plan.items[i].id))
    }
  }, [plan, todayIds])

  // The plan's title categories («Вход:»), for the short labels of follow-ups.
  const categories = useMemo(() => categoryHeads((plan?.items ?? []).map((i) => i.title)), [plan])
  const groups = useMemo(() => (plan ? groupPlanItems(plan.items) : null), [plan])
  const rows = useMemo((): Row[] => {
    if (!plan) return []
    const itemRows = (members: { item: StudyPlanItem; index: number }[]): Row[] =>
      members.map(({ item, index }, k) => ({
        kind: "item",
        item,
        index,
        prev: members[k - 1]?.index ?? null,
        next: members[k + 1]?.index ?? null,
      }))
    return groups
      ? groups.flatMap((g): Row[] => {
          const key = g.branch ?? NO_BRANCH
          const open = openBranches.has(key)
          return [
            { kind: "group", key, branch: g.branch, count: g.items.length, open },
            ...(open ? itemRows(g.items) : []),
          ]
        })
      : itemRows(plan.items.map((item, index) => ({ item, index })))
  }, [plan, groups, openBranches])
  useEffect(() => {
    if (!jumpTo) return
    const at = rows.findIndex((r) => r.kind === "item" && r.item.id === jumpTo)
    if (at === -1) return
    setJumpTo(null)
    setLit(jumpTo)
    listRef.current?.scrollToIndex({ index: at, viewPosition: 0.3, animated: true })
  }, [jumpTo, rows])
  useEffect(() => {
    if (!lit) return
    const timer = setTimeout(() => setLit(null), 1600)
    return () => clearTimeout(timer)
  }, [lit])

  // Runs an edit; the server's answer replaces the plan on screen.
  const edit = async (
    run: () => Promise<StudyPlan>,
    failure: string,
    optimistic?: StudyPlan,
  ) => {
    if (!workspaceId || busy) return
    setBusy(true)
    // Kept to roll back to if the optimistic change fails.
    const previous = plan
    if (optimistic) resource.mutate(optimistic)
    try {
      const updated = await run()
      resource.mutate(updated)
      await planChanged(workspaceId, updated)
    } catch (e) {
      if (optimistic && previous) resource.mutate(previous)
      showToast(planEditErrorMessage(e, failure), "error")
    } finally {
      setBusy(false)
    }
  }

  const play = (index: number) => {
    if (!plan) return
    const item = plan.items[index]
    if (!item?.accessible) return
    navigation.navigate("Video", {
      videoId: item.videoId,
      title: item.video?.title ?? item.title,
      startAt: item.startSec,
      planId: plan.id,
      planItemIndex: index,
    })
  }

  const openPlan = (link: PlanLink) => navigation.push("StudyPlan", { planId: link.id })

  const editItem = (item: StudyPlanItem) => {
    setNextPlan(item.nextPlan)
    setBranch(item.branch ?? "")
    setCombo({ itemId: item.comboItemId ?? null, reaction: item.comboReaction ?? "" })
    setEditing({ kind: "item", item })
  }

  // Shows a «Связка»'s follow-up: its situation unfolds, the list scrolls to it.
  const jump = (target: StudyPlanItem) => {
    const key = target.branch || NO_BRANCH
    setOpenBranches((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
    setJumpTo(target.id)
  }

  const editPlan = () => {
    if (!plan) return
    setCounterPlan(plan.counterPlan)
    // A plan cached before «Основа» existed has no flag: not core.
    setIsCore(plan.isCore ?? false)
    setEditing({ kind: "plan" })
  }

  const toggleBranch = (key: string) =>
    setOpenBranches((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const togglePracticed = (item: StudyPlanItem) => {
    if (!plan || !workspaceId) return
    const practiced = !item.practicedAt
    void edit(
      () =>
        updateMyStudyPlanItem({ workspaceId, planId, itemId: item.id, data: { practiced } }),
      "Не удалось отметить.",
      {
        ...plan,
        items: plan.items.map((i) =>
          i.id === item.id
            ? { ...i, practicedAt: practiced ? new Date().toISOString() : null }
            : i,
        ),
      },
    )
  }

  const swap = (index: number, other: number) => {
    if (!plan || !workspaceId) return
    const ids = swapIds(
      plan.items.map((i) => i.id),
      index,
      other,
    )
    const byId = new Map(plan.items.map((i) => [i.id, i]))
    void edit(
      () => reorderMyStudyPlanItems({ workspaceId, planId, itemIds: ids }),
      "Не удалось изменить порядок.",
      { ...plan, items: ids.map((id) => byId.get(id)!) },
    )
  }

  const removeItem = (item: StudyPlanItem) =>
    showAlert("Убрать из плана?", item.title || item.video?.title || undefined, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Убрать",
        style: "destructive",
        onPress: () =>
          void edit(
            () =>
              deleteMyStudyPlanItem({ workspaceId: workspaceId!, planId, itemId: item.id }),
            "Не удалось убрать фрагмент.",
          ),
      },
    ])

  const removePlan = () =>
    showAlert("Удалить план?", plan ? `«${plan.title}» и все его фрагменты.` : undefined, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: async () => {
          if (!workspaceId) return
          try {
            await deleteMyStudyPlan({ workspaceId, planId })
            await planChanged(workspaceId)
            showToast("План удалён")
            navigation.goBack()
          } catch (e) {
            showToast(planEditErrorMessage(e, "Не удалось удалить план."), "error")
          }
        },
      },
    ])

  const submitEditing = async (title: string, text: string) => {
    if (!workspaceId || !editing) return
    const updated =
      editing.kind === "plan"
        ? await updateMyStudyPlan({
            workspaceId,
            planId,
            data: {
              title,
              description: text || null,
              counterPlanId: counterPlan?.id ?? null,
              isCore,
            },
          })
        : await updateMyStudyPlanItem({
            workspaceId,
            planId,
            itemId: editing.item.id,
            data: {
              title,
              note: text || null,
              nextPlanId: nextPlan?.id ?? null,
              branch: branch.trim() || null,
              comboItemId: combo.itemId,
              comboReaction: combo.itemId ? combo.reaction.trim() || null : null,
            },
          })
    resource.mutate(updated)
    await planChanged(workspaceId, updated)
    setEditing(null)
  }

  const publish = async (category: string | null) => {
    if (!workspaceId || !plan) return
    const { created, template } = await publishStudyPlanTemplate({
      workspaceId,
      planId,
      category,
    })
    const updated = { ...plan, publishedTemplateId: template.id }
    resource.mutate(updated)
    await planChanged(workspaceId, updated)
    templatesChanged(workspaceId)
    setPublishing(false)
    showToast(created ? "План стал шаблоном клуба" : "Шаблон клуба обновлён", "success")
  }

  if (!plan) {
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

  const firstPlayable = adjacentPlayableIndex(plan.items, -1, 1)
  const branches = groups?.flatMap((g) => (g.branch ? [g.branch] : [])) ?? []
  const today = (todayIds ?? []).flatMap((id) => {
    const index = plan.items.findIndex((i) => i.id === id)
    return index === -1 ? [] : [{ item: plan.items[index], index }]
  })
  const counter = plan.counterPlan

  const renderRow = ({ item: row }: { item: Row }) => {
    if (row.kind === "group") {
      const label = row.branch ?? "Без ситуации"
      return (
        <Pressable
          onPress={() => toggleBranch(row.key)}
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${row.count} ${pluralRu(row.count, "ответ", "ответа", "ответов")}`}
          accessibilityState={{ expanded: row.open }}
          style={({ pressed }) => [styles.group, pressed && styles.pressed]}
        >
          <Text style={styles.groupChevron}>{row.open ? "▾" : "▸"}</Text>
          <Text style={styles.groupTitle} numberOfLines={2}>
            {label}
          </Text>
          <Text style={styles.groupCount}>{row.count}</Text>
        </Pressable>
      )
    }
    return renderItem(row)
  }

  const renderItem = ({ item, index, prev, next: below }: Extract<Row, { kind: "item" }>) => {
    const time = formatBookmarkTime({ positionSec: item.startSec, endSec: item.endSec })
    const name = item.title || item.video?.title || "Без названия"
    const next = item.nextPlan
    const link = comboOf(plan.items, index, categories)
    return (
      <View style={[styles.card, lit === item.id && styles.cardLit]}>
        <Pressable
          onPress={() => play(index)}
          disabled={!item.accessible}
          accessibilityRole="button"
          accessibilityLabel={
            item.accessible
              ? `Играть план с фрагмента ${index + 1}: ${name}, ${time}`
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
            {!item.accessible && (
              <Text style={styles.muted}>Видео сейчас недоступно — будет пропущено</Text>
            )}
          </View>
        </Pressable>
        {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
        {link ? (
          <Pressable
            onPress={() => jump(plan.items[link.index])}
            accessibilityRole="button"
            accessibilityLabel={`Связка: ${comboLine(link)}. Показать фрагмент ${link.index + 1}`}
            style={({ pressed }) => [styles.next, pressed && styles.pressed]}
          >
            <Text style={styles.comboText} numberOfLines={2}>
              ↳ {comboLine(link)}
            </Text>
          </Pressable>
        ) : null}
        {next ? (
          <Pressable
            onPress={() => openPlan(next)}
            accessibilityRole="button"
            accessibilityLabel={`Дальше: план «${next.title}»`}
            style={({ pressed }) => [styles.next, pressed && styles.pressed]}
          >
            <Text style={styles.nextText} numberOfLines={1}>
              Дальше → {next.title}
            </Text>
          </Pressable>
        ) : null}
        <View style={styles.actions}>
          <SmallButton
            label="↑"
            accessibilityLabel="Выше"
            disabled={busy || prev == null}
            onPress={() => prev != null && swap(index, prev)}
          />
          <SmallButton
            label="↓"
            accessibilityLabel="Ниже"
            disabled={busy || below == null}
            onPress={() => below != null && swap(index, below)}
          />
          {journalOn && (item.myNotesCount ?? 0) > 0 ? (
            <Pressable
              onPress={() => setNotesFor(item)}
              accessibilityRole="button"
              accessibilityLabel={`Мои заметки к фрагменту: ${item.myNotesCount}`}
              style={({ pressed }) => [styles.smallButton, styles.notesButton, pressed && styles.pressed]}
            >
              <Icon name="document-text-outline" size={14} color={theme.colors.muted} />
              <Text style={styles.notesCount}>{item.myNotesCount}</Text>
            </Pressable>
          ) : null}
          <View style={styles.spacer} />
          <SmallButton
            label="Изменить"
            accessibilityLabel="Изменить название, заметку, ситуацию, «Дальше» и «Связку»"
            disabled={busy}
            onPress={() => editItem(item)}
          />
          <SmallButton
            label="✕"
            accessibilityLabel="Убрать из плана"
            disabled={busy}
            onPress={() => removeItem(item)}
          />
        </View>
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
        <FlatList
          ref={listRef}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            // Rows of unknown height: land near it, then aim again.
            listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false })
            setTimeout(
              () => listRef.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true }),
              100,
            )
          }}
          data={rows}
          keyExtractor={(row) => (row.kind === "group" ? `g:${row.key}` : row.item.id)}
          renderItem={renderRow}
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
              {plan.description ? (
                <Description
                  text={plan.description}
                  open={descriptionOpen}
                  onToggle={() => setDescriptionOpen((o) => !o)}
                />
              ) : null}
              {counter ? (
                <Pressable
                  onPress={() => openPlan(counter)}
                  accessibilityRole="button"
                  accessibilityLabel={`Если это делают со мной: план «${counter.title}»`}
                  style={({ pressed }) => [styles.next, pressed && styles.pressed]}
                >
                  <Text style={styles.nextText} numberOfLines={2}>
                    Если это делают со мной → {counter.title}
                  </Text>
                </Pressable>
              ) : null}
              <View style={styles.countRow}>
                <Text style={[styles.muted, styles.spacer]}>
                  {plan.items.length}{" "}
                  {pluralRu(plan.items.length, "фрагмент", "фрагмента", "фрагментов")}
                </Text>
                {journalOn && (plan.myNotesCount ?? 0) > 0 ? (
                  <Pressable
                    onPress={() =>
                      // The step keys are sent empty: a journal already open on
                      // a step (params merge) shows the whole plan.
                      navigation.navigate("Journal", {
                        planId: plan.id,
                        planTitle: plan.title,
                        planItemId: undefined,
                        planItemTitle: undefined,
                      })
                    }
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.notesLink, pressed && styles.pressed]}
                  >
                    <Text style={styles.nextText}>Мои заметки: {plan.myNotesCount}</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.headerActions}>
                <Pressable
                  onPress={() => firstPlayable != null && play(firstPlayable)}
                  disabled={firstPlayable == null}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.playButton,
                    firstPlayable == null && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <PlayGlyph size={12} color={theme.colors.accentText} />
                  <Text style={styles.playText}>Играть план</Text>
                </Pressable>
                <SmallButton
                  label="Изменить"
                  accessibilityLabel="Изменить план"
                  onPress={editPlan}
                />
                <SmallButton
                  label="Удалить"
                  accessibilityLabel="Удалить план"
                  onPress={removePlan}
                />
                {canPublish && (
                  <SmallButton
                    label={plan.publishedTemplateId ? "Обновить шаблон" : "Сделать шаблоном клуба"}
                    accessibilityLabel={
                      plan.publishedTemplateId
                        ? "Обновить шаблон клуба из этого плана"
                        : "Сделать этот план шаблоном клуба"
                    }
                    onPress={() => setPublishing(true)}
                  />
                )}
              </View>
              {planFocuses.length > 0 && (
                <View style={styles.today}>
                  <Text style={styles.todayTitle}>В фокусе</Text>
                  <PlanFocusList focuses={planFocuses} onCheck={checkPlanFocus} />
                </View>
              )}
              {planGames.length > 0 && (
                <View style={styles.today}>
                  <Text style={styles.todayTitle}>Специфики</Text>
                  {planGames.map((g) => {
                    const score = lastScore(g.checks)
                    const live = planFocuses.some((f) => f.id === g.id && !f.checkedAt)
                    return (
                      <View key={g.id} style={styles.todayRow}>
                        <View style={styles.todayMain}>
                          <Text style={styles.todayText} numberOfLines={2}>
                            {g.gameStart ?? g.body}
                          </Text>
                          {score ? (
                            <Text style={styles.muted}>
                              {formatScore(score)}
                              {g.winRate !== null ? ` · ${formatWinRate(g.winRate)}` : ""}
                            </Text>
                          ) : null}
                        </View>
                        {live ? (
                          <Text style={styles.muted}>в фокусе</Text>
                        ) : (
                          <Pressable
                            onPress={() => void focusGame(g)}
                            accessibilityRole="button"
                            accessibilityLabel={`В фокус: ${g.gameStart ?? g.body}`}
                            style={({ pressed }) => [styles.notesLink, pressed && styles.pressed]}
                          >
                            <Text style={styles.nextText}>В фокус</Text>
                          </Pressable>
                        )}
                      </View>
                    )
                  })}
                </View>
              )}
              {today.length > 0 && (
                <View style={styles.today}>
                  <Text style={styles.todayTitle}>На сегодня</Text>
                  {today.map(({ item, index }) => (
                    <View key={item.id} style={styles.todayRow}>
                      <Pressable
                        onPress={() => play(index)}
                        accessibilityRole="button"
                        accessibilityLabel={`Играть с фрагмента ${index + 1}: ${item.title || item.video?.title || ""}`}
                        style={({ pressed }) => [styles.todayMain, pressed && styles.pressed]}
                      >
                        <Text style={styles.timeText}>
                          {formatBookmarkTime({ positionSec: item.startSec, endSec: item.endSec })}
                        </Text>
                        <Text style={styles.todayText} numberOfLines={2}>
                          {item.title || item.video?.title || "Без названия"}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => togglePracticed(item)}
                        disabled={busy}
                        accessibilityRole="checkbox"
                        accessibilityLabel="Получилось"
                        accessibilityState={{ checked: !!item.practicedAt, disabled: busy }}
                        style={({ pressed }) => [styles.check, pressed && styles.pressed]}
                      >
                        <View style={[styles.checkCircle, item.practicedAt && styles.checkOn]}>
                          {item.practicedAt ? <Text style={styles.checkMark}>✓</Text> : null}
                        </View>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
              {offlineDownloads && bulk.total > 0 && (
                <BulkDownloadPanel
                  bulk={bulk}
                  label="Скачать план"
                  allDownloadedLabel="План уже загружен"
                />
              )}
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>План пока пуст</Text>
              <Text style={styles.emptyHint}>
                Откройте видео и нажмите «В план» у закладки, отрезка или главы —
                или «В план» в момент, который хотите отработать.
              </Text>
            </View>
          }
        />
      </CenteredColumn>

      {editing && (
        <PlanTextModal
          heading={editing.kind === "plan" ? "Изменить план" : "Изменить фрагмент"}
          titleLabel="Название"
          titleOptional={editing.kind === "item"}
          titleInitial={editing.kind === "plan" ? plan.title : editing.item.title}
          textLabel={editing.kind === "plan" ? "Описание" : "Заметка"}
          textInitial={
            editing.kind === "plan" ? plan.description : editing.item.note
          }
          textPlaceholder={
            editing.kind === "plan"
              ? "Зачем этот план, на что обратить внимание"
              : "Что важно в этом моменте"
          }
          onSubmit={submitEditing}
          onClose={() => setEditing(null)}
        >
          {editing.kind === "item" && workspaceId ? (
            <>
              <BranchField value={branch} onChange={setBranch} existing={branches} />
              <PlanLinkField
                workspaceId={workspaceId}
                planId={plan.id}
                label="Дальше"
                hint="Выбрать план, в который ведёт этот момент"
                value={nextPlan}
                onChange={setNextPlan}
              />
              <ComboField
                items={plan.items}
                index={plan.items.findIndex((i) => i.id === editing.item.id)}
                categories={categories}
                value={combo}
                onChange={setCombo}
              />
            </>
          ) : null}
          {editing.kind === "plan" && workspaceId ? (
            <>
              <PlanLinkField
                workspaceId={workspaceId}
                planId={plan.id}
                label="Если это делают со мной"
                hint="Выбрать план выходов, когда эту позицию делают с тобой"
                value={counterPlan}
                onChange={setCounterPlan}
              />
              <View style={styles.coreRow}>
                <View style={styles.spacer}>
                  <Text style={styles.coreLabel}>Основа</Text>
                  <Text style={styles.muted}>Главная позиция: в списке планов — первой</Text>
                </View>
                <Switch
                  value={isCore}
                  onValueChange={setIsCore}
                  accessibilityLabel="Основа"
                />
              </View>
            </>
          ) : null}
        </PlanTextModal>
      )}
      {notesFor && workspaceId ? (
        <JournalNotesSheet
          workspaceId={workspaceId}
          planItemId={notesFor.id}
          title={notesFor.title || notesFor.video?.title || "Фрагмент"}
          onOpenJournal={() =>
            navigation.navigate("Journal", {
              planId: plan.id,
              planTitle: plan.title,
              planItemId: notesFor.id,
              planItemTitle: notesFor.title || notesFor.video?.title || "Фрагмент",
            })
          }
          onClosed={() => setNotesFor(null)}
        />
      ) : null}
      {publishing && (
        <TemplateCategoryModal
          heading={plan.publishedTemplateId ? "Обновить шаблон" : "Сделать шаблоном клуба"}
          hint={
            plan.publishedTemplateId
              ? "Шаблон в «Планах клуба» станет таким же, как этот план сейчас."
              : "Копия плана появится в «Планах клуба»: участники смогут добавить её себе, а вы — выдать участнику или группе."
          }
          initial={
            templates.data?.items.find((t) => t.id === plan.publishedTemplateId)
              ?.category ?? null
          }
          suggestions={templates.data?.categorySuggestions ?? []}
          submitLabel={plan.publishedTemplateId ? "Обновить" : "Опубликовать"}
          onSubmit={publish}
          onClose={() => setPublishing(false)}
        />
      )}
    </SafeAreaView>
  )
}

function Description({
  text,
  open,
  onToggle,
}: {
  text: string
  open: boolean
  onToggle: () => void
}) {
  const styles = useThemedStyles(makeStyles)
  // Heights of the clamped text and of a hidden full copy: «Ещё» only when the
  // clamp actually cuts something at this width (onLayout works on the web
  // too, onTextLayout does not).
  const [clampedHeight, setClampedHeight] = useState(0)
  const [fullHeight, setFullHeight] = useState(0)
  const long = fullHeight > clampedHeight + 1
  return (
    <View>
      <Text
        style={[styles.description, styles.measure]}
        onLayout={(e) => setFullHeight(e.nativeEvent.layout.height)}
        importantForAccessibility="no-hide-descendants"
        aria-hidden
      >
        {text}
      </Text>
      <Pressable
        onPress={long ? onToggle : undefined}
        disabled={!long}
        accessibilityRole={long ? "button" : undefined}
        accessibilityLabel={
          long ? (open ? "Свернуть описание" : "Показать описание целиком") : undefined
        }
      >
        <Text
          style={styles.description}
          numberOfLines={open ? undefined : DESCRIPTION_LINES}
          onLayout={(e) => {
            if (!open) setClampedHeight(e.nativeEvent.layout.height)
          }}
        >
          {text}
        </Text>
        {long && <Text style={styles.more}>{open ? "Свернуть" : "Ещё"}</Text>}
      </Pressable>
    </View>
  )
}

function SmallButton({
  label,
  accessibilityLabel,
  onPress,
  disabled = false,
}: {
  label: string
  accessibilityLabel: string
  onPress: () => void
  disabled?: boolean
}) {
  const styles = useThemedStyles(makeStyles)
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.smallButton,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.smallButtonText}>{label}</Text>
    </Pressable>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    headerButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    list: { padding: theme.spacing(5), paddingTop: theme.spacing(3), gap: theme.spacing(3) },
    header: { gap: theme.spacing(2), marginBottom: theme.spacing(1) },
    description: { ...theme.typography.body, color: theme.colors.text },
    more: { marginTop: 2, fontSize: 12, fontWeight: "600", color: theme.colors.accent },
    // The full-height copy Description measures: laid out, never seen or hit.
    measure: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      opacity: 0,
      pointerEvents: "none",
    },
    headerActions: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: theme.spacing(2),
      marginTop: theme.spacing(1),
    },
    playButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.accent,
    },
    playText: { color: theme.colors.accentText, fontSize: 15, fontWeight: "700" },
    card: {
      gap: theme.spacing(2),
      padding: theme.spacing(3),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    cardLit: { borderColor: theme.colors.accent },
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
    comboText: { fontSize: 14, color: theme.colors.muted },
    countRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing(3) },
    notesLink: { minHeight: 44, justifyContent: "center" },
    notesButton: { flexDirection: "row", alignItems: "center", gap: 4 },
    notesCount: { fontSize: 13, fontWeight: "600", color: theme.colors.muted },
    coreRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 48,
    },
    coreLabel: { fontSize: 15, fontWeight: "600", color: theme.colors.text },
    // A situation of the tree: tap to unfold its answers.
    group: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      minHeight: 48,
      paddingHorizontal: theme.spacing(1),
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
    },
    groupChevron: { width: 16, fontSize: 14, color: theme.colors.muted },
    groupTitle: { flex: 1, fontSize: 16, fontWeight: "600", color: theme.colors.text },
    groupCount: { fontSize: 13, color: theme.colors.muted, fontVariant: ["tabular-nums"] },
    today: {
      gap: theme.spacing(1),
      padding: theme.spacing(3),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    todayTitle: { ...theme.typography.label },
    todayRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing(2) },
    todayMain: { flex: 1, gap: 2, paddingVertical: theme.spacing(1) },
    todayText: { fontSize: 15, color: theme.colors.text },
    check: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    checkCircle: {
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 2,
      borderColor: theme.colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    checkOn: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
    checkMark: { color: theme.colors.accentText, fontSize: 14, fontWeight: "700" },
    actions: { flexDirection: "row", alignItems: "center", gap: theme.spacing(2) },
    spacer: { flex: 1 },
    smallButton: {
      minWidth: 36,
      alignItems: "center",
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(1) + 2,
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    smallButtonText: { fontSize: 13, fontWeight: "600", color: theme.colors.text },
    empty: { alignItems: "center", paddingHorizontal: theme.spacing(6), paddingTop: theme.spacing(8) },
    emptyTitle: {
      ...theme.typography.heading,
      color: theme.colors.text,
      marginBottom: theme.spacing(2),
    },
    emptyHint: { ...theme.typography.body, color: theme.colors.muted, textAlign: "center" },
  })
