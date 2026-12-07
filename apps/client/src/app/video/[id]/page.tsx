import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

import {
  androidInstall,
  appVideoUrl,
  parseSharedVideo,
  pwaVideoUrl,
  readStoreLinks,
  type StoreButton,
} from "../../../shared/lib/app-links"

// The web-app and APK links come from the container's environment at request
// time, and the first button depends on the visitor's phone.
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Видео в ClubSpace",
  // A lesson is the club's: nothing about it is public, and nothing to index.
  robots: { index: false, follow: false },
}

const primary =
  "flex h-12 w-full items-center justify-center rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground transition-opacity hover:opacity-90"
const secondary =
  "flex h-11 items-center justify-center rounded-full border border-border bg-card px-5 text-sm font-medium transition-colors hover:bg-muted"

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// A lesson link shared from the app. The lesson itself needs sign-in, so this
// page only hands the link on: to the installed app, or to the web app. The
// app comes first where there is one to open — Android, or an iPhone when the
// app is in the App Store; elsewhere (an iPhone without it, iPad, a computer)
// the web app does.
export default async function SharedVideoPage({ params, searchParams }: Props) {
  const video = parseSharedVideo((await params).id, await searchParams)
  if (!video) notFound()
  const links = readStoreLinks()
  const web = pwaVideoUrl(links, video)
  const ua = (await headers()).get("user-agent") ?? ""
  const isAndroid = /Android/i.test(ua)
  const isIphone = /iPhone|iPod/i.test(ua)
  const android = androidInstall(links)
  const installs: StoreButton[] = isAndroid
    ? android?.kind === "stores"
      ? android.stores
      : android?.kind === "apk"
        ? [{ href: android.href, label: "Скачать для Android" }]
        : []
    : isIphone && links.appStore
      ? [{ href: links.appStore, label: "App Store" }]
      : []
  const appFirst = isAndroid || (isIphone && !!links.appStore) || !web

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-6 px-6 py-10 text-center">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Видео из клуба</h1>
        <p className="text-sm leading-6 text-muted-foreground">
          Откроется после входа в ClubSpace — для участников клуба.
        </p>
      </div>

      {appFirst ? (
        <div className="space-y-3">
          <a href={appVideoUrl(video)} className={primary}>
            Открыть в приложении
          </a>
          <div className="flex flex-wrap justify-center gap-2">
            {web && (
              <a href={web} className={secondary}>
                Открыть в браузере
              </a>
            )}
            {installs.map((s) => (
              <a key={s.href} href={s.href} className={secondary}>
                {s.label}
              </a>
            ))}
          </div>
        </div>
      ) : (
        <a href={web ?? undefined} className={primary}>
          Открыть видео
        </a>
      )}
    </main>
  )
}
