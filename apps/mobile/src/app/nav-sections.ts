import { cap, type ClubVocabulary } from "@clubspace/ui-kit/brand"
import type { ComponentProps } from "react"

import type { Icon } from "../shared/components/Icon"
import type { AppFeatureKey } from "../shared/feature-flags"
import type { RootStackParamList } from "./navigation"

/**
 * The member-facing sections that sit behind the tabs, in three disjoint lists
 * (what the desktop sidebar renders, plus the rows of the Progress and Profile
 * tabs). The tabs themselves are in `tab-routes.ts`. Keeping one definition
 * means adding a section — or gating one behind a workspace feature flag —
 * happens once instead of drifting between the renderers.
 */

// Only screens whose params are optional can be a nav destination: both
// renderers navigate by name alone.
type ParamlessRoute = {
  [K in keyof RootStackParamList]: undefined extends RootStackParamList[K]
    ? K
    : never
}[Exclude<keyof RootStackParamList, "Main">]

/**
 * A section's route in the form `navigate()` accepts. Past 25 paramless routes
 * TypeScript can't relate a union of route names to navigate's per-route
 * signatures (its union-relation limit), so the name is passed as one
 * representative. Sound: no ParamlessRoute requires params.
 */
export const sectionRoute = (route: ParamlessRoute) => route as "Settings"

export type NavGroup = "training" | "club" | "progress" | "account"

/** An Ionicons glyph name. Type-only import: nothing native loads in tests. */
export type NavIcon = ComponentProps<typeof Icon>["name"]

/** A label, fixed or in the club's words («Дневник тренировок» / «Дневник занятий»). */
export type NavText = string | ((vocabulary: ClubVocabulary) => string)

export type NavSection = {
  route: ParamlessRoute
  /** Row label on the Profile screen. */
  label: NavText
  /** Sidebar label — the column is narrow, so long labels get a short form. */
  shortLabel?: NavText
  icon?: NavIcon
  /** Hidden when the workspace has this app section switched off. */
  feature?: AppFeatureKey
  /** A second flag that must also be on (both are required). */
  alsoRequires?: AppFeatureKey
  /**
   * Hidden where offline downloads aren't offered (a browser that can't store
   * or play them, a child's profile — see useOfflineDownloadsAllowed): the
   * "offline library" there would be a permanently empty screen.
   */
  needsOfflineDownloads?: boolean
  /** Shown only to staff who may hand out the club's code (see invite-access). */
  clubInviteOnly?: boolean
  /** Shown only to staff whose club shows them their payouts (`canSeeOwnPay`). */
  ownPayOnly?: boolean
  /** A purchase/booking/check-in destination: hidden for platform testers. */
  notForTesters?: boolean
  group: NavGroup
}

/** A section ready to render: its labels spelled out in the club's words. */
export type ShownNavSection = Omit<NavSection, "label" | "shortLabel"> & {
  label: string
  shortLabel?: string
}

const navText = (text: NavText, vocabulary: ClubVocabulary): string =>
  typeof text === "string" ? text : text(vocabulary)

/** The sections to render for this platform + workspace. */
export const visibleSections = (
  sections: readonly NavSection[],
  vocabulary: ClubVocabulary,
  isFeatureOn: (key: AppFeatureKey) => boolean,
  offlineDownloadsAllowed: boolean,
  canSeeInvite = false,
  canSeeOwnPay = false,
  isTester = false,
): ShownNavSection[] =>
  sections
    .filter(
      (section) =>
        (!section.feature || isFeatureOn(section.feature)) &&
        (!section.alsoRequires || isFeatureOn(section.alsoRequires)) &&
        (!section.needsOfflineDownloads || offlineDownloadsAllowed) &&
        (!section.clubInviteOnly || canSeeInvite) &&
        (!section.ownPayOnly || canSeeOwnPay) &&
        (!section.notForTesters || !isTester),
    )
    .map(({ label, shortLabel, ...rest }) => ({
      ...rest,
      label: navText(label, vocabulary),
      ...(shortLabel === undefined ? {} : { shortLabel: navText(shortLabel, vocabulary) }),
    }))

export const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  training: "Обучение",
  club: "Клуб",
  progress: "Прогресс",
  account: "Аккаунт",
}

