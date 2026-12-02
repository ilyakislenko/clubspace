import { matchOfflineResource } from "../offline/offline-media-cache"

/** A subtitle track's WebVTT text — the stored copy of a downloaded lesson (web) first. */
export const fetchSubtitleText = async (url: string): Promise<string> => {
  const res = (await matchOfflineResource(url)) ?? (await fetch(url))
  if (!res.ok) throw new Error(`subtitle fetch ${res.status}`)
  return await res.text()
}
