import type { NativeStackScreenProps } from "@react-navigation/native-stack"
import React from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { RootStackParamList } from "../../app/navigation"
import {
  CenteredColumn,
  READABLE_WIDTH,
} from "../../shared/components/CenteredColumn"
import type { Theme } from "../../shared/theme"
import { useThemedStyles } from "../../shared/theme-context"
import { ReleaseBullets } from "./ReleaseBullets"
import { RELEASES } from "./releases"
import { formatReleaseDate } from "./whats-new"

type Props = NativeStackScreenProps<RootStackParamList, "WhatsNew">

/** Every release, newest first: the date, then what it brought. */
export function WhatsNewScreen(_props: Props) {
  const styles = useThemedStyles(makeStyles)
  return (
    <SafeAreaView style={styles.root} edges={["bottom"]}>
      <CenteredColumn maxWidth={READABLE_WIDTH}>
        <ScrollView contentContainerStyle={styles.body}>
          {RELEASES.map((release) => (
            <View key={release.id} style={styles.release}>
              <Text style={styles.date} accessibilityRole="header">
                {formatReleaseDate(release)}
              </Text>
              <ReleaseBullets release={release} />
            </View>
          ))}
        </ScrollView>
      </CenteredColumn>
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    body: { padding: theme.spacing(5), gap: theme.spacing(6) },
    release: { gap: theme.spacing(2) },
    date: { ...theme.typography.label },
  })
