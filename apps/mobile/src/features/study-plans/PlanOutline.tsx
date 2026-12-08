import React, { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from "react-native"

import type { StudyPlan } from "../../shared/api/study-plans"
import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { useToast } from "../../shared/components/Toast"
import { errorMessage } from "../../shared/error-message"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { comboLine, comboOf } from "./plan-combo"
import { sharedTitlePrefix } from "./plan-map-layout"
import {
  buildPlanTree,
  flattenPlanTree,
  type OutlineRow,
  type PlanLink,
  type TreeNode,
  subtreeEnd,
  toggleOpen,
} from "./plan-outline"
import { categoryHeads, techniqueLabel } from "./plan-tree-label"
import { MIN_TAP } from "./ZoomCanvas"

// Outline geometry: a column per depth, each row's marker centred in its
// column; the connector lines run through the column centres.
const PAD = 16
const COL = 20
const LINE = 1.5
const centre = (depth: number) => PAD + depth * COL + COL / 2

type ItemRow = OutlineRow & { node: Extract<TreeNode, { kind: "item" }> }

/**
 * «Дерево плана» as an outline: the plan on top, its situations under it
 * (one open at a time), their techniques, and the plan a technique leads to,
 * opened in place and loaded then (`load`). A technique opens a sheet with
 * its full title, play and its next plan.
 */
export function PlanOutline({
  rootId,
  plans,
  journalOn,
  load,
  onPlay,
  onOpenPlan,
  header,
}: {
  rootId: string
  // The plans loaded so far, the root among them.
  plans: ReadonlyMap<string, StudyPlan>
  // The member's journal notes per plan and step, shown quietly.
  journalOn: boolean
  load: (planId: string) => Promise<void>
  onPlay: (planId: string, index: number) => void
  onOpenPlan: (planId: string, title: string) => void
  header?: ReactNode
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { showToast } = useToast()
  const sheet = useSheetAction()
  const [selected, setSelected] = useState<ItemRow | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  // Read from async callbacks: the latest, not the render's.
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  })

  const rows = useMemo(() => {
    const tree = buildPlanTree(rootId, plans, open)
    return tree ? flattenPlanTree(tree) : []
  }, [rootId, plans, open])
  const categories = useMemo(
    () => new Map([...plans].map(([id, p]) => [id, categoryHeads(p.items.map((i) => i.title))])),
    [plans],
  )
  // A linked plan's title without what it shares with the root's
  // («Система · »); the root keeps its whole title.
  const rootTitle = plans.get(rootId)?.title ?? ""
  const short = (title: string) => title.slice(sharedTitlePrefix([rootTitle, title]).length)

  // Opening a situation folds the open one; when that one is above, the
  // list scrolls up by its rows so the tapped row stays under the finger.
  const scroll = useRef<ScrollViewInstance>(null)
  const scrollY = useRef(0)
  const heights = useRef(new Map<string, number>())
  const shift = useRef(0)
  useLayoutEffect(() => {
    if (!shift.current) return
    scroll.current?.scrollTo({ y: Math.max(0, scrollY.current - shift.current), animated: false })
    shift.current = 0
  }, [open])

  const toggleBranch = (index: number) => {
    const row = rows[index]
    const siblings: string[] = []
    let folded = 0
    rows.forEach((r, at) => {
      if (at === index || r.parentKey !== row.parentKey || r.node.kind !== "branch") return
      siblings.push(r.node.key)
      if (at > index || !r.expanded) return
      for (let i = at + 1; i < subtreeEnd(rows, at); i++) {
        folded += heights.current.get(rows[i].node.key) ?? 0
      }
    })
    if (!row.expanded) shift.current = folded
    setOpen((prev) => toggleOpen(prev, row.node.key, siblings))
  }
  const toggleLink = (link: PlanLink) => {
    setOpen((prev) => toggleOpen(prev, link.key))
    if (link.state !== "collapsed" || plans.has(link.planId)) return
    load(link.planId).catch((e: unknown) => {
      // Folded again meanwhile: nothing to undo or report.
      if (!openRef.current.has(link.key)) return
      setOpen((prev) => toggleOpen(prev, link.key))
      showToast(errorMessage(e, "Не удалось открыть план."), "error")
    })
  }

  const notesOf = (row: OutlineRow): number => {
    const { node } = row
    if (!journalOn || node.kind === "branch") return 0
    const plan = plans.get(node.planId)
    return (node.kind === "item" ? plan?.items[node.index]?.myNotesCount : plan?.myNotesCount) ?? 0
  }
  const notesMark = (count: number) =>
    count > 0 ? (
      <View style={styles.notes}>
        <Icon name="document-text-outline" size={13} color={theme.colors.muted} />
        <Text style={styles.trailingText}>{count}</Text>
      </View>
    ) : null
  const notesLabel = (count: number) => (count > 0 ? `, заметок: ${count}` : "")

  // The connector lines: ancestors' lines running on, the elbow into this
  // row's marker, and a line down to its children.
  const lines = ({ depth, rails, last, expanded }: OutlineRow) => (
    <>
      {rails.map((on, i) =>
        on ? <View key={i} style={[styles.vline, styles.full, { left: centre(i) - LINE / 2 }]} /> : null,
      )}
      {depth > 0 && (
        <>
          <View
            style={[
              styles.vline,
              last ? styles.upper : styles.full,
              { left: centre(depth - 1) - LINE / 2 },
            ]}
          />
          <View style={[styles.hline, { left: centre(depth - 1), width: COL - 7 }]} />
        </>
      )}
      {expanded && <View style={[styles.vline, styles.lower, { left: centre(depth) - LINE / 2 }]} />}
    </>
  )
  const markOffset = (depth: number) => ({ marginLeft: centre(depth) - MIN_TAP / 2 })
  const dot = <View style={styles.dot} />
  const chevron = (isOpen: boolean) => (
    <Icon name={isOpen ? "chevron-down" : "chevron-forward"} size={16} color={theme.colors.muted} />
  )

  const renderRow = (row: OutlineRow, index: number) => {
    const { node, depth } = row
    const notes = notesOf(row)
    let content: ReactNode
    if (node.kind === "branch") {
      content = (
        <Pressable
          onPress={() => toggleBranch(index)}
          accessibilityRole="button"
          accessibilityState={{ expanded: node.open }}
          accessibilityLabel={`${node.title}, техник: ${node.count}`}
          style={({ pressed }) => [styles.press, pressed && styles.pressed]}
        >
          <View style={[styles.mark, markOffset(depth)]}>{chevron(node.open)}</View>
          <Text style={[styles.label, styles.branchText]}>{node.title}</Text>
          {!node.open && <Text style={styles.trailingText}>{node.count}</Text>}
        </Pressable>
      )
    } else if (node.kind === "item") {
      const planCategories = categories.get(node.planId) ?? new Set<string>()
      const label = techniqueLabel(node.title, planCategories)
      const combo = comboOf(plans.get(node.planId)?.items ?? [], node.index, planCategories)
      const { link } = row
      const repeat = link?.state === "repeat"
      const opens = link && link.state !== "repeat" && link.state !== "far" ? link : null
      const select = () => {
        setSelected({ ...row, node })
        sheet.open()
      }
      const body = (
        <>
          <View style={styles.labelColumn}>
            <Text
              numberOfLines={2}
              style={[styles.itemText, !node.accessible && styles.lockedText]}
            >
              {label}
            </Text>
            {combo && (
              <Text numberOfLines={1} style={styles.comboText}>
                ↳ {comboLine(combo)}
              </Text>
            )}
          </View>
          {notesMark(notes)}
          {repeat && (
            <View style={styles.notes}>
              <Icon name="return-up-back" size={14} color={theme.colors.muted} />
            </View>
          )}
        </>
      )
      const a11y = `${node.title}${notesLabel(notes)}${
        link ? `, дальше план «${short(link.title)}»${repeat ? ", уже выше в дереве" : ""}` : ""
      }${combo ? `, связка: ${comboLine(combo)}` : ""}${node.accessible ? "" : ", недоступно"}`
      const leaf = node.accessible ? (
        dot
      ) : (
        <Icon name="lock-closed" size={12} color={theme.colors.mutedFaint} />
      )
      content =
        opens ? (
          <View style={styles.split}>
            <Pressable
              onPress={() => toggleLink(opens)}
              accessibilityRole="button"
              accessibilityState={{ expanded: row.expanded }}
              accessibilityLabel={`${row.expanded ? "Свернуть" : "Показать"} план «${short(opens.title)}»`}
              style={({ pressed }) => [styles.mark, markOffset(depth), pressed && styles.pressedMark]}
            >
              {chevron(row.expanded)}
            </Pressable>
            <Pressable
              onPress={select}
              accessibilityRole="button"
              accessibilityLabel={a11y}
              style={({ pressed }) => [styles.press, pressed && styles.pressed]}
            >
              {body}
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={select}
            accessibilityRole="button"
            accessibilityLabel={a11y}
            style={({ pressed }) => [styles.press, pressed && styles.pressed]}
          >
            <View style={[styles.mark, markOffset(depth)]}>{leaf}</View>
            {body}
          </Pressable>
        )
    } else if (node.state === "root") {
      content = (
        <View
          style={styles.press}
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${node.title}${notesLabel(notes)}`}
        >
          <View style={[styles.mark, markOffset(depth)]}>
            <View style={styles.rootDot} />
          </View>
          <Text style={[styles.label, styles.rootText]}>{node.title}</Text>
          {notesMark(notes)}
        </View>
      )
    } else {
      content = (
        <Pressable
          onPress={() => onOpenPlan(node.planId, node.title)}
          accessibilityRole="button"
          accessibilityLabel={`План «${node.title}»${notesLabel(notes)}`}
          style={({ pressed }) => [styles.press, pressed && styles.pressed]}
        >
          <View style={[styles.mark, markOffset(depth)]}>
            {node.state === "loading" ? (
              <ActivityIndicator size="small" color={theme.colors.muted} />
            ) : (
              <View style={styles.planRing} />
            )}
          </View>
          <Text numberOfLines={2} style={[styles.label, styles.planText]}>
            {short(node.title)}
          </Text>
          {notesMark(notes)}
          <Icon name="chevron-forward" size={16} color={theme.colors.mutedFaint} />
        </Pressable>
      )
    }
    return (
      <View
        key={node.key}
        style={styles.row}
        onLayout={(e) => heights.current.set(node.key, e.nativeEvent.layout.height)}
      >
        {content}
        {/* Over the row, so a pressed row's tint doesn't hide them. */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {lines(row)}
        </View>
      </View>
    )
  }

  const item = selected ? plans.get(selected.node.planId)?.items[selected.node.index] : null
  const link = selected?.link
  const combo = selected
    ? comboOf(
        plans.get(selected.node.planId)?.items ?? [],
        selected.node.index,
        categories.get(selected.node.planId) ?? new Set(),
      )
    : null
  const comboStep = combo && selected ? plans.get(selected.node.planId)?.items[combo.index] : null
  return (
    <>
      <ScrollView
        ref={scroll}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y
        }}
        scrollEventThrottle={16}
        contentContainerStyle={styles.content}
      >
        {header}
        {rows.map(renderRow)}
      </ScrollView>
      {sheet.mounted && selected && item && (
        <Sheet title={item.title} {...sheet.sheetProps}>
          <Pressable
            onPress={() =>
              sheet.run(() => onPlay(selected.node.planId, selected.node.index))
            }
            disabled={!item.accessible}
            accessibilityRole="button"
            accessibilityState={{ disabled: !item.accessible }}
            style={[styles.playButton, !item.accessible && styles.playButtonOff]}
          >
            <Icon
              name={item.accessible ? "play" : "lock-closed"}
              size={16}
              color={item.accessible ? theme.colors.accentText : theme.colors.muted}
            />
            <Text style={[styles.playText, !item.accessible && styles.playTextOff]}>
              {item.accessible ? "Смотреть" : "Видео недоступно"}
            </Text>
          </Pressable>
          {combo && (
            <View style={styles.comboBlock}>
              <Text style={styles.comboSheetText}>↳ {comboLine(combo)}</Text>
              {comboStep?.accessible && (
                <Pressable
                  onPress={() => sheet.run(() => onPlay(selected.node.planId, combo.index))}
                  accessibilityRole="button"
                  style={styles.planButton}
                >
                  <Text numberOfLines={2} style={styles.planButtonText}>
                    Смотреть «{combo.label}»
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          {link && (
            <Pressable
              onPress={() => sheet.run(() => onOpenPlan(link.planId, link.title))}
              accessibilityRole="button"
              style={styles.planButton}
            >
              <Text numberOfLines={2} style={styles.planButtonText}>
                Открыть план «{short(link.title)}»
              </Text>
            </Pressable>
          )}
        </Sheet>
      )}
    </>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    content: { paddingTop: theme.spacing(2), paddingBottom: theme.spacing(8) },
    row: { minHeight: MIN_TAP },
    split: { flex: 1, flexDirection: "row" },
    press: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      minHeight: MIN_TAP,
      paddingRight: PAD,
      paddingVertical: theme.spacing(2),
    },
    pressed: { backgroundColor: theme.colors.surfaceMuted },
    pressedMark: { opacity: 0.6 },
    mark: {
      width: MIN_TAP,
      alignSelf: "stretch",
      alignItems: "center",
      justifyContent: "center",
    },
    label: { flex: 1, marginLeft: -theme.spacing(1), color: theme.colors.text },
    rootText: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
    branchText: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
    labelColumn: { flex: 1, marginLeft: -theme.spacing(1), gap: 2 },
    itemText: { fontSize: 15, lineHeight: 20, color: theme.colors.text },
    comboText: { fontSize: 13, lineHeight: 18, color: theme.colors.muted },
    comboBlock: { gap: theme.spacing(1) },
    comboSheetText: { fontSize: 15, lineHeight: 21, color: theme.colors.muted },
    lockedText: { color: theme.colors.muted },
    planText: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
    trailingText: { marginLeft: theme.spacing(2), fontSize: 13, color: theme.colors.muted },
    notes: { flexDirection: "row", alignItems: "center", marginLeft: theme.spacing(2), gap: 2 },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.mutedFaint },
    rootDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.accent },
    planRing: {
      width: 10,
      height: 10,
      borderRadius: 5,
      borderWidth: 2,
      borderColor: theme.colors.accent,
    },
    vline: { position: "absolute", width: LINE, backgroundColor: theme.colors.mutedFaint },
    full: { top: 0, bottom: 0 },
    upper: { top: 0, height: "50%" },
    lower: { top: "50%", bottom: 0, marginTop: 9 },
    hline: {
      position: "absolute",
      top: "50%",
      height: LINE,
      marginTop: -LINE / 2,
      backgroundColor: theme.colors.mutedFaint,
    },
    playButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: theme.spacing(2),
      minHeight: 48,
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.accent,
    },
    playButtonOff: { backgroundColor: theme.colors.surfaceMuted },
    playText: { color: theme.colors.accentText, fontSize: 15, fontWeight: "700" },
    playTextOff: { color: theme.colors.muted },
    planButton: { alignItems: "center", justifyContent: "center", minHeight: 48 },
    planButtonText: {
      color: theme.colors.accent,
      fontSize: 15,
      fontWeight: "600",
      textAlign: "center",
    },
  })
