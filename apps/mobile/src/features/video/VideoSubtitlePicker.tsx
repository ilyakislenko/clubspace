// Subtitle choice list for the native player's CC popover. The web Plyr
// settings menu reads all available tracks directly from the video element.
import React, { useMemo } from "react"
import type { StyleProp, ViewStyle } from "react-native"

import { PlayerChoicePopover } from "./PlaybackSpeedPicker"
import { subtitleMenuOptions } from "./subtitle-choice"

type SubtitleTrack = { id: string; label: string }

type Props = {
  subtitles: ReadonlyArray<SubtitleTrack>
  activeId: string | null
  onSelect: (id: string | null) => void
}

export function SubtitlePopover({
  subtitles,
  activeId,
  onSelect,
  style,
}: Props & { style?: StyleProp<ViewStyle> }) {
  const choices = useMemo(
    () =>
      subtitleMenuOptions(subtitles).map((o) => ({
        value: o.id,
        label: o.label,
        accessibilityLabel: o.id ? `Субтитры: ${o.label}` : "Субтитры выключены",
      })),
    [subtitles],
  )
  return (
    <PlayerChoicePopover
      choices={choices}
      selected={activeId}
      onSelect={onSelect}
      style={style}
    />
  )
}

