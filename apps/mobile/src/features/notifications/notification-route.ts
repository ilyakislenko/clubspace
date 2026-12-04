import { SIDEBAR_SECTIONS } from "../../app/nav-sections"
import type { RootStackParamList } from "../../app/navigation"
import type { WorkspaceSummary } from "../../shared/api/workspaces"
import { isFeatureEnabled, type AppFeatureKey } from "../../shared/feature-flags"

export type NotificationRoute = {
  name: keyof RootStackParamList
  params?: object
}

// The untyped shape of `navigate` that route names from push data / inbox
// metadata are passed to.
export type RouteNavigator = {
  navigate: (name: string, params?: object, options?: { pop?: boolean }) => void
}

// The Schedule tab: the club's weekly schedule, or the member's groups when the
// club has the schedule switched off (see scheduleTabContent).
const SCHEDULE_TAB: NotificationRoute = {
  name: "Main",
  params: { screen: "Schedule" },
}

const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null

// A section's feature flag lives in SIDEBAR_SECTIONS (the lists the Home,
// Progress and Profile tabs and the sidebar hide sections by). MyRanks is
// reached from the Progress rank card and MyClassBookings from the schedule
// rather than a list, so their flags are named here; a route in neither place
// is ungated.
const UNLISTED_FEATURES: Partial<
  Record<keyof RootStackParamList, AppFeatureKey>
> = { MyRanks: "ranks", MyClassBookings: "schedule" }

const featureOf = (name: keyof RootStackParamList): AppFeatureKey | undefined =>
  SIDEBAR_SECTIONS.find((s) => s.route === name)?.feature ??
  UNLISTED_FEATURES[name]

/**
 * Where a notification should take the member, from its saved metadata (the
 * server stamps `kind` plus ids on every row, and push `data` carries the same
 * object). Returns null when there is nothing to open — an unknown kind, a
 * missing id, or a target whose app section the club has switched off — and the
 * caller decides the fallback (push opens the inbox; the inbox does nothing).
 */
