import React, { type ReactNode, useEffect, useRef, useState } from "react"
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native"

import { Icon } from "../../shared/components/Icon"
import { Pressable } from "../../shared/components/Pressable"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"

export const MIN_TAP = 44
// Smallest keeps 13pt text (× zoom) at about 10pt.
const ZOOMS = [0.8, 0.9, 1, 1.25, 1.6]
const START_ZOOM = ZOOMS.indexOf(1)

type Point = { x: number; y: number }

/**
 * A drawing of `width` × `height` (at zoom 1) that scrolls both ways, with
 * «+»/«−» zoom buttons keeping the middle of the view in place («Карта
 * планов», «Дерево плана»; no pinch — the app has no gesture library).
 * `children(zoom)` draws it, absolutely positioned in scaled coordinates.
 * `footer` scrolls under it, unscaled.
 */
export function ZoomCanvas({
  width,
  height,
  onBackgroundPress,
  footer,
  children,
}: {
  width: number
  height: number
  // A tap on empty canvas.
  onBackgroundPress?: () => void
  footer?: ReactNode
  children: (zoom: number) => ReactNode
}) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const [zoomIndex, setZoomIndex] = useState(START_ZOOM)
  const zoom = ZOOMS[zoomIndex]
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

  const size = { width: width * zoom, height: height * zoom }
  const zoomButton = (next: number, icon: "add" | "remove", label: string) => {
    const off = next < 0 || next >= ZOOMS.length
    return (
      <Pressable
        onPress={() => zoomTo(next)}
        disabled={off}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.zoomButton,
          off && styles.zoomDisabled,
          pressed && styles.pressed,
        ]}
      >
        <Icon name={icon} size={22} color={theme.colors.text} />
      </Pressable>
    )
  }

  return (
    <View style={styles.root}>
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
          {onBackgroundPress ? (
            <Pressable
              onPress={onBackgroundPress}
              // Structural: catches taps on empty canvas; never a button
              // wrapping the node buttons, and no dim on press or hover.
              accessibilityRole="none"
              style={size}
            >
              {children(zoom)}
            </Pressable>
          ) : (
            <View style={size}>{children(zoom)}</View>
          )}
        </ScrollView>
        {footer}
      </ScrollView>

      <View style={styles.zoom}>
        {zoomButton(zoomIndex + 1, "add", "Крупнее")}
        {zoomButton(zoomIndex - 1, "remove", "Мельче")}
      </View>
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1 },
    scrollContent: { paddingBottom: theme.spacing(24) },
    pressed: { opacity: 0.85 },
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
  })
