import { getHeaderTitle, Header, HeaderBackButton } from "@react-navigation/elements"
import type { NativeStackHeaderProps } from "@react-navigation/native-stack"
import React from "react"

// The root stack's header drawn by React instead of the native Android
// toolbar, for a screen that hides its header and shows it again (the
// lesson's fullscreen player). The native toolbar takes its status-bar
// padding when it is put back; leaving fullscreen the status bar is still
// hidden at that moment (and a rotation changes the bars too), so the header
// came back under the status bar with its back arrow out of reach. This one
// pads from the live safe-area insets on every render. Same look as the tab
// screens' headers, which are React-drawn too.
export function StackHeader({ back, options, route, navigation }: NativeStackHeaderProps) {
  return (
    <Header
      title={getHeaderTitle(options, route.name)}
      back={back}
      headerStyle={options.headerStyle}
      headerTintColor={options.headerTintColor}
      headerTitleStyle={options.headerTitleStyle}
      headerLeft={
        back
          ? (props) => <HeaderBackButton {...props} onPress={navigation.goBack} />
          : undefined
      }
    />
  )
}
