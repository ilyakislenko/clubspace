import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Keyboard,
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
  checkJournalFocus,
  clearJournalFocus,
  createJournalEntry,
  deleteJournalEntry,
  getJournalFocuses,
  getJournalSummary,
  getMyJournal,
  setJournalFocus,
  updateJournalEntry,
  type JournalCheckInput,
  type JournalEntry,
  type JournalEntryPatch,
  type JournalKind,
  type JournalSummary,
} from "../../shared/api/journal"
import { useAuth } from "../../shared/auth-context"
import { subscribeInvalidation } from "../../shared/cache/cache-events"
import {
  CenteredColumn,
  READABLE_WIDTH,
} from "../../shared/components/CenteredColumn"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { KeyboardAvoidingContainer } from "../../shared/components/KeyboardAvoidingContainer"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { TextInput } from "../../shared/components/TextInput"
import { useToast } from "../../shared/components/Toast"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { useKeepFocusedInputVisible } from "../../shared/use-keep-focused-input-visible"
import { useVocabulary } from "../../shared/use-vocabulary"
import { planChanged } from "../study-plans/plan-store"
import { FocusPanel } from "./FocusPanel"
import {
  entryMetaLine,
  fmtJournalDate,
  JOURNAL_RESOURCE,
  KIND_FILTER_LABEL,
  KIND_LABEL,
  KINDS,
  type JournalPosition,
  positionLabel,
  positionOf,
} from "./journal-format"
import { EMPTY_GAME, GameFields, gameReady, type GameDraft } from "./GameFields"
import { formatScore, formatWinRate, gameSetupLine, lastScore } from "./game-format"
import { KindPicker } from "./KindPicker"
import { PositionField } from "./PositionField"
import { WeekSummary } from "./WeekSummary"

type Props = NativeStackScreenProps<RootStackParamList, "Journal">

type Editing = {
  id: string
  draft: string
  kind: JournalKind | null
  position: JournalPosition | null
  game: GameDraft
}

const GAME_KEYS = ["gameStart", "gameMyGoal", "gameTheirGoal"] as const

/** A game draft as the API takes it: trimmed, empty = null. */
const gamePayload = (game: GameDraft) => ({
  gameStart: game.gameStart.trim() || null,
  gameMyGoal: game.gameMyGoal.trim() || null,
  gameTheirGoal: game.gameTheirGoal.trim() || null,
})

const samePosition = (a: JournalPosition | null, b: JournalPosition | null) =>
  a?.planId === b?.planId && (a?.planItemId ?? null) === (b?.planItemId ?? null)

