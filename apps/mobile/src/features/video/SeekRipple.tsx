import React, { useEffect, useRef } from "react"
import { Animated, Platform, StyleSheet, Text } from "react-native"

import type { Theme } from "../../shared/theme"
import { useThemedStyles } from "../../shared/theme-context"
import type { SeekFeedback } from "./use-player-gestures"

// The «« 10 с» half-moon over the side of the picture a double tap seeked
// (usePlayerGestures), fading out.
export function SeekRipple({ feedback }: { feedback: SeekFeedback }) {
  const styles = useThemedStyles(makeStyles)
  const opacity = useRef(new Animated.Value(0)).current
  useEffect(() => {
    opacity.setValue(1)
    Animated.timing(opacity, {
      toValue: 0,
      duration: 650,
      useNativeDriver: Platform.OS !== "web",
    }).start()
  }, [feedback.key, opacity])
  const seconds = Math.abs(feedback.total)
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ripple,
        feedback.side === "left" ? styles.rippleLeft : styles.rippleRight,
        { opacity },
      ]}
    >
      <Text style={styles.rippleText}>
        {feedback.side === "left" ? `« ${seconds} с` : `${seconds} с »`}
      </Text>
    </Animated.View>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    ripple: {
      position: "absolute",
      top: 0,
      bottom: 0,
      width: "33%",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.overlaySoft,
    },
    rippleLeft: {
      left: 0,
      borderTopRightRadius: 9999,
      borderBottomRightRadius: 9999,
    },
    rippleRight: {
      right: 0,
      borderTopLeftRadius: 9999,
      borderBottomLeftRadius: 9999,
    },
    rippleText: {
      color: theme.colors.onOverlay,
      fontSize: 16,
      fontWeight: "700",
    },
  })