// Daily gym life. On a phone these live on the Home tab (the check-in button,
// the latest announcement, the bell, the continue-watching row), so only the
// sidebar renders this list.
export const HOME_SECTIONS: readonly NavSection[] = [
  {
    route: "CheckIn",
    icon: "checkmark-circle-outline",
    notForTesters: true,
    label: (v) => `Отметиться на ${v.session.prep}`,
    shortLabel: "Отметиться",
    feature: "attendance",
    group: "club",
  },
  {
    route: "Announcements",
    icon: "megaphone-outline",
    label: "Объявления",
    feature: "announcements",
    group: "club",
  },
  {
    route: "Notifications",
    icon: "notifications-outline",
    label: "Уведомления",
    group: "account",
  },
  {
    route: "ContinueWatching",
    icon: "play-circle-outline",
    label: "Продолжить просмотр",
    shortLabel: "Продолжить",
    feature: "videos",
    group: "training",
  },
]

// The rows under the Progress tab's summary cards. (The rank card there opens
// "Мой ранг", so it has no row of its own.)
export const PROGRESS_SECTIONS: readonly NavSection[] = [
  {
    route: "MyAttendance",
    icon: "stats-chart-outline",
    label: "Моя посещаемость",
    shortLabel: "Посещаемость",
    feature: "attendance",
    group: "progress",
  },
  {
    route: "Leaderboard",
    icon: "trophy-outline",
    label: "Рейтинг",
    feature: "leaderboard",
    group: "progress",
  },
  {
    route: "Achievements",
    icon: "ribbon-outline",
    label: "Достижения",
    feature: "achievements",
    alsoRequires: "attendance",
    group: "progress",
  },
  {
    route: "Journal",
    icon: "book-outline",
    label: (v) => `Дневник ${v.session.genPl}`,
    shortLabel: "Дневник",
    feature: "journal",
    group: "progress",
  },
]

// The Profile tab's rows, in order.
export const PROFILE_SECTIONS: readonly NavSection[] = [
  {
    route: "MySubscription",
    icon: "card-outline",
    label: "Мой абонемент",
    shortLabel: "Абонемент",
    feature: "subscription",
    group: "account",
  },
  {
    route: "MyPay",
    icon: "wallet-outline",
    label: "Мои выплаты",
    shortLabel: "Выплаты",
    ownPayOnly: true,
    group: "account",
  },
  // With the schedule off, the Schedule tab IS «Мои группы» — a row here would
  // open the same screen a second time.
  {
    route: "MyGroups",
    icon: "people-outline",
    label: "Мои группы",
    feature: "groups",
    alsoRequires: "schedule",
    group: "club",
  },
  {
    route: "Gyms",
    icon: "location-outline",
    label: "Залы клуба",
    shortLabel: "Залы",
    feature: "groups",
    group: "club",
  },
  {
    route: "Events",
    icon: "flag-outline",
    label: "События",
    feature: "events",
    group: "club",
  },
  // Not behind a flag: a message reaches the member even with every app
  // section off, and stays here when its push was switched off.
  {
    route: "ClubMessages",
    icon: "mail-outline",
    label: "Сообщения клуба",
    shortLabel: "Сообщения",
    group: "club",
  },
  {
    route: "ClubAbout",
    icon: "information-circle-outline",
    label: "О клубе",
    group: "club",
  },
  {
    route: "PersonalTrainings",
    icon: "person-outline",
    label: (v) => cap(v.personalSession.nomPl),
    // «Персональные» / «Индивидуальные»: the adjective alone fits the sidebar.
    shortLabel: (v) => cap(v.personalSession.nomPl.split(" ")[0]),
    group: "club",
  },
  {
    route: "ClubInvite",
    icon: "qr-code-outline",
    label: "Пригласить в клуб",
    shortLabel: "Пригласить",
    clubInviteOnly: true,
    group: "club",
  },
  {
    route: "Favorites",
    icon: "heart-outline",
    label: "Избранное",
    feature: "videos",
    group: "training",
  },
  {
    route: "MyVideoNotes",
    icon: "bookmark-outline",
    label: "Мои заметки",
    feature: "videos",
    group: "training",
  },
  {
    route: "StudyPlans",
    icon: "list-outline",
    label: "Мои планы",
    feature: "videos",
    group: "training",
  },
  {
    route: "MyVideoReviews",
    icon: "videocam-outline",
    label: "Мои разборы",
    feature: "videos",
    group: "training",
  },
  {
    route: "OfflineLibrary",
    icon: "download-outline",
    label: "Загруженные",
    feature: "videos",
    needsOfflineDownloads: true,
    group: "training",
  },
  {
    route: "Settings",
    icon: "settings-outline",
    label: "Настройки",
    group: "account",
  },
]

/** Every section behind the tabs; the sidebar lists the tabs separately. */
export const SIDEBAR_SECTIONS: readonly NavSection[] = [
  ...HOME_SECTIONS,
  ...PROGRESS_SECTIONS,
  ...PROFILE_SECTIONS,
]

export const sectionLabel = (section: ShownNavSection): string =>
  section.shortLabel ?? section.label