export const routeForNotification = (
  metadata: unknown,
  isFeatureOn: (key: AppFeatureKey) => boolean,
): NotificationRoute | null => {
  const m = (metadata ?? {}) as Record<string, unknown>
  const kind = str(m.kind)
  const videoId = str(m.videoId)
  const courseId = str(m.courseId)
  const requestId = str(m.requestId)

  const gated = (name: keyof RootStackParamList): NotificationRoute | null => {
    const feature = featureOf(name)
    return feature && !isFeatureOn(feature) ? null : { name }
  }
  // The tab is there while either the schedule or the groups are on.
  const schedule = (): NotificationRoute | null =>
    isFeatureOn("schedule") || isFeatureOn("groups") ? SCHEDULE_TAB : null

  switch (kind) {
    case "video.published":
    case "video.ready":
      return videoId && isFeatureOn("videos")
        ? { name: "Video", params: { videoId } }
        : null
    case "course.published":
      return courseId && isFeatureOn("videos")
        ? {
            name: "CourseDetail",
            params: { courseId, title: str(m.title) ?? undefined },
          }
        : null
    case "rank.promoted":
    case "grading.candidate":
    case "grading.moved":
    case "grading.cancelled":
      return gated("MyRanks")
    case "achievement.unlocked":
      return gated("Achievements")
    case "announcement.published":
      return gated("Announcements")
    case "member.inactive":
      return gated("MyAttendance")
    // Autopay (subscription.autopay_*): the reminder, a decline, a price
    // change to confirm, the cancellation — the agreement's card is on
    // «Мой абонемент».
    case "classes.low":
    case "classes.exhausted":
    case "access.expiring":
    case "subscription.first_visit_pending":
    case "subscription.payment_due":
    case "freeze.approved":
    case "freeze.declined":
    case "purchase.approved":
    case "purchase.declined":
    case "subscription.autopay_reminder":
    case "subscription.autopay_failed":
    case "subscription.autopay_terms_changed":
    case "subscription.autopay_cancelled":
      return gated("MySubscription")
    // Staff: a failed or stopped autopay. Handled in the admin panel; the
    // inbox row is the notice.
    case "subscription.autopay_staff_alert":
      return null
    case "session.reminder":
    case "exception.notify":
    // A class moved / the weekly time changed (admin calendar drag).
    case "schedule.moved":
    // A guest booked / cancelled. Deliberately the Schedule tab, not the
    // roster: opening the roster would create a far-future session.
    case "dropin.booked":
    case "dropin.cancelled":
    // Замены: the class (and its approve / decline) lives in the schedule.
    case "substitution.approved":
    case "substitution.requested":
    case "substitution.declined":
    case "substitution.cancelled":
    case "substitution.members":
      return schedule()
    // A waitlist promotion, a place booked by staff, a class cancelled by the
    // club, a no-show: the member's «Мои записи».
    case "classbooking.promoted":
    case "classbooking.added":
    case "classbooking.club_cancelled":
    case "classbooking.noshow":
      return gated("MyClassBookings")
    case "personal.requested":
    case "personal.proposed":
    case "personal.confirmed":
    case "personal.declined":
    case "personal.cancelled":
      return requestId
        ? { name: "PersonalTraining", params: { requestId } }
        : { name: "PersonalTrainings" }
    // Staff: a member asked to freeze their abonement; the decision lives on
    // that member's abonement screen. (`freezeRequestId`, not `requestId`: the
    // latter is already read for personal.*.)
    // Same for a cash purchase request (the approve / decline is there too).
    case "freeze.requested":
    case "purchase.requested":
      return str(m.memberUserId)
        ? { name: "MemberSubscription", params: { userId: str(m.memberUserId) } }
        : null
    case "event.reminder":
    // A master class waitlist promotion: the events list shows the place.
    case "eventregistration.promoted":
      return gated("Events")
    // An online payment settled: a ticket's opens the events (the place shows
    // «оплачено»); an abonement's inbox row is the notice itself.
    case "payment.succeeded":
      return str(m.eventRegistrationId) ? gated("Events") : null
    // The club returned money: a ticket's opens the events (a fully refunded
    // upcoming place shows as cancelled), an abonement's «Мой абонемент»
    // («возвращено N ₽»). A refund of a payment that never became a sale has
    // neither id — the inbox row is the notice.
    case "payment.refunded":
      if (str(m.eventRegistrationId)) return gated("Events")
      return str(m.subscriptionId) ? gated("MySubscription") : null
    // Staff: the club closed a month's payouts. «Мои выплаты» with that month
    // open; the screen shows the club's answer if it stopped showing them.
    case "payroll.closed": {
      const month = str(m.month)
      return month ? { name: "MyPay", params: { month } } : { name: "MyPay" }
    }
    // Staff only; the screen checks the role itself, so the route is ungated.
    case "retention.digest":
      return { name: "AtRiskMembers" }
    // Applicant: the club accepted the request and is now in the app.
    case "member.approved":
      return { name: "Main", params: { screen: "Home" } }
    // Staff: a new join request opens the invite screen, where it is listed.
    // An auto-approved join (member.joined) has nothing to decide, so the inbox
    // row itself is the notice.
    case "member.join_requested":
      return str(m.workspaceId)
        ? { name: "ClubInvite", params: { workspaceId: str(m.workspaceId) } }
        : { name: "ClubInvite" }
    case "member.joined":
      return null
    // «Пробные» (a new trial request, requests waiting for a call, a trial
    // booked into the coach's group): staff work leads in the admin, the app
    // has no lead screen, so the inbox row is the notice (leads design §6).
    case "lead.created":
    case "lead.stale":
    case "lead.trialBooked":
      return null
    // Applicant: the club declined the request. The inbox row (with the
    // club's comment) is the notice; the no-club screen already reads
    // «отклонена».
    case "member.join_declined":
      return null
    // An offer from a club the member is not in yet: answered on the
    // Invitations screen.
    case "member.invitation":
      return { name: "Invitations" }
    // A club added a child and named this guardian: confirm it on «Дети».
    // Always opened as the guardian (see profileForNotification).
    case "guardian.invite":
      return { name: "Children" }
    // «Разбор видео»: a member sent a clip (staff), a coach answered (the
    // member). The screen itself checks who may see the request.
    case "videoReview.requested":
    case "videoReview.answered":
      return requestId
        ? { name: "VideoReview", params: { requestId } }
        : gated("MyVideoReviews")
    // «Пора повторить»: due bookmark cards, opens «Повторение».
    case "review.due":
      return isFeatureOn("videos") ? { name: "Reviews" } : null
    // A coach handed out a club plan: the member's copy in «Мои планы».
    case "studyPlan.assigned": {
      const planId = str(m.planId)
      return planId && isFeatureOn("videos")
        ? { name: "StudyPlan", params: { planId } }
        : gated("StudyPlans")
    }
    // «Сообщения клуба»: opening the message itself stamps it read (the
    // inbox's `seen` is not «открыли»). A child's message carries the child's
    // `dependentId`, so it opens in the child's profile, on the child's row.
    case "message.broadcast":
    case "message.service":
    case "message.direct":
      return str(m.messageId)
        ? { name: "ClubMessage", params: { messageId: str(m.messageId) } }
        : { name: "ClubMessages" }
    // Federation hub: an invitation to the club owner is decided in the admin
    // («Настройки → Федерация»), the inbox row is the notice; a federation
    // announcement to the club's staff opens the feed; a coach booked the
    // member (a child: the guardian) on a federation event, or it is the day
    // before a booked one.
    case "org.club_invited":
      return null
    case "org.announcement":
      return gated("Announcements")
    case "org_event.registered_by_club":
    case "org_event.reminder":
      return gated("Events")
    // Federation tournaments: brackets drawn, the entrant's match is near,
    // results published — the tournament screen of that event (gated like
    // «События», where it lives).
    case "tournament.bracket_ready":
    case "tournament.match_soon":
    case "tournament.results_published": {
      const workspaceId = str(m.workspaceId)
      const eventId = str(m.eventId)
      if (!gated("Events")) return null
      return workspaceId && eventId
        ? { name: "OrgTournament", params: { workspaceId, eventId } }
        : gated("Events")
    }
  }

  // Older rows and unknown kinds: a video id alone is still enough to open it.
  return videoId && isFeatureOn("videos")
    ? { name: "Video", params: { videoId } }
    : null
}

