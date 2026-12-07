import * as Updates from "expo-updates"
import { shortUpdateId } from "./update-id"

/**
 * The running OTA update's short id, or null (see `shortUpdateId`). A
 * downloaded OTA update is applied by expo-updates itself on the next cold
 * start, so OTAs need no prompt; a new native build does
 * (features/app-update). `app-update.web.ts` is the PWA's counterpart:
 * expo-updates is native-only.
 */
export const runningUpdateId = (): string | null => shortUpdateId(Updates)

/** The native runtime (fingerprint) of the installed binary, or null. */
export const runningRuntimeVersion = (): string | null => Updates.runtimeVersion
