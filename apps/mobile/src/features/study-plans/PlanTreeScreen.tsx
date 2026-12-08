import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator, StyleSheet, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { RootStackParamList } from "../../app/navigation"
import { getMyStudyPlan, type StudyPlan } from "../../shared/api/study-plans"
import { useAuth } from "../../shared/auth-context"
import { subscribeInvalidation } from "../../shared/cache/cache-events"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { isFeatureEnabled } from "../../shared/feature-flags"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { loadStudyPlan, planCacheKey, plansCacheKey } from "./plan-store"
import { PlanOutline } from "./PlanOutline"

type Props = NativeStackScreenProps<RootStackParamList, "PlanTree">

// «Дерево плана»: one plan as an outline, top to bottom — its situations,
// their techniques, and the plans those lead to, folded until opened (each
// opened plan loads then, cached like the plan screen).
export function PlanTreeScreen({ route, navigation }: Props) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace } = useAuth()
  const { planId } = route.params
  const workspaceId = workspace?.workspaceId ?? null
  const root = useCachedResource(
    workspaceId ? planCacheKey(workspaceId, planId) : null,
    useCallback(
      async () => await getMyStudyPlan({ workspaceId: workspaceId!, planId }),
      [workspaceId, planId],
    ),
  )

  // Plans opened in the tree, loaded on the way.
  const [loaded, setLoaded] = useState<ReadonlyMap<string, StudyPlan>>(new Map())
  // Read from the invalidation callback: the latest, not the render's.
  const loadedRef = useRef(loaded)
  useEffect(() => {
    loadedRef.current = loaded
  })
  const plans = useMemo(() => {
    const all = new Map(loaded)
    if (root.data) all.set(planId, root.data)
    return all
  }, [loaded, root.data, planId])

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

  const play = (inPlan: string, index: number) => {
    const item = plans.get(inPlan)?.items[index]
    if (!item?.accessible) return
    navigation.navigate("Video", {
      videoId: item.videoId,
      title: item.video?.title ?? item.title,
      startAt: item.startSec,
      planId: inPlan,
      planItemIndex: index,
    })
  }

  if (root.loading && !root.data) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={theme.colors.accent} />
      </View>
    )
  }
  if (!root.data) {
    return (
      <View style={styles.root}>
        <ErrorRetry message={root.error ?? "Не удалось загрузить план."} onRetry={root.refetch} />
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <PlanOutline
        rootId={planId}
        plans={plans}
        journalOn={isFeatureEnabled(workspace, "journal")}
        load={load}
        onPlay={play}
        onOpenPlan={(id, title) => navigation.push("StudyPlan", { planId: id, title })}
        header={
          root.stale ? (
            <View style={styles.notice}>
              <OfflineNotice message="Нет сети — показан сохранённый план" />
            </View>
          ) : null
        }
      />
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    center: { alignItems: "center", justifyContent: "center" },
    notice: { paddingHorizontal: theme.spacing(5), paddingBottom: theme.spacing(2) },
  })