/**
 * Opens a route from `routeForNotification`. A tab is reached through `Main`,
 * and `pop` returns to the tab bar already on the stack instead of pushing a
 * second one.
 */
export const openNotificationRoute = (
  nav: RouteNavigator,
  route: NotificationRoute,
) => {
  nav.navigate(
    route.name,
    route.params,
    route.name === "Main" ? { pop: true } : undefined,
  )
}

/**
 * The club a notification belongs to when it is not the active one: its
 * `metadata.workspaceId` names a club in the member's list that differs from
 * the active club. Null when there is nothing to switch (no id, same club, or
 * a club the member can't be switched into — see `isUnreachableClub`).
 * A club whose access has lapsed is never switched to: it would be saved as the
 * active one and lock the member out on this and the next launch.
 */
export const clubToSwitchTo = (
  metadata: unknown,
  active: WorkspaceSummary | null,
  workspaces: WorkspaceSummary[],
): WorkspaceSummary | null => {
  const id = str((metadata as Record<string, unknown> | null)?.workspaceId)
  if (!id || id === active?.workspaceId) return null
  const club = workspaces.find((w) => w.workspaceId === id)
  return club && !club.accessExpired ? club : null
}

// The notification names another club the member can't be taken to (not in
// their list, or its access has lapsed): there is no route, the inbox row is
// the notice.
const isUnreachableClub = (
  metadata: unknown,
  active: WorkspaceSummary | null,
  workspaces: WorkspaceSummary[],
): boolean => {
  const id = str((metadata as Record<string, unknown> | null)?.workspaceId)
  return (
    !!id &&
    id !== active?.workspaceId &&
    clubToSwitchTo(metadata, active, workspaces) === null
  )
}

