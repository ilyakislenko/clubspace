import React, { useEffect, useRef, useState, type ReactNode } from "react"
import { Linking, Platform, StyleSheet, Text, View } from "react-native"

import { runningRuntimeVersion } from "../../shared/app-update"
import { Pressable } from "../../shared/components/Pressable"
import { Sheet, useSheetAction } from "../../shared/components/Sheet"
import { environment } from "../../shared/env"
import { kvGet, kvSet } from "../../shared/kv"
import type { Theme } from "../../shared/theme"
import { useThemedStyles } from "../../shared/theme-context"
import {
  APP_UPDATE_SNOOZE_KEY,
  appUpdatePrompt,
  type AppUpdatePrompt,
} from "./app-update-prompt"

// Long enough for a slow mobile network; short enough that «Что нового»,
// which waits for this check, still comes up soon after launch.
const FETCH_TIMEOUT_MS = 10_000

const fetchBody = async (url: string): Promise<string> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    // The file is edited in place: bust any HTTP/CDN cache.
    const bust = `${url.includes("?") ? "&" : "?"}t=${Date.now()}`
    const res = await fetch(url + bust, { signal: controller.signal })
    if (!res.ok) throw new Error(`app-update ${res.status}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

const checkForUpdate = async (url: string): Promise<AppUpdatePrompt | null> => {
  const [body, snoozedAt] = await Promise.all([
    fetchBody(url),
    kvGet(APP_UPDATE_SNOOZE_KEY).catch(() => null),
  ])
  return appUpdatePrompt({
    body,
    platform: Platform.OS,
    runtimeVersion: runningRuntimeVersion(),
    snoozedAt,
    now: Date.now(),
  })
}

// Once per app start: a remount (sign out and back in) reuses the answer, and
// a prompt already closed this launch is not shown again.
let launchCheck: Promise<AppUpdatePrompt | null> | null = null
let closedThisLaunch: "updating" | "dismissed" | null = null

const updateUrl = Platform.OS === "android" ? environment.appUpdateUrl : undefined

type Phase =
  | { kind: "checking" }
  | { kind: "prompt"; prompt: AppUpdatePrompt }
  // «Обновить» tapped: the member is off installing the new APK, so this
  // launch shows no other sheet.
  | { kind: "updating" }
  | { kind: "done" }

const initialPhase = (): Phase => {
  if (closedThisLaunch === "updating") return { kind: "updating" }
  if (!updateUrl || closedThisLaunch === "dismissed") return { kind: "done" }
  return { kind: "checking" }
}

/**
 * «Доступна новая версия» once per launch, when this APK's native runtime is
 * listed as outdated in the public app-update JSON (`EXPO_PUBLIC_APP_UPDATE_URL`;
 * Android only). `children` — the next launch sheet («Что нового») — renders
 * once this check is settled and its sheet dismissed, so two sheets never
 * stack; after «Обновить» it doesn't render this launch. Any close other than
 * «Обновить» (Позже, back, tap outside) hides the prompt for 24 h.
 * Render where «Что нового» renders: signed in, past consent and lock screens.
 */
export function AppUpdateOnLaunch({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(initialPhase)

  useEffect(() => {
    if (phase.kind !== "checking" || !updateUrl) return
    let cancelled = false
    launchCheck ??= checkForUpdate(updateUrl).catch(() => null)
    void launchCheck.then((prompt) => {
      if (cancelled) return
      setPhase(prompt ? { kind: "prompt", prompt } : { kind: "done" })
    })
    return () => {
      cancelled = true
    }
  }, [phase.kind])

  if (phase.kind === "checking" || phase.kind === "updating") return null
  if (phase.kind === "prompt") {
    return (
      <AppUpdateSheet
        prompt={phase.prompt}
        onClosed={(updating) => {
          if (updating) {
            closedThisLaunch = "updating"
            setPhase({ kind: "updating" })
            return
          }
          closedThisLaunch = "dismissed"
          void kvSet(APP_UPDATE_SNOOZE_KEY, String(Date.now())).catch(
            () => undefined,
          )
          setPhase({ kind: "done" })
        }}
      />
    )
  }
  return <>{children}</>
}

function AppUpdateSheet({
  prompt,
  onClosed,
}: {
  prompt: AppUpdatePrompt
  /** `updating`: closed by «Обновить», not by «Позже» / back / tap outside. */
  onClosed: (updating: boolean) => void
}) {
  const styles = useThemedStyles(makeStyles)
  const updating = useRef(false)
  const sheet = useSheetAction({
    initiallyOpen: true,
    onClosed: () => onClosed(updating.current),
  })

  // Opens the download at once, then closes (Android drops the modal
  // immediately); ignored while the sheet is already closing.
  const update = () =>
    sheet.apply(() => {
      updating.current = true
      void Linking.openURL(prompt.url).catch(() => undefined)
    })

  return (
    <Sheet title={prompt.title} {...sheet.sheetProps}>
      <View style={styles.body}>
        {prompt.notes.length > 0 && (
          <View style={styles.list}>
            {prompt.notes.map((note, index) => (
              <View key={index} style={styles.row}>
                <Text style={styles.bullet}>•</Text>
                <Text style={styles.text}>{note}</Text>
              </View>
            ))}
          </View>
        )}
        <Pressable
          onPress={update}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
        >
          <Text style={styles.primaryText}>Обновить</Text>
        </Pressable>
        <Text style={styles.hint}>
          Скачается файл — откройте его и нажмите «Установить». Данные сохранятся.
        </Text>
        <Pressable onPress={sheet.close} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>Позже</Text>
        </Pressable>
      </View>
    </Sheet>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    body: { gap: theme.spacing(3) },
    list: { gap: theme.spacing(2) },
    row: { flexDirection: "row", gap: theme.spacing(2) },
    bullet: { fontSize: 15, lineHeight: 21, color: theme.colors.muted },
    text: { flex: 1, fontSize: 15, lineHeight: 21, color: theme.colors.text },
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
    hint: {
      fontSize: 13,
      lineHeight: 18,
      color: theme.colors.muted,
      textAlign: "center",
    },
    link: { alignItems: "center", paddingVertical: theme.spacing(2) },
    linkText: { color: theme.colors.accent, fontSize: 15, fontWeight: "600" },
  })