// The member's training journal: the focus for the next training on top,
// then the composer (text; type and «Позиция» once there is text), «За
// неделю» folded, a type filter, the notes. Opened from a plan, it shows only
// that plan's (or step's) notes, with «Все записи» to drop the filter.
export function JournalScreen({ route, navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const scrollRef = useRef<ScrollViewInstance>(null)
  const keyboardScroll = useKeepFocusedInputVisible(scrollRef)
  const { workspace } = useAuth()
  const vocabulary = useVocabulary()
  const { showToast } = useToast()
  const workspaceId = workspace?.workspaceId ?? null
  const planFilter = route.params ?? null
  const filterPlanId = planFilter?.planId
  const filterPlanTitle = planFilter?.planTitle
  const filterItemId = planFilter?.planItemId
  const filterItemTitle = planFilter?.planItemTitle
  // The plan (or step) the journal is filtered to — also where a note written
  // here goes.
  const filterPosition = useMemo<JournalPosition | null>(
    () =>
      filterPlanId
        ? {
            planId: filterPlanId,
            planTitle: filterPlanTitle ?? "",
            planItemId: filterItemId ?? null,
            planItemTitle: filterItemTitle ?? null,
          }
        : null,
    [filterPlanId, filterPlanTitle, filterItemId, filterItemTitle],
  )

  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [kindFilter, setKindFilter] = useState<JournalKind | null>(null)
  // Newest first: unchecked focuses and those checked within the last day.
  const [focuses, setFocuses] = useState<JournalEntry[]>([])
  const [summary, setSummary] = useState<JournalSummary | null>(null)
  const [body, setBody] = useState("")
  const [kind, setKind] = useState<JournalKind | null>(null)
  const [game, setGame] = useState<GameDraft>(EMPTY_GAME)
  const [position, setPosition] = useState<JournalPosition | null>(filterPosition)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What the ErrorRetry button re-runs: a failed save must retry the save
  // (the draft is still in the box), not reload the list.
  const [failedAction, setFailedAction] = useState<"load" | "save" | "edit">("load")
  // The one entry being edited in place (tap an entry), and its draft.
  const [editing, setEditing] = useState<Editing | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  // The entry whose «⋯» menu is open.
  const [menuFor, setMenuFor] = useState<JournalEntry | null>(null)
  const menu = useSheetAction({ onClosed: () => setMenuFor(null) })

  // Opened again from another plan or step (the screen stays, its params
  // change): the composer takes the new position, the type filter and an
  // open edit are dropped.
  useEffect(() => {
    setPosition(filterPosition)
    setKindFilter(null)
    setEditing(null)
  }, [filterPosition])

  const load = useCallback(async () => {
    if (!workspaceId) return
    setError(null)
    try {
      const res = await getMyJournal({
        workspaceId,
        kind: kindFilter ?? undefined,
        planId: filterPlanId,
        planItemId: filterItemId,
      })
      setEntries(res.entries)
    } catch (err) {
      setFailedAction("load")
      setError(errorMessage(err, "Не удалось загрузить дневник"))
    }
  }, [workspaceId, kindFilter, filterPlanId, filterItemId])

  // The focus and the week: secondary — on failure they just stay hidden.
  // The week isn't shown in a plan's notes.
  const loadAside = useCallback(async () => {
    if (!workspaceId) return
    const [nextFocuses, nextSummary] = await Promise.all([
      getJournalFocuses({ workspaceId }).catch(() => undefined),
      filterPlanId ? undefined : getJournalSummary({ workspaceId }).catch(() => undefined),
    ])
    if (nextFocuses !== undefined) setFocuses(nextFocuses)
    if (nextSummary !== undefined) setSummary(nextSummary)
  }, [workspaceId, filterPlanId])

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    void loadAside()
  }, [loadAside])
  // A clip note sent «В дневник» from «Разбор своих видео» lands here.
  useEffect(() => {
    if (!workspaceId) return
    return subscribeInvalidation(`${JOURNAL_RESOURCE}:${workspaceId}`, () => {
      void load()
      void loadAside()
    })
  }, [workspaceId, load, loadAside])

  // Plan screens show note counts: refresh them after a change that touched a plan.
  const plansTouched = (...positions: (JournalPosition | null)[]) => {
    if (workspaceId && positions.some((p) => p)) void planChanged(workspaceId)
  }

  const add = async () => {
    if (!workspaceId || saving) return
    if (kind === "game" && !gameReady(game)) return
    // A «Специфика» may go without words: its start names it.
    const text = body.trim() || (kind === "game" ? `Специфика: ${game.gameStart.trim()}` : "")
    if (!text) return
    setSaving(true)
    setError(null)
    try {
      const entry = await createJournalEntry({
        workspaceId,
        data: {
          body: text,
          kind,
          planId: position?.planId ?? null,
          planItemId: position?.planItemId ?? null,
          ...(kind === "game" ? gamePayload(game) : {}),
        },
      })
      const shown =
        (!kindFilter || entry.kind === kindFilter) &&
        (!filterPlanId || entry.planId === filterPlanId) &&
        (!filterItemId || entry.planItemId === filterItemId)
      if (shown) setEntries((prev) => [entry, ...(prev ?? [])])
      setBody("")
      setKind(null)
      setGame(EMPTY_GAME)
      setPosition(filterPosition)
      // Put the keyboard away so the saved entry is visible under the form.
      Keyboard.dismiss()
      plansTouched(positionOf(entry))
      void loadAside()
    } catch (err) {
      setFailedAction("save")
      setError(errorMessage(err, "Не удалось сохранить запись"))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (entry: JournalEntry) => {
    // One entry at a time: Save or Cancel the open one first, so a stray tap
    // never drops an unsaved edit.
    if (editing) return
    setError(null)
    // A fresh keyboard show for the entry's field, so it scrolls into view
    // even when the composer had the keyboard open.
    Keyboard.dismiss()
    setEditing({
      id: entry.id,
      draft: entry.body,
      kind: entry.kind,
      position: positionOf(entry),
      game: {
        gameStart: entry.gameStart ?? "",
        gameMyGoal: entry.gameMyGoal ?? "",
        gameTheirGoal: entry.gameTheirGoal ?? "",
      },
    })
  }

  const cancelEdit = () => {
    setEditing(null)
    if (failedAction === "edit") setError(null)
  }

  const saveEdit = async () => {
    if (!workspaceId || !editing || savingEdit) return
    const text = editing.draft.trim()
    const current = entries?.find((e) => e.id === editing.id)
    if (!text || !current) return
    if (editing.kind === "game" && !gameReady(editing.game)) return
    const before = positionOf(current)
    const nextGame = gamePayload(editing.game)
    const data: JournalEntryPatch = {
      ...(text !== current.body ? { body: text } : {}),
      ...(editing.kind !== current.kind ? { kind: editing.kind } : {}),
      ...(!samePosition(editing.position, before)
        ? {
            planId: editing.position?.planId ?? null,
            planItemId: editing.position?.planItemId ?? null,
          }
        : {}),
      // A game's setup, only the parts changed.
      ...(editing.kind === "game"
        ? Object.fromEntries(
            GAME_KEYS.filter((k) => nextGame[k] !== current[k]).map((k) => [k, nextGame[k]]),
          )
        : {}),
    }
    if (Object.keys(data).length === 0) {
      setEditing(null)
      return
    }
    setSavingEdit(true)
    setError(null)
    try {
      const updated = await updateJournalEntry({ workspaceId, entryId: editing.id, data })
      setEntries((list) => (list ?? []).map((e) => (e.id === updated.id ? updated : e)))
      setEditing(null)
      Keyboard.dismiss()
      if ("planId" in data) plansTouched(before, positionOf(updated))
      void loadAside()
    } catch (err) {
      // The draft stays open, so «Повторить» saves it again.
      setFailedAction("edit")
      setError(errorMessage(err, "Не удалось сохранить изменения"))
    } finally {
      setSavingEdit(false)
    }
  }

  const remove = (entry: JournalEntry) => {
    if (!workspaceId) return
    showAlert("Удалить запись?", undefined, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: () => {
          void (async () => {
            const prev = entries
            // Optimistic removal.
            setEntries((list) => (list ?? []).filter((e) => e.id !== entry.id))
            try {
              await deleteJournalEntry({ workspaceId, entryId: entry.id })
              plansTouched(positionOf(entry))
              void loadAside()
            } catch (err) {
              setEntries(prev)
              setFailedAction("load")
              setError(errorMessage(err, "Не удалось удалить запись"))
            }
          })()
        },
      },
    ])
  }

  const makeFocus = async (entryId: string) => {
    if (!workspaceId) return
    const already = focuses.some((f) => f.id === entryId && !f.checkedAt)
    try {
      const added = await setJournalFocus({ workspaceId, entryId })
      // Newest focus first, like the server's list.
      setFocuses((list) =>
        [added, ...list.filter((f) => f.id !== added.id)].sort((a, b) =>
          (b.focusedAt ?? "").localeCompare(a.focusedAt ?? ""),
        ),
      )
      showToast(already ? "Уже в фокусе" : "Добавлено в фокус")
    } catch (err) {
      showToast(errorMessage(err, "Не удалось сделать фокусом"), "error")
    }
  }

  const dropFocus = async (entry: JournalEntry) => {
    if (!workspaceId) return
    const prev = focuses
    setFocuses((list) => list.filter((f) => f.id !== entry.id))
    try {
      await clearJournalFocus({ workspaceId, entryId: entry.id })
    } catch (err) {
      setFocuses(prev)
      showToast(errorMessage(err, "Не удалось снять фокус"), "error")
    }
  }

  // Throws on failure: the check sheet keeps the answer and says so.
  const check = async (entry: JournalEntry, input: JournalCheckInput) => {
    if (!workspaceId) return
    const updated = await checkJournalFocus({ workspaceId, entryId: entry.id, data: input })
    setFocuses((list) => list.map((f) => (f.id === updated.id ? updated : f)))
    void loadAside()
  }

  const openMenu = (entry: JournalEntry) => {
    if (editing) return
    setMenuFor(entry)
    menu.open()
  }

  if (!workspace || !workspaceId) return null

  // The focuses still to train on (a checked one only shows its answer).
  const liveFocusIds = new Set(focuses.flatMap((f) => (f.checkedAt ? [] : [f.id])))
  const showKindFilter = kindFilter !== null || !!entries?.some((e) => e.kind)
  const composerOpen = !!body.trim() || kind !== null || position !== null
  // A «Специфика» needs its start and goal; its words may be left empty.
  const canAdd = kind === "game" ? gameReady(game) : !!body.trim()

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
      <KeyboardAvoidingContainer
        style={styles.flex}
      >
      <ScrollView
        ref={scrollRef}
        {...keyboardScroll}
        contentContainerStyle={styles.body}
        // Without this the first tap on «Добавить запись» only closes the
        // keyboard and the entry isn't saved.
        keyboardShouldPersistTaps="handled"
      >
        {planFilter ? (
          <View style={styles.filterBar}>
            <Text style={styles.filterTitle} numberOfLines={2}>
              Заметки: {filterPosition ? positionLabel(filterPosition) : ""}
            </Text>
            <Pressable
              onPress={() => navigation.replace("Journal")}
              accessibilityRole="button"
              style={styles.filterAll}
            >
              <Text style={styles.link}>Все записи</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={styles.subtitle}>
              Личные заметки после {vocabulary.session.genPl} — видны только вам.
            </Text>
            <Pressable
              onPress={() => navigation.navigate("MyReviewClips")}
              accessibilityRole="button"
              style={styles.clipsRow}
            >
              <Icon name="videocam-outline" size={18} color={theme.colors.accent} />
              <Text style={styles.link}>Разбор своих видео</Text>
              <Icon name="chevron-forward" size={16} color={theme.colors.accent} />
            </Pressable>
            {focuses.length > 0 ? (
              <FocusPanel
                focuses={focuses}
                onCheck={check}
                onClear={(entry) => void dropFocus(entry)}
              />
            ) : null}
          </>
        )}

        <View style={styles.composer}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Что отработали, что получилось, над чем поработать…"
            placeholderTextColor={theme.colors.muted}
            multiline
            maxLength={5000}
            style={styles.input}
          />
          {composerOpen ? (
            <>
              <KindPicker value={kind} onChange={setKind} disabled={saving} />
              {kind === "game" ? (
                <GameFields value={game} onChange={setGame} disabled={saving} />
              ) : null}
              <PositionField
                workspaceId={workspaceId}
                text={body}
                value={position}
                onChange={setPosition}
                disabled={saving}
              />
            </>
          ) : null}
          <Pressable
            style={({ pressed }) => [
              styles.addBtn,
              (pressed || saving || !canAdd) && styles.addBtnDim,
            ]}
            onPress={() => void add()}
            disabled={saving || !canAdd}
          >
            <Text style={styles.addBtnText}>
              {saving ? "Сохраняем…" : "Добавить запись"}
            </Text>
          </Pressable>
        </View>

        {error && failedAction !== "edit" && (
          <ErrorRetry
            message={error}
            onRetry={() => void (failedAction === "save" ? add() : load())}
          />
        )}

        {!planFilter && summary && summary.total > 0 ? (
          <WeekSummary
            summary={summary}
            focusIds={liveFocusIds}
            // The panel already shows a check made within the last day.
            showLastCheck={!focuses.some((f) => f.id === summary.lastCheck?.entryId)}
            onFocus={(id) => void makeFocus(id)}
          />
        ) : null}

        {showKindFilter ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={styles.chips}
            accessibilityLabel="Тип записей"
          >
            {[null, ...KINDS].map((k) => {
              const selected = kindFilter === k
              return (
                <Pressable
                  key={k ?? "all"}
                  onPress={() => setKindFilter(k)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[styles.chip, selected && styles.chipOn]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextOn]}>
                    {k ? KIND_FILTER_LABEL[k] : "Все"}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        ) : null}

        {!entries && !error ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        ) : entries && entries.length === 0 ? (
          <Text style={styles.empty}>
            {kindFilter || planFilter
              ? "Таких записей пока нет."
              : `Пока пусто. Добавьте первую запись после ${vocabulary.session.gen}.`}
          </Text>
        ) : (
          <View style={styles.rows}>
            {entries?.map((entry) => {
              if (editing?.id === entry.id) {
                const editReady =
                  !!editing.draft.trim() && (editing.kind !== "game" || gameReady(editing.game))
                return (
                  <View key={entry.id} style={styles.card}>
                    <Text style={styles.cardDate}>{fmtJournalDate(entry.entryDate)}</Text>
                    <TextInput
                      value={editing.draft}
                      onChangeText={(draft) => setEditing({ ...editing, draft })}
                      multiline
                      autoFocus
                      maxLength={5000}
                      style={styles.input}
                      accessibilityLabel="Текст записи"
                    />
                    <KindPicker
                      value={editing.kind}
                      onChange={(k) => setEditing({ ...editing, kind: k })}
                      disabled={savingEdit}
                    />
                    {editing.kind === "game" ? (
                      <GameFields
                        value={editing.game}
                        onChange={(g) => setEditing({ ...editing, game: g })}
                        disabled={savingEdit}
                      />
                    ) : null}
                    <PositionField
                      workspaceId={workspaceId}
                      text={editing.draft}
                      value={editing.position}
                      onChange={(p) => setEditing({ ...editing, position: p })}
                      disabled={savingEdit}
                    />
                    {error && failedAction === "edit" && (
                      <Text style={styles.editError}>{error}</Text>
                    )}
                    <View style={styles.editActions}>
                      <Pressable
                        onPress={cancelEdit}
                        disabled={savingEdit}
                        style={styles.cancelBtn}
                      >
                        <Text style={styles.cancelText}>Отмена</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [
                          styles.addBtn,
                          (pressed || savingEdit || !editReady) && styles.addBtnDim,
                        ]}
                        onPress={() => void saveEdit()}
                        disabled={savingEdit || !editReady}
                      >
                        <Text style={styles.addBtnText}>
                          {savingEdit ? "Сохраняем…" : "Сохранить"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )
              }
              const score = entry.kind === "game" ? lastScore(entry.checks) : null
              // Type · plan · step, and a game's last score and win rate.
              const meta =
                [
                  entryMetaLine(entry),
                  score ? formatScore(score) : null,
                  score && entry.winRate !== null ? formatWinRate(entry.winRate) : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || null
              const setup = entry.kind === "game" ? gameSetupLine(entry) : null
              const focused = liveFocusIds.has(entry.id)
              return (
                <View key={entry.id} style={styles.card}>
                  <View style={styles.cardHead}>
                    <Text style={styles.cardDate}>
                      {fmtJournalDate(entry.entryDate)}
                      {focused ? <Text style={styles.focused}> · в фокусе</Text> : null}
                    </Text>
                    <Pressable
                      onPress={() => openMenu(entry)}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="Действия с записью"
                    >
                      <Icon name="ellipsis-horizontal" size={20} color={theme.colors.muted} />
                    </Pressable>
                  </View>
                  <Pressable
                    onPress={() => startEdit(entry)}
                    onLongPress={() => openMenu(entry)}
                    accessibilityRole="button"
                    accessibilityHint="Изменить запись"
                  >
                    <Text style={styles.cardBody}>{entry.body}</Text>
                  </Pressable>
                  {setup ? (
                    <Text style={styles.cardMeta} numberOfLines={2}>
                      {setup}
                    </Text>
                  ) : null}
                  {meta ? (
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {meta}
                    </Text>
                  ) : null}
                </View>
              )
            })}
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingContainer>
      </CenteredColumn>

      {menu.mounted && menuFor ? (
        <Sheet title="Запись" {...menu.sheetProps}>
          {liveFocusIds.has(menuFor.id) ? (
            <MenuRow
              icon="flag-outline"
              label="Снять фокус"
              onPress={() => menu.apply(() => void dropFocus(menuFor))}
            />
          ) : (
            <MenuRow
              icon="flag-outline"
              label={`Сделать фокусом на ${vocabulary.session.acc}`}
              onPress={() => menu.apply(() => void makeFocus(menuFor.id))}
            />
          )}
          <MenuRow
            icon="create-outline"
            label="Изменить"
            onPress={() => menu.run(() => startEdit(menuFor))}
          />
          <MenuRow
            icon="trash-outline"
            label="Удалить"
            destructive
            onPress={() => menu.run(() => remove(menuFor))}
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
  icon: "flag-outline" | "create-outline" | "trash-outline"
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
    body: { padding: theme.spacing(5), gap: theme.spacing(3) },
    center: { paddingVertical: theme.spacing(6), alignItems: "center" },
    subtitle: {
      ...theme.typography.body,
      color: theme.colors.muted,
      marginTop: -theme.spacing(1),
    },
    filterBar: { flexDirection: "row", alignItems: "center", gap: theme.spacing(3) },
    filterTitle: { flex: 1, color: theme.colors.text, fontSize: 16, fontWeight: "600" },
    filterAll: { minHeight: 44, justifyContent: "center" },
    clipsRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(2),
      minHeight: 44,
      alignSelf: "flex-start",
    },
    link: { color: theme.colors.accent, fontSize: 15, fontWeight: "600" },
    composer: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: theme.spacing(3),
    },
    input: {
      minHeight: 72,
      // Grows to ~7 lines, then scrolls inside, so the caret never slips
      // under the keyboard on a short (landscape) screen.
      maxHeight: 160,
      color: theme.colors.text,
      fontSize: 15,
      textAlignVertical: "top",
      padding: 0,
    },
    addBtn: {
      alignSelf: "flex-start",
      paddingHorizontal: theme.spacing(4),
      paddingVertical: theme.spacing(2),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.accent,
    },
    addBtnDim: { opacity: 0.5 },
    addBtnText: {
      color: theme.colors.accentText,
      fontWeight: "700",
      fontSize: 14,
    },
    chipsScroll: { flexGrow: 0 },
    chips: { gap: theme.spacing(2) },
    chip: {
      minHeight: 36,
      justifyContent: "center",
      paddingHorizontal: theme.spacing(3),
      borderRadius: theme.radius.full,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    chipOn: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
    chipText: { color: theme.colors.text, fontSize: 14, fontWeight: "500" },
    chipTextOn: { color: theme.colors.accentText, fontWeight: "700" },
    empty: { color: theme.colors.muted, fontSize: 14, lineHeight: 20 },
    rows: { gap: theme.spacing(3) },
    card: {
      padding: theme.spacing(4),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
      gap: theme.spacing(2),
    },
    cardHead: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    cardDate: { ...theme.typography.label, color: theme.colors.muted },
    focused: { color: theme.colors.accent },
    cardMeta: { color: theme.colors.muted, fontSize: 13 },
    editActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      alignItems: "center",
      gap: theme.spacing(2),
    },
    cancelBtn: {
      paddingHorizontal: theme.spacing(3),
      paddingVertical: theme.spacing(2),
      minHeight: 44,
      justifyContent: "center",
    },
    cancelText: { color: theme.colors.muted, fontWeight: "600", fontSize: 14 },
    editError: { color: theme.colors.danger, fontSize: 13, lineHeight: 18 },
    cardBody: {
      color: theme.colors.text,
      fontSize: 15,
      lineHeight: 21,
    },
    menuRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 48,
    },
    menuText: { fontSize: 16 },
  })