/**
 * Which profile a notification has to be opened as. A child's notifications
 * reach the guardian's inbox with `metadata.dependentId`; everything else —
 * and a club's invitation to confirm a child, which names a child that is not
 * confirmed yet — belongs to the guardian. `unavailable`: the child is not one
 * the guardian may act for (not confirmed, or no longer theirs).
 */
export type ProfileTarget =
  | { kind: "stay" }
  | { kind: "switch"; dependentId: string | null }
  | { kind: "unavailable" }

export type ProfileContext = {
  /** The child acted for now; null = the guardian. */
  actingAsId: string | null
  /** Confirmed children the guardian may switch to. */
  switchableIds: readonly string[]
}

export const profileForNotification = (
  metadata: unknown,
  ctx: ProfileContext,
): ProfileTarget => {
  const m = (metadata ?? {}) as Record<string, unknown>
  const owner = str(m.kind) === "guardian.invite" ? null : str(m.dependentId)
  if (owner === ctx.actingAsId) return { kind: "stay" }
  if (owner === null || ctx.switchableIds.includes(owner)) {
    return { kind: "switch", dependentId: owner }
  }
  return { kind: "unavailable" }
}

export type NotificationContext = ProfileContext & {
  workspace: WorkspaceSummary | null
  workspaces: WorkspaceSummary[]
  switchWorkspace: (workspaceId: string) => void
  /**
   * Switches to the notification's profile, then opens it again from that
   * profile's clubs (asynchronous: the profile's clubs load first).
   */
  switchProfileThenOpen: (dependentId: string | null, metadata: unknown) => void
}

export type ResolvedNotification =
  | { kind: "open"; route: NotificationRoute; target: WorkspaceSummary | null }
  | { kind: "switch-profile"; dependentId: string | null }

/**
 * A club invitation: its `workspaceId` names a club the member has NOT joined,
 * so it must neither switch clubs nor be dropped as unreachable — and it opens
 * even with no club at all (the Invitations screen is on the onboarding stack).
 */
export const isInvitationNotification = (metadata: unknown): boolean =>
  str((metadata as Record<string, unknown> | null)?.kind) === "member.invitation"

/**
 * Where a notification leads from the member's current state: another profile
 * to switch to first (its route is resolved once that profile's clubs are
 * loaded), or its route plus the club to switch to first (feature flags are
 * judged against that club). Null when there is nothing to open.
 */
export const resolveNotification = (
  metadata: unknown,
  ctx: Pick<
    NotificationContext,
    "workspace" | "workspaces" | "actingAsId" | "switchableIds"
  >,
): ResolvedNotification | null => {
  const profile = profileForNotification(metadata, ctx)
  if (profile.kind === "unavailable") return null
  if (profile.kind === "switch") {
    // Nothing to open in any club: no reason to leave the current profile.
    return routeForNotification(metadata, () => true)
      ? { kind: "switch-profile", dependentId: profile.dependentId }
      : null
  }
  if (isInvitationNotification(metadata)) {
    return { kind: "open", route: { name: "Invitations" }, target: null }
  }
  if (isUnreachableClub(metadata, ctx.workspace, ctx.workspaces)) return null
  const target = clubToSwitchTo(metadata, ctx.workspace, ctx.workspaces)
  const route = routeForNotification(metadata, (key) =>
    isFeatureEnabled(target ?? ctx.workspace, key),
  )
  return route ? { kind: "open", route, target } : null
}

/**
 * Opens a notification from a push tap or an inbox row: switches to the
 * profile and the club it belongs to first, then navigates. Returns false when
 * there is no route to open.
 */
export const openNotification = (
  nav: RouteNavigator,
  metadata: unknown,
  ctx: NotificationContext,
): boolean => {
  const resolved = resolveNotification(metadata, ctx)
  if (!resolved) return false
  if (resolved.kind === "switch-profile") {
    ctx.switchProfileThenOpen(resolved.dependentId, metadata)
    return true
  }
  if (resolved.target) ctx.switchWorkspace(resolved.target.workspaceId)
  openNotificationRoute(nav, resolved.route)
  return true
}
