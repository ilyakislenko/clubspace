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

// Plyr's inline web surface observes touches: 5s double-tap seek, 2x hold.
// Native uses PlayerOverlay's own controls and keeps its 10s seek.
export function PlayerTouchArea({ player, style, children }: Props) {
  const { boosted, seekFeedback, passiveProps } = usePlayerGestures({
    player,
    seekBySeconds: 5,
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
