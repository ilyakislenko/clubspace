import React from "react"
import { StyleSheet, Text, View } from "react-native"

import type { Theme } from "../../shared/theme"
import { useThemedStyles } from "../../shared/theme-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import type { Release } from "./releases"
import { releaseItemText } from "./whats-new"

/** One release's bullets, in the current club's words. */
export function ReleaseBullets({ release }: { release: Release }) {
  const styles = useThemedStyles(makeStyles)
  const words = useVocabulary()
  return (
    <View style={styles.list}>
      {release.items.map((item, index) => (
        <View key={index} style={styles.row}>
          <Text style={styles.bullet}>•</Text>
          <Text style={styles.text}>{releaseItemText(item, words)}</Text>
        </View>
      ))}
    </View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    list: { gap: theme.spacing(2) },
    row: { flexDirection: "row", gap: theme.spacing(2) },
    bullet: { fontSize: 15, lineHeight: 21, color: theme.colors.muted },
    text: { flex: 1, fontSize: 15, lineHeight: 21, color: theme.colors.text },
  })
