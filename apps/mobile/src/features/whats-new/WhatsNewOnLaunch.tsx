import React, { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"

import { navigationRef } from "../../app/navigation"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { kvGet, kvSet } from "../../shared/kv"
import type { Theme } from "../../shared/theme"
import { useThemedStyles } from "../../shared/theme-context"
import { ReleaseBullets } from "./ReleaseBullets"
import { RELEASES, type Release } from "./releases"
import { formatReleaseDate, shouldShowWhatsNew, WHATS_NEW_SEEN_KEY } from "./whats-new"

/**
 * The newest release's bullets once, in a sheet, until this device has seen
 * it. Render inside the navigation container, for signed-in members with a
 * club (the «Все обновления» link opens a screen of that stack).
 */
export function WhatsNewOnLaunch() {
  const [release, setRelease] = useState<Release | null>(null)

  useEffect(() => {
    const newest = RELEASES[0]
    if (!newest) return
    let cancelled = false
    void kvGet(WHATS_NEW_SEEN_KEY)
      .catch(() => null)
      .then((lastSeen) => {
        if (cancelled) return
        if (shouldShowWhatsNew(lastSeen, newest.id)) setRelease(newest)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (!release) return null
  return (
    <WhatsNewSheet
      release={release}
      onClosed={() => {
        void kvSet(WHATS_NEW_SEEN_KEY, release.id).catch(() => undefined)
        setRelease(null)
      }}
    />
  )
}

function WhatsNewSheet({
  release,
  onClosed,
}: {
  release: Release
  onClosed: () => void
}) {
  const styles = useThemedStyles(makeStyles)
  const sheet = useSheetAction({ initiallyOpen: true, onClosed })

  const openAll = () =>
    sheet.run(() => {
      if (navigationRef.isReady()) navigationRef.navigate("WhatsNew")
    })

  return (
    <Sheet title="Что нового" {...sheet.sheetProps}>
      <View style={styles.body}>
        <Text style={styles.date}>{formatReleaseDate(release)}</Text>
        <ReleaseBullets release={release} />
        <Pressable
          onPress={sheet.close}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
        >
          <Text style={styles.primaryText}>Понятно</Text>
        </Pressable>
        <Pressable
          onPress={openAll}
          accessibilityRole="link"
          style={styles.link}
        >
          <Text style={styles.linkText}>Все обновления</Text>
        </Pressable>
      </View>
    </Sheet>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    body: { gap: theme.spacing(3) },
    date: { ...theme.typography.label },
    primary: {
      marginTop: theme.spacing(2),
      paddingVertical: theme.spacing(3),
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    primaryText: {
      color: theme.colors.accentText,
      fontSize: 15,
      fontWeight: "700",
    },
    pressed: { opacity: 0.85 },
    link: { alignItems: "center", paddingVertical: theme.spacing(2) },
    linkText: { color: theme.colors.accent, fontSize: 15, fontWeight: "600" },
  })
