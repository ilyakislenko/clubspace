import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import Svg, { Path } from "react-native-svg"

import type { RootStackParamList } from "../../app/navigation"
import { getMyStudyPlan, listMyStudyPlans, type StudyPlan } from "../../shared/api/study-plans"
import { useAuth } from "../../shared/auth-context"
import { subscribeInvalidation } from "../../shared/cache/cache-events"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { Pressable } from "../../shared/components/Pressable"
import { useToast } from "../../shared/components/Toast"
import { errorMessage } from "../../shared/error-message"
import { isFeatureEnabled } from "../../shared/feature-flags"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { sharedTitlePrefix } from "./plan-map-layout"
import { loadStudyPlan, planCacheKey, plansCacheKey } from "./plan-store"
import {
  buildPlanTree,
  layoutPlanTree,
  type PlacedTreeNode,
  TREE_NODE_H,
  TREE_NODE_W,
} from "./plan-tree-layout"
import { MIN_TAP, ZoomCanvas } from "./ZoomCanvas"

type Props = NativeStackScreenProps<RootStackParamList, "PlanTree">

// «Дерево плана»: one plan as a small tree, left to right — its situations,
// their techniques, and the plans those lead to, folded until opened (each
// opened plan loads then, cached like the plan screen). A technique plays its
// moment; a plan's name opens that plan.
export function PlanTreeScreen({ route, navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const { showToast } = useToast()
  const { planId } = route.params
  const workspaceId = workspace?.workspaceId ?? null
  // The member's journal notes per plan and step, shown quietly when the
  // club has the journal (loaded plans only).
  const journalOn = isFeatureEnabled(workspace, "journal")
  const root = useCachedResource(
    workspaceId ? planCacheKey(workspaceId, planId) : null,
    useCallback(
      async () => await getMyStudyPlan({ workspaceId: workspaceId!, planId }),
      [workspaceId, planId],
    ),
  )
  // Every plan's title, for the prefix they all share («Система · …»).
  const list = useCachedResource(
    workspaceId ? plansCacheKey(workspaceId) : null,
    useCallback(
      async () => await listMyStudyPlans({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  const prefix = useMemo(
    () => sharedTitlePrefix((list.data?.items ?? []).map((p) => p.title)),
    [list.data],
  )
  const short = (title: string) => (title.startsWith(prefix) ? title.slice(prefix.length) : title)

  // Plans opened in the tree, loaded on the way; nodes flipped from their
  // default fold (buildPlanTree).
  const [loaded, setLoaded] = useState<ReadonlyMap<string, StudyPlan>>(new Map())
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  // Read from async callbacks: the latest of each, not the render's.
  const loadedRef = useRef(loaded)
  const toggledRef = useRef(toggled)
  useEffect(() => {
    loadedRef.current = loaded
    toggledRef.current = toggled
  })
  const plans = useMemo(() => {
    const all = new Map(loaded)
    if (root.data) all.set(planId, root.data)
    return all
  }, [loaded, root.data, planId])
  const layout = useMemo(() => {
    const tree = buildPlanTree(planId, plans, toggled)
    return tree ? layoutPlanTree(tree) : null
  }, [planId, plans, toggled])

  // One request per plan at a time.
  const inFlight = useRef(new Map<string, Promise<void>>())
  const load = useCallback(
    (id: string): Promise<void> => {
      const pending = inFlight.current.get(id)
      if (pending) return pending
      if (!workspaceId) return Promise.resolve()
      const request = loadStudyPlan(workspaceId, id)
        .then((plan) => setLoaded((prev) => new Map(prev).set(plan.id, plan)))
        .finally(() => inFlight.current.delete(id))
      inFlight.current.set(id, request)
      return request
    },
    [workspaceId],
  )
  // A plan edit (anywhere) refreshes the plans opened here; what's open stays.
  useEffect(() => {
    if (!workspaceId) return
    return subscribeInvalidation(plansCacheKey(workspaceId), () => {
      for (const id of loadedRef.current.keys()) {
        load(id).catch(() => {
          /* keep the copy on screen */
        })
      }
    })
  }, [workspaceId, load])

  const flip = (key: string) =>
    setToggled((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const toggle = (node: PlacedTreeNode & { kind: "plan" }) => {
    flip(node.key)
    if (node.state !== "collapsed" || plans.has(node.planId)) return
    load(node.planId).catch((e: unknown) => {
      // Folded again meanwhile: nothing to undo or report.
      if (!toggledRef.current.has(node.key)) return
      flip(node.key)
      showToast(errorMessage(e, "Не удалось открыть план."), "error")
    })
  }
  const openPlan = (id: string, title: string) =>
    navigation.push("StudyPlan", { planId: id, title })
  const play = (node: PlacedTreeNode & { kind: "item" }) => {
    const item = plans.get(node.planId)?.items[node.index]
    if (!item?.accessible) return
    navigation.navigate("Video", {
      videoId: item.videoId,
      title: item.video?.title ?? item.title,
      startAt: item.startSec,
      planId: node.planId,
      planItemIndex: node.index,
    })
  }

  if (root.loading && !root.data) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={theme.colors.accent} />
      </View>
    )
  }
  if (!layout) {
    return (
      <View style={styles.root}>
        <ErrorRetry message={root.error ?? "Не удалось загрузить план."} onRetry={root.refetch} />
      </View>
    )
  }

  const drawing = (zoom: number) => {
    // Every tap area is at least MIN_TAP tall, the box centred in it
    // (react-native-web ignores hitSlop).
    const nodeH = TREE_NODE_H * zoom
    const slotH = Math.max(nodeH, MIN_TAP)
    const text = { fontSize: 13 * zoom, lineHeight: 17 * zoom }
    const notesOf = (n: PlacedTreeNode): number => {
      if (!journalOn || n.kind === "branch") return 0
      const plan = plans.get(n.planId)
      return (n.kind === "item" ? plan?.items[n.index]?.myNotesCount : plan?.myNotesCount) ?? 0
    }
    const notesMark = (count: number) =>
      count > 0 ? (
        <View style={styles.notes}>
          <Icon name="document-text-outline" size={11 * zoom} color={theme.colors.muted} />
          <Text style={[styles.notesText, { fontSize: 11 * zoom }]}>{count}</Text>
        </View>
      ) : null
    const notesLabel = (count: number) => (count > 0 ? `, заметок: ${count}` : "")
    const node = (n: PlacedTreeNode) => {
      const title = n.kind === "branch" ? n.title : short(n.title)
      const notes = notesOf(n)
      let content: React.ReactNode
      if (n.kind === "branch") {
        content = (
          <Pressable
            onPress={() => flip(n.key)}
            accessibilityRole="button"
            accessibilityState={{ expanded: n.open }}
            accessibilityLabel={`${n.title}, ${n.count}`}
            style={({ pressed }) => [styles.fill, styles.row, pressed && styles.pressed]}
          >
            <Text numberOfLines={2} style={[styles.branchText, text]}>
              {title} · {n.count}
            </Text>
            <Icon
              name={n.open ? "chevron-back" : "chevron-forward"}
              size={16 * zoom}
              color={theme.colors.muted}
            />
          </Pressable>
        )
      } else if (n.kind === "item") {
        content = (
          <Pressable
            onPress={() => play(n)}
            disabled={!n.accessible}
            accessibilityRole="button"
            accessibilityState={{ disabled: !n.accessible }}
            accessibilityLabel={`${n.accessible ? n.title : `${n.title}, недоступно`}${notesLabel(notes)}`}
            style={({ pressed }) => [styles.fill, styles.row, pressed && styles.pressed]}
          >
            <Text numberOfLines={2} style={[styles.itemText, text]}>
              {title}
            </Text>
            {notesMark(notes)}
            <Icon
              name={n.accessible ? "play" : "lock-closed"}
              size={14 * zoom}
              color={n.accessible ? theme.colors.accent : theme.colors.mutedFaint}
            />
          </Pressable>
        )
      } else if (n.state === "root") {
        content = (
          <View
            style={[styles.fill, styles.row]}
            accessible
            accessibilityLabel={`${n.title}${notesLabel(notes)}`}
          >
            <Text numberOfLines={2} style={[styles.planText, styles.grow, text]}>
              {title}
            </Text>
            {notesMark(notes)}
          </View>
        )
      } else if (n.state === "repeat") {
        content = (
          <Pressable
            onPress={() => openPlan(n.planId, n.title)}
            accessibilityRole="button"
            accessibilityLabel={`План «${n.title}», уже выше в дереве`}
            style={({ pressed }) => [styles.fill, pressed && styles.pressed]}
          >
            <Text numberOfLines={2} style={[styles.repeatText, text]}>
              ↩ {title}
            </Text>
          </Pressable>
        )
      } else {
        const folded = n.state === "collapsed"
        content = (
          <View style={styles.row}>
            <Pressable
              onPress={() => openPlan(n.planId, n.title)}
              accessibilityRole="button"
              accessibilityLabel={`План «${n.title}»${notesLabel(notes)}`}
              style={({ pressed }) => [styles.fill, styles.row, styles.stretch, pressed && styles.pressed]}
            >
              <Text numberOfLines={2} style={[styles.planText, styles.grow, text]}>
                {title}
              </Text>
              {notesMark(notes)}
            </Pressable>
            <Pressable
              onPress={() => toggle(n)}
              accessibilityRole="button"
              accessibilityState={{ expanded: !folded }}
              accessibilityLabel={`${folded ? "Развернуть" : "Свернуть"} «${n.title}»`}
              style={({ pressed }) => [styles.chevron, pressed && styles.pressed]}
            >
              {n.state === "loading" ? (
                <ActivityIndicator size="small" color={theme.colors.muted} />
              ) : (
                <Icon
                  name={folded ? "chevron-forward" : "chevron-back"}
                  size={18}
                  color={theme.colors.muted}
                />
              )}
            </Pressable>
          </View>
        )
      }
      return (
        <View
          key={n.key}
          style={[
            styles.slot,
            {
              left: n.x * zoom,
              top: n.y * zoom - (slotH - nodeH) / 2,
              width: TREE_NODE_W * zoom,
              height: slotH,
            },
          ]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.box,
              n.kind === "plan" && styles.planBox,
              n.kind === "plan" && n.state === "root" && styles.rootBox,
              n.kind === "branch" && styles.branchBox,
              n.kind === "plan" && n.state === "repeat" && styles.branchBox,
              { top: (slotH - nodeH) / 2, height: nodeH },
            ]}
          />
          <View style={[styles.content, { paddingLeft: 10 * zoom }]}>{content}</View>
        </View>
      )
    }
    return (
      <>
        <Svg
          width={layout.width * zoom}
          height={layout.height * zoom}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          {layout.links.map((l) => (
            <Path
              key={l.key}
              d={l.path}
              stroke={theme.colors.borderStrong}
              strokeWidth={1.5}
              fill="none"
            />
          ))}
        </Svg>
        {layout.nodes.map(node)}
      </>
    )
  }

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      {root.stale && (
        <View style={styles.notice}>
          <OfflineNotice message="Нет сети — показан сохранённый план" />
        </View>
      )}
      <ZoomCanvas width={layout.width} height={layout.height}>
        {drawing}
      </ZoomCanvas>
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    center: { alignItems: "center", justifyContent: "center" },
    notice: { paddingHorizontal: theme.spacing(5), paddingTop: theme.spacing(3) },
    pressed: { opacity: 0.85 },
    slot: { position: "absolute" },
    box: {
      position: "absolute",
      left: 0,
      right: 0,
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    planBox: { borderColor: theme.colors.borderStrong },
    rootBox: {
      borderWidth: 2,
      borderColor: theme.colors.accent,
      backgroundColor: theme.colors.accentSoft,
    },
    // A situation: a quiet label on the line, no box.
    branchBox: { borderWidth: 0, backgroundColor: "transparent" },
    content: { flex: 1, flexDirection: "row" },
    fill: { flex: 1, justifyContent: "center", paddingRight: theme.spacing(2) },
    row: { flex: 1, flexDirection: "row", alignItems: "center" },
    stretch: { alignSelf: "stretch" },
    chevron: { width: MIN_TAP, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
    planText: { color: theme.colors.text, fontWeight: "700" },
    itemText: { flex: 1, color: theme.colors.text },
    branchText: { flex: 1, color: theme.colors.muted, fontWeight: "600" },
    repeatText: { color: theme.colors.muted },
    grow: { flex: 1 },
    notes: { flexDirection: "row", alignItems: "center", gap: 2, marginRight: 4 },
    notesText: { color: theme.colors.muted, fontWeight: "600" },
  })
