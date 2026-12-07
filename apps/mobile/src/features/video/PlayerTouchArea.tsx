import React, { type ReactNode } from "react"
import { View, type StyleProp, type ViewStyle } from "react-native"

import { BoostBadge } from "./BoostBadge"
import { clampSeek } from "./player-math"
import type { PlayerHandle } from "./player-types"
import { SeekRipple } from "./SeekRipple"
import { usePlayerGestures } from "./use-player-gestures"

type Props = {
  player: PlayerHandle
  style: StyleProp<ViewStyle>
  children: ReactNode
}

// The player container for a surface with built-in controls (Plyr on web):
// it only *observes* touches — hold → 2x, double tap left or right of the
// centre → ∓10 s — and leaves every tap to Plyr (which shows its controls).
// Native draws its own controls instead (PlayerOverlay).
export function PlayerTouchArea({ player, style, children }: Props) {
  const { boosted, seekFeedback, passiveProps } = usePlayerGestures({
    player,
    onSeekBy: (seconds) => {
      player.currentTime = clampSeek(player.currentTime + seconds, player.duration)
    },
  })
  return (
    <View style={style} {...passiveProps}>
      {children}
      {seekFeedback && <SeekRipple feedback={seekFeedback} />}
      {boosted && <BoostBadge />}
    </View>
  )
}
