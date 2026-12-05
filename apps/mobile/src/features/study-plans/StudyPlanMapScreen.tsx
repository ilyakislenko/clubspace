import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import Svg, { G, Path, Polygon } from "react-native-svg"

import type { RootStackParamList } from "../../app/navigation"
import { getMyStudyPlanMap } from "../../shared/api/study-plans"
import { useAuth } from "../../shared/auth-context"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { pluralRu } from "../../shared/format-ru"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { layoutPlanMap, NODE_H, NODE_W, sharedTitlePrefix } from "./plan-map-layout"
import { planMapCacheKey } from "./plan-store"

type Props = NativeStackScreenProps<RootStackParamList, "StudyPlanMap">

// Smallest keeps node titles (13 × zoom) at about 10pt.
const ZOOMS = [0.8, 0.9, 1, 1.25, 1.6]
const START_ZOOM = ZOOMS.indexOf(1)
const MIN_TAP = 44
const LABEL_W = 128

type Point = { x: number; y: number }

// «Карта планов»: the member's plans as boxes and their «Дальше → …» links as
// arrows, laid out left to right. Tap a plan to light up its links and list
// where it leads; a transition plays its moment. Scrolls both ways; «+»/«−»
// zoom. Plans without links sit under the map.
export function StudyPlanMapScreen({ navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const workspaceId = workspace?.workspaceId ?? null
  const map = useCachedResource(
    workspaceId ? planMapCacheKey(workspaceId) : null,
    useCallback(
      async () => await getMyStudyPlanMap({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  const data = map.data
  const layout = useMemo(
    () =>
      data
        ? layoutPlanMap(
            data.nodes.map((n) => n.id),
            data.edges.map((e) => ({ from: e.fromPlanId, to: e.toPlanId })),
          )
        : null,
    [data],
  )
  const titles = useMemo(
    () => new Map((data?.nodes ?? []).map((n) => [n.id, n.title])),
    [data],
  )
  // On the map, without a prefix every title shares («Система · …»).
  const shortTitles = useMemo(() => {
    const nodes = data?.nodes ?? []
    const prefix = sharedTitlePrefix(nodes.map((n) => n.title))
    return new Map(nodes.map((n) => [n.id, n.title.slice(prefix.length)]))
  }, [data])
  const edgeItems = useMemo(
    () =>
      new Map((data?.edges ?? []).map((e) => [`${e.fromPlanId}>${e.toPlanId}`, e.items])),
    [data],
  )

  const [picked, setPicked] = useState<string | null>(null)
  // A plan deleted meanwhile drops out of the selection.
  const selected = picked && titles.has(picked) ? picked : null
  const sheet = useSheetAction()

  const [zoomIndex, setZoomIndex] = useState(START_ZOOM)
  const zoom = ZOOMS[zoomIndex]
  // Keep the middle of the view in place when zooming.
  const vertical = useRef<ScrollViewInstance>(null)
  const horizontal = useRef<ScrollViewInstance>(null)
  const offset = useRef<Point>({ x: 0, y: 0 })
  const viewport = useRef<Point>({ x: 0, y: 0 })
  const pendingScroll = useRef<Point | null>(null)
  const zoomTo = (next: number) => {
    const ratio = ZOOMS[next] / zoom
    const { x, y } = offset.current
    pendingScroll.current = {
      x: Math.max(0, (x + viewport.current.x / 2) * ratio - viewport.current.x / 2),
      y: Math.max(0, (y + viewport.current.y / 2) * ratio - viewport.current.y / 2),
    }
    setZoomIndex(next)
  }
  useEffect(() => {
    const target = pendingScroll.current
    if (!target) return
    pendingScroll.current = null
    horizontal.current?.scrollTo({ x: target.x, animated: false })
    vertical.current?.scrollTo({ y: target.y, animated: false })
  }, [zoomIndex])

  // A plan leading nowhere has nothing to list: straight to the plan, its
  // incoming links lit for the way back.
  const open = (id: string) => {
    setPicked(id)
    if (data?.edges.some((e) => e.fromPlanId === id)) sheet.open()
    else openPlan(id)
  }
  const openPlan = (id: string) =>
    navigation.navigate("StudyPlan", { planId: id, title: titles.get(id) })

  if (map.loading && !data) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={theme.colors.accent} />
      </View>
    )
  }
  if (!data || !layout) {
    return (
      <View style={styles.root}>
        <ErrorRetry message={map.error ?? "Не удалось загрузить карту."} onRetry={map.refetch} />
      </View>
    )
  }

  const touches = (e: { from: string; to: string }) =>
    selected != null && (e.from === selected || e.to === selected)
  const neighbours = new Set(
    layout.edges.filter(touches).flatMap((e) => [e.from, e.to]),
  )
  // Lit links last, so they draw over the rest.
  const edges = [...layout.edges].sort((a, b) => Number(touches(a)) - Number(touches(b)))
  const outgoing = selected
    ? data.edges
        .filter((e) => e.fromPlanId === selected)
        .flatMap((e) => e.items.map((item) => ({ ...item, toPlanId: e.toPlanId })))
        .sort((a, b) => a.index - b.index)
    : []
  // Every node's tap area is at least MIN_TAP tall, the box centred in it
  // (react-native-web ignores hitSlop).
  const nodeH = NODE_H * zoom
  const slotH = Math.max(nodeH, MIN_TAP)

  const canvas = (
    <ScrollView
      ref={horizontal}
      horizontal
      onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current.x = e.nativeEvent.contentOffset.x
      }}
      onLayout={(e: LayoutChangeEvent) => {
        viewport.current.x = e.nativeEvent.layout.width
      }}
      scrollEventThrottle={16}
    >
      <Pressable
        onPress={() => setPicked(null)}
        // Structural: catches taps on empty canvas; never a button wrapping
        // the node buttons, and no dim on press or hover.
        accessibilityRole="none"
        style={{ width: layout.width * zoom, height: layout.height * zoom }}
      >
        <Svg
          width={layout.width * zoom}
          height={layout.height * zoom}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          {edges.map((e) => {
            const lit = touches(e)
            const color = lit ? theme.colors.accent : theme.colors.borderStrong
            // At rest the flow (left to right) reads first; links in a column
            // and back arcs are quieter.
            const opacity = selected ? (lit ? 1 : 0.3) : e.kind === "forward" ? 1 : 0.6
            return (
              <G key={`${e.from}>${e.to}`} opacity={opacity}>
                <Path d={e.path} stroke={color} strokeWidth={lit ? 2.5 : 1.5} fill="none" />
                <Polygon points={e.arrow} fill={color} />
                {e.arrowStart && <Polygon points={e.arrowStart} fill={color} />}
              </G>
            )
          })}
        </Svg>

        {edges.map((e) => {
          const forth = edgeItems.get(`${e.from}>${e.to}`) ?? []
          const back = e.both ? (edgeItems.get(`${e.to}>${e.from}`) ?? []) : []
          // The selected plan's own moves first.
          const items = selected === e.to ? [...back, ...forth] : [...forth, ...back]
          const lit = touches(e)
          // At rest: how many moves a link carries, when more than one. Lit:
          // the first move's name.
          const text = lit
            ? `${items[0]?.title ?? ""}${items.length > 1 ? ` +${items.length - 1}` : ""}`
            : !selected && items.length > 1
              ? String(items.length)
              : null
          if (!text) return null
          return (
            <View
              key={`label:${e.from}>${e.to}`}
              pointerEvents="none"
              style={[
                styles.labelSlot,
                {
                  // Kept inside the canvas (a lateral arc's label in the
                  // last column would hang off its right edge).
                  left:
                    Math.min(
                      Math.max(0, e.labelX - LABEL_W / 2),
                      layout.width - LABEL_W,
                    ) * zoom,
                  top: e.labelY * zoom - 10 * zoom,
                  width: LABEL_W * zoom,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  lit && styles.labelLit,
                  { fontSize: 11 * zoom, lineHeight: 16 * zoom, paddingHorizontal: 5 * zoom },
                ]}
              >
                {text}
              </Text>
            </View>
          )
        })}

        {layout.nodes.map((n) => {
          const title = titles.get(n.id) ?? ""
          const isSelected = n.id === selected
          const leads = data.edges.filter((e) => e.fromPlanId === n.id).length
          return (
            <Pressable
              key={n.id}
              onPress={() => open(n.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={
                leads > 0
                  ? `${title}, ведёт в ${leads} ${pluralRu(leads, "план", "плана", "планов")}`
                  : title
              }
              style={[
                styles.nodeSlot,
                {
                  left: n.x * zoom,
                  top: n.y * zoom - (slotH - nodeH) / 2,
                  width: NODE_W * zoom,
                  height: slotH,
                },
                selected && !neighbours.has(n.id) && styles.faded,
              ]}
            >
              <View
                style={[
                  styles.node,
                  { height: nodeH, paddingHorizontal: 10 * zoom },
                  isSelected && styles.nodeSelected,
                ]}
              >
                <Text
                  numberOfLines={2}
                  style={[styles.nodeTitle, { fontSize: 13 * zoom, lineHeight: 17 * zoom }]}
                >
                  {shortTitles.get(n.id)}
                </Text>
              </View>
            </Pressable>
          )
        })}
      </Pressable>
    </ScrollView>
  )

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      {map.stale && (
        <View style={styles.notice}>
          <OfflineNotice message="Нет сети — показана сохранённая карта" />
        </View>
      )}
      {layout.nodes.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Пока нет связей</Text>
          <Text style={styles.emptyHint}>
            Укажите у фрагмента плана «Дальше» — здесь появится стрелка к следующему
            плану.
          </Text>
        </View>
      ) : (
        <>
          <ScrollView
            ref={vertical}
            onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
              offset.current.y = e.nativeEvent.contentOffset.y
            }}
            onLayout={(e: LayoutChangeEvent) => {
              viewport.current.y = e.nativeEvent.layout.height
            }}
            scrollEventThrottle={16}
            contentContainerStyle={styles.scrollContent}
          >
            {canvas}
            {layout.isolated.length > 0 && (
              <View style={styles.isolated}>
                <Text style={styles.isolatedTitle}>Без связей</Text>
                <View style={styles.isolatedRow}>
                  {layout.isolated.map((id) => (
                    <Pressable
                      key={id}
                      onPress={() => openPlan(id)}
                      accessibilityRole="button"
                      accessibilityLabel={`План ${titles.get(id) ?? ""}`}
                      style={({ pressed }) => [styles.lone, pressed && styles.pressed]}
                    >
                      <Text numberOfLines={2} style={styles.loneTitle}>
                        {shortTitles.get(id)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          <View style={styles.zoom}>
            <Pressable
              onPress={() => zoomTo(zoomIndex + 1)}
              disabled={zoomIndex === ZOOMS.length - 1}
              accessibilityRole="button"
              accessibilityLabel="Крупнее"
              style={({ pressed }) => [
                styles.zoomButton,
                zoomIndex === ZOOMS.length - 1 && styles.zoomDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="add" size={22} color={theme.colors.text} />
            </Pressable>
            <Pressable
              onPress={() => zoomTo(zoomIndex - 1)}
              disabled={zoomIndex === 0}
              accessibilityRole="button"
              accessibilityLabel="Мельче"
              style={({ pressed }) => [
                styles.zoomButton,
                zoomIndex === 0 && styles.zoomDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="remove" size={22} color={theme.colors.text} />
            </Pressable>
          </View>
        </>
      )}

      {sheet.mounted && selected && (
        <Sheet title={titles.get(selected) ?? ""} {...sheet.sheetProps}>
          {outgoing.map((t) => {
            const target = titles.get(t.toPlanId) ?? ""
            return (
              <Pressable
                key={t.itemId}
                disabled={!t.accessible}
                onPress={() =>
                  sheet.run(() =>
                    navigation.navigate("Video", {
                      videoId: t.videoId,
                      title: t.title,
                      startAt: t.startSec,
                      planId: selected,
                      planItemIndex: t.index,
                    }),
                  )
                }
                accessibilityRole="button"
                accessibilityState={{ disabled: !t.accessible }}
                accessibilityLabel={`${t.branch ? `${t.branch}, ` : ""}${t.title}, дальше план «${target}»${t.accessible ? "" : ", недоступно"}`}
                style={({ pressed }) => [styles.move, pressed && styles.pressed]}
              >
                <View style={styles.moveText}>
                  <Text numberOfLines={2} style={styles.moveTitle}>
                    {t.branch ? <Text style={styles.moveBranch}>{t.branch} → </Text> : null}
                    {t.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.moveTarget}>
                    → {shortTitles.get(t.toPlanId)}
                  </Text>
                </View>
                <Icon
                  name={t.accessible ? "play" : "lock-closed"}
                  size={18}
                  color={t.accessible ? theme.colors.accent : theme.colors.mutedFaint}
                />
              </Pressable>
            )
          })}
          <Pressable
            onPress={() => sheet.run(() => openPlan(selected))}
            accessibilityRole="button"
            style={({ pressed }) => [styles.openButton, pressed && styles.pressed]}
          >
            <Text style={styles.openText}>Открыть план</Text>
          </Pressable>
        </Sheet>
      )}
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    center: { alignItems: "center", justifyContent: "center" },
    notice: { paddingHorizontal: theme.spacing(5), paddingTop: theme.spacing(3) },
    scrollContent: { paddingBottom: theme.spacing(24) },
    pressed: { opacity: 0.85 },
    faded: { opacity: 0.4 },
    nodeSlot: { position: "absolute", justifyContent: "center" },
    node: {
      justifyContent: "center",
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    nodeSelected: {
      borderWidth: 2,
      borderColor: theme.colors.accent,
      backgroundColor: theme.colors.accentSoft,
    },
    nodeTitle: { color: theme.colors.text, fontWeight: "600" },
    labelSlot: { position: "absolute", alignItems: "center" },
    label: {
      maxWidth: "100%",
      overflow: "hidden",
      borderRadius: theme.radius.full,
      color: theme.colors.muted,
      backgroundColor: theme.colors.background,
      fontWeight: "600",
    },
    labelLit: { color: theme.colors.accent },
    isolated: {
      paddingHorizontal: theme.spacing(5),
      paddingTop: theme.spacing(4),
      gap: theme.spacing(2),
    },
    isolatedTitle: { ...theme.typography.label },
    isolatedRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing(2) },
    lone: {
      width: NODE_W,
      minHeight: MIN_TAP,
      justifyContent: "center",
      paddingHorizontal: 10,
      paddingVertical: theme.spacing(1),
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    loneTitle: { color: theme.colors.text, fontSize: 13, fontWeight: "600" },
    zoom: {
      position: "absolute",
      right: theme.spacing(4),
      bottom: theme.spacing(6),
      gap: theme.spacing(2),
    },
    zoomButton: {
      width: MIN_TAP,
      height: MIN_TAP,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surfaceElevated,
      ...theme.shadows.sm,
    },
    zoomDisabled: { opacity: 0.4 },
    empty: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: theme.spacing(8),
    },
    emptyTitle: {
      ...theme.typography.heading,
      color: theme.colors.text,
      marginBottom: theme.spacing(2),
    },
    emptyHint: {
      ...theme.typography.body,
      color: theme.colors.muted,
      textAlign: "center",
    },
    move: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
      minHeight: 48,
      paddingVertical: theme.spacing(2),
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
    },
    moveText: { flex: 1, gap: 2 },
    moveTitle: { ...theme.typography.body, color: theme.colors.text },
    moveBranch: { color: theme.colors.muted },
    moveTarget: { fontSize: 13, color: theme.colors.muted },
    openButton: {
      alignItems: "center",
      justifyContent: "center",
      minHeight: 48,
      marginTop: theme.spacing(1),
      borderRadius: theme.radius.full,
      backgroundColor: theme.colors.accent,
    },
    openText: { color: theme.colors.accentText, fontSize: 15, fontWeight: "700" },
  })
