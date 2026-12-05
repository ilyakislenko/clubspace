import { useFocusEffect } from "@react-navigation/native"
import React, { useCallback, useContext, useState } from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import type { TabScreenProps } from "../../app/navigation"
import { getAnnouncementFeed } from "../../shared/api/announcements"
import { listBirthdaysToday } from "../../shared/api/birthdays"
import { getMyClassBookings } from "../../shared/api/class-bookings"
import { listClassSubstitutions } from "../../shared/api/class-substitutions"
import { getMyDropIns } from "../../shared/api/drop-ins"
import { getMyGroups, listEvents } from "../../shared/api/groups"
import { fetchMe } from "../../shared/api/me"
import { fetchMyMembership } from "../../shared/api/memberships"
import {
  listPendingFreezeRequests,
  listPendingPurchaseRequests,
} from "../../shared/api/member-subscriptions"
import { listPersonalTrainings } from "../../shared/api/personal-trainings"
import { listAtRiskMembers } from "../../shared/api/retention"
import { getMySubscription } from "../../shared/api/subscriptions"
import { useAuth } from "../../shared/auth-context"
import { useVocabulary } from "../../shared/use-vocabulary"
import { useCachedResource } from "../../shared/cache/useCachedResource"
import {
  CenteredColumn,
  DASHBOARD_WIDTH,
} from "../../shared/components/CenteredColumn"
import { ErrorRetry } from "../../shared/components/ErrorRetry"
import { Icon } from "../../shared/components/Icon"
import { OfflineNotice } from "../../shared/components/OfflineNotice"
import { Pressable } from "../../shared/components/Pressable"
import { RefreshControl } from "../../shared/components/RefreshControl"
import { ResponsiveGrid } from "../../shared/components/ResponsiveGrid"
import { SplitLayout } from "../../shared/components/SplitLayout"
import { steppedFontSize } from "../../shared/size-class"
import { isFeatureEnabled } from "../../shared/feature-flags"
import type { Theme } from "../../shared/theme"
import { useTheme, useThemedStyles } from "../../shared/theme-context"
import { ShellInsetContext, useResponsive } from "../../shared/useResponsive"
import { EditNameModal } from "../profile/EditNameModal"
import { listRecents, type RecentEntry } from "../profile/preferences-store"
import {
  needsMyAction,
  viewerRole,
} from "../personal-training/personal-training-helpers"
import { CallListCard } from "../retention/CallListCard"
import { callListSummaryKey, isStaffWorkspace } from "../retention/retention-helpers"
import { accessStatus } from "../subscription/subscription-state"
import {
  AccessBanner,
  AnnouncementCard,
  BirthdaysCard,
  CoachTodayCard,
  ContinueRow,
  FreezeRequestsCard,
  PurchaseRequestsCard,
  HomeFallback,
  NextClassCard,
  NextEventCard,
  PersonalRequestsCard,
  ReviewsCard,
  SubscriptionCard,
} from "./HomeCards"
import {
  checkInOpenNow,
  coachNextAfterToday,
  greetingName,
  pickCoachClassesToday,
  pickNextEvent,
  showAnnouncementOnHome,
  showCheckInButton,
  showHomeFallback,
  showSubscriptionCard,
} from "./home-helpers"
import { NotificationBell } from "./NotificationBell"
import { InvitationsBanner } from "../invitations/InvitationsBanner"
import { WebPushBanner } from "../notifications/WebPushBanner"
import { OrgConsentCard } from "./OrgConsentCard"
import { BrandJoinOffer } from "../join/BrandJoinOffer"
import { fetchMyAgenda } from "../../shared/api/agenda"
import {
  addDaysYmd,
  agendaCacheKey,
  showAgendaCard,
  todayRange,
} from "../agenda/agenda-helpers"
import { AgendaTodayCard } from "../agenda/AgendaTodayCard"
import { useOpenAgendaItem } from "../agenda/use-open-agenda-item"
import { ClubSwitcherButton } from "../clubs/ClubSwitcherButton"
import { ActingAsPill } from "../children/ActingAsPill"
import { useMyReviews } from "../reviews/use-my-reviews"

export function HomeScreen({ navigation }: TabScreenProps<"Home">) {
  const theme = useTheme()
  const styles = useThemedStyles(makeStyles)
  const { workspace, workspaces, actingAs, isTester } = useAuth()
  const vocabulary = useVocabulary()
  const { sizeClass } = useResponsive()
  // The desktop web sidebar already shows whose profile this is.
  const shellShowsProfile = useContext(ShellInsetContext) > 0
  const workspaceId = workspace?.workspaceId
  const groupsOn = isFeatureEnabled(workspace, "groups")
  const attendanceOn = isFeatureEnabled(workspace, "attendance")
  const subscriptionOn = isFeatureEnabled(workspace, "subscription")
  const announcementsOn = isFeatureEnabled(workspace, "announcements")
  const videosOn = isFeatureEnabled(workspace, "videos")
  // Guest bookings feed «Ближайшая тренировка»; the owner has none. Read even
  // with guest visits off so existing bookings still show.
  const dropInsOn =
    isFeatureEnabled(workspace, "schedule") && !workspace?.isOwner
  // Members (and a parent acting for a child) sign up for events; the staff
  // run them instead.
  const eventsOn =
    isFeatureEnabled(workspace, "events") && !isStaffWorkspace(workspace)
  const [editingName, setEditingName] = useState(false)
  const [recents, setRecents] = useState<RecentEntry[]>([])

  // Home reads the clock per render; while it's focused a minute tick
  // re-renders it, so an open tab shows «Отметиться» at T−30 by itself.
  const [, setClock] = useState(0)
  useFocusEffect(
    useCallback(() => {
      void listRecents().then(setRecents)
      setClock(Date.now())
      const id = setInterval(() => setClock(Date.now()), 60_000)
      return () => clearInterval(id)
    }, []),
  )

  const me = useCachedResource(
    workspaceId ? `me:${workspaceId}` : null,
    useCallback(async () => await fetchMe(), []),
  )
  const membership = useCachedResource(
    workspaceId && !subscriptionOn ? `membership:${workspaceId}` : null,
    useCallback(
      async () => await fetchMyMembership({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // Same keys as MyGroups / MySubscription, so each paints the other's data.
  const groups = useCachedResource(
    workspaceId && groupsOn ? `groups:${workspaceId}` : null,
    useCallback(
      async () => await getMyGroups({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // Same key as the club schedule's, so each paints the other's data.
  const dropIns = useCachedResource(
    workspaceId && dropInsOn ? `dropins:me:${workspaceId}` : null,
    useCallback(
      async () => await getMyDropIns({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // Places in «Запись на занятие» classes feed «Ближайшее занятие» too. Same
  // key as the schedule and «Мои записи», so each paints the other's data.
  const classBookings = useCachedResource(
    workspaceId && dropInsOn ? `classbookings:${workspaceId}:mine` : null,
    useCallback(
      async () => await getMyClassBookings({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // Same key as the personal-trainings list, so each paints the other's data.
  const personal = useCachedResource(
    workspaceId ? `personal-trainings:me:${workspaceId}` : null,
    useCallback(
      async () => await listPersonalTrainings({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  const subscription = useCachedResource(
    workspaceId && subscriptionOn ? `subscription:${workspaceId}` : null,
    useCallback(
      async () => await getMySubscription({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // A deeper key than the Announcements screen's, so this one-item page never
  // overwrites that list but still gets realtime invalidations.
  const announcements = useCachedResource(
    workspaceId && announcementsOn
      ? `announcements:${workspaceId}:latest`
      : null,
    useCallback(
      async () =>
        await getAnnouncementFeed({ workspaceId: workspaceId!, perPage: 1 }),
      [workspaceId],
    ),
  )
  // Same key as the Events screen, so each paints the other's data.
  const events = useCachedResource(
    workspaceId && eventsOn ? `events:${workspaceId}` : null,
    useCallback(
      async () => (await listEvents({ workspaceId: workspaceId! })).data,
      [workspaceId],
    ),
  )

  // Staff only: the «Кому позвонить» count, the same number as the admin list
  // and the dashboard (only the summary is needed, so one row is fetched).
  const atRisk = useCachedResource(
    workspaceId && isStaffWorkspace(workspace)
      ? callListSummaryKey(workspaceId)
      : null,
    useCallback(
      async () =>
        await listAtRiskMembers({ workspaceId: workspaceId!, perPage: 1 }),
      [workspaceId],
    ),
  )

  // Staff of a club with abonements: members' freeze requests they may decide
  // (the server narrows a coach to their own groups).
  const freezeRequests = useCachedResource(
    workspaceId && subscriptionOn && isStaffWorkspace(workspace)
      ? `freeze-requests:${workspaceId}`
      : null,
    useCallback(
      async () =>
        await listPendingFreezeRequests({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // Same staff, the members' cash purchase requests (clubs without online
  // payments): approving sells the tariff.
  const purchaseRequests = useCachedResource(
    workspaceId && subscriptionOn && isStaffWorkspace(workspace)
      ? `purchase-requests:${workspaceId}`
      : null,
    useCallback(
      async () =>
        await listPendingPurchaseRequests({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )

  // A member of several clubs: today across all of them. Read per render —
  // Home stays mounted past midnight — and the date is part of the key.
  const multiClub = showAgendaCard(workspaces.length)
  const { from: todayFrom, to: todayTo } = todayRange(new Date())
  const agenda = useCachedResource(
    multiClub ? agendaCacheKey({ from: todayFrom, to: todayTo }) : null,
    useCallback(
      async () => (await fetchMyAgenda({ from: todayFrom, to: todayTo })).items,
      [todayFrom, todayTo],
    ),
  )
  const openAgendaItem = useOpenAgendaItem()

  // Staff: classes they run today as a substitute (and their own classes
  // somebody else runs) for «Сегодня вы ведёте». A day on each side so the
  // club's zone can't slice today off; the date is part of the key.
  const substitutions = useCachedResource(
    workspaceId && attendanceOn && isStaffWorkspace(workspace)
      ? `substitutions:${workspaceId}:${todayFrom}`
      : null,
    useCallback(
      async () =>
        await listClassSubstitutions({
          workspaceId: workspaceId!,
          from: addDaysYmd(todayFrom, -1),
          to: addDaysYmd(todayFrom, 1),
        }),
      [workspaceId, todayFrom],
    ),
  )
  // Staff: today's birthdays (club-local; a coach's own groups). The date is
  // part of the key, Home stays mounted past midnight.
  const birthdays = useCachedResource(
    workspaceId && isStaffWorkspace(workspace)
      ? `birthdays:${workspaceId}:${todayFrom}`
      : null,
    useCallback(
      async () => await listBirthdaysToday({ workspaceId: workspaceId! }),
      [workspaceId],
    ),
  )
  // Same key as the «Повторение» screen, so each paints the other's data.
  const reviews = useMyReviews(videosOn && workspaceId ? workspaceId : null)

  const resources = [
    me,
    membership,
    groups,
    dropIns,
    classBookings,
    personal,
    subscription,
    announcements,
    events,
    atRisk,
    freezeRequests,
    purchaseRequests,
    agenda,
    substitutions,
    birthdays,
    reviews.resource,
  ]
  const refreshing = resources.some((r) => r.refreshing)
  // Guest bookings, personal sessions, the call list, freeze requests, the
  // cross-club agenda (it shows its own retry) and «Повторение» are bonuses on
  // Home: never an error banner.
  const failed = resources.find(
    (r) =>
      r !== dropIns &&
      r !== classBookings &&
      r !== personal &&
      r !== atRisk &&
      r !== freezeRequests &&
      r !== purchaseRequests &&
      r !== agenda &&
      r !== events &&
      r !== substitutions &&
      r !== birthdays &&
      r !== reviews.resource &&
      r.error &&
      !r.data,
  )
  const stale = resources.some((r) => r.stale && r.data)
  const refetchAll = () => resources.forEach((r) => r.refetch())

  if (!workspace) return null

  const name = greetingName(me.data)
  const access = !subscriptionOn
    ? accessStatus(membership.data?.accessUntil)
    : null
  // Per render: Home is a tab and stays mounted, so «today» can't be memoized.
  const now = new Date()
  const latestAnnouncement = announcements.data?.data[0]
  const hasRecents = videosOn && recents.length > 0
  const lastRecent = videosOn ? recents[0] : undefined

  const bookings = dropIns.data?.bookings ?? []
  const myClassBookings = classBookings.data?.upcoming ?? []
  // As the student: the sessions where the viewer coaches show up on the
  // schedule, not as «my next class».
  const meId = me.data?.id
  const personalRequests = personal.data?.data ?? []
  const myPersonal = meId
    ? personalRequests.filter((pt) => viewerRole(pt, meId) === "member")
    : []

  // A coach marks their own classes; self check-in stays for anyone who trains
  // in a group (a coach who also trains sees both).
  const myGroups = groups.data ?? []
  const coachesAnyGroup = myGroups.some((g) => g.role === "coach")
  const coachClasses = pickCoachClassesToday(
    myGroups,
    now,
    personalRequests,
    meId ?? null,
    substitutions.data ?? [],
  )
  const showsCoachToday =
    attendanceOn && (coachesAnyGroup || coachClasses.length > 0)

  // With «Сегодня вы ведёте» on top, «Ближайшая» covers only the groups the
  // viewer trains in (the coached ones' next class is the today block's
  // «Следующая — …» line), and it is no longer the main block. Staff never
  // get «Вас пока не добавили в группу»: the card needs a group of theirs.
  const nextClassGroups = !groupsOn
    ? []
    : showsCoachToday
      ? myGroups.filter((g) => g.role !== "coach")
      : myGroups
  const nextClass = ((showsCoachToday || isStaffWorkspace(workspace)
    ? nextClassGroups.length > 0
    : groupsOn && groups.data) ||
    bookings.length > 0 ||
    myClassBookings.length > 0 ||
    myPersonal.length > 0) && (
    <NextClassCard
      groups={nextClassGroups}
      bookings={bookings}
      classBookings={myClassBookings}
      personal={myPersonal}
      onPress={() => navigation.navigate("Schedule")}
      prominent={!showsCoachToday}
    />
  )

  const nextEvent = pickNextEvent(events.data ?? [], now)
  const nextEventCard = nextEvent && (
    <NextEventCard
      next={nextEvent}
      onPress={() =>
        navigation.navigate("Events", { eventId: nextEvent.event.id })
      }
    />
  )

  const awaitingMe = meId
    ? personalRequests.filter((pt) => needsMyAction(pt, meId)).length
    : 0
  const coachRequests = awaitingMe > 0 && (
    <PersonalRequestsCard
      count={awaitingMe}
      onPress={() => navigation.navigate("PersonalTrainings")}
    />
  )

  const pendingFreezes = freezeRequests.data?.data ?? []
  const freezeRequestsCard = pendingFreezes.length > 0 && (
    <FreezeRequestsCard
      requests={pendingFreezes}
      onOpen={(userId) => navigation.navigate("MemberSubscription", { userId })}
    />
  )
  const pendingPurchases = purchaseRequests.data?.data ?? []
  const purchaseRequestsCard = pendingPurchases.length > 0 && (
    <PurchaseRequestsCard
      requests={pendingPurchases}
      onOpen={(userId) => navigation.navigate("MemberSubscription", { userId })}
    />
  )

  // Only around one of the member's classes, not all day (see checkInOpenNow);
  // hidden until the groups arrive, so it doesn't flash before the timetable.
  const checkIn = attendanceOn &&
    !isTester &&
    !(groups.loading && !groups.data) &&
    showCheckInButton(workspace.roleName, myGroups) &&
    checkInOpenNow(
      {
        groups: myGroups,
        bookings,
        classBookings: [
          ...myClassBookings,
          ...(classBookings.data?.history ?? []),
        ],
        events: events.data ?? [],
      },
      now,
    ) && (
    <Pressable
      onPress={() => navigation.navigate("CheckIn")}
      accessibilityRole="button"
      style={styles.primaryCta}
    >
      <Icon
        name="checkmark-circle"
        size={22}
        color={theme.colors.accentText}
      />
      <Text style={styles.primaryCtaText}>
        Отметиться на {vocabulary.session.prep}
      </Text>
    </Pressable>
  )

  // On expanded these sit in SplitLayout's side column, beside a taller main
  // column: there is no row to line up with, so they keep their own height.
  const cardsGrow = sizeClass !== "expanded"

  const coachToday = showsCoachToday && (
    <CoachTodayCard
      classes={coachClasses}
      now={now}
      next={coachNextAfterToday(myGroups, coachClasses, now)}
      grow={cardsGrow}
      onOpen={(c) =>
        c.sessionId
          ? navigation.navigate("SessionRoster", {
              sessionId: c.sessionId,
              title: c.groupName,
            })
          : navigation.navigate("SessionAttendance", {
              slotId: c.slotId!,
              sessionDate: c.sessionDate!,
              groupName: c.groupName,
            })
      }
      // The club schedule, back on today (the tab keeps the day it was on).
      onAll={
        isFeatureEnabled(workspace, "schedule")
          ? () => navigation.navigate("Schedule", { today: Date.now() })
          : undefined
      }
      onNext={() => navigation.navigate("Schedule")}
    />
  )

  // Under «Сегодня вы ведёте», only when someone has a birthday today.
  const birthdayMembers = birthdays.data?.members ?? []
  const birthdaysCard = birthdayMembers.length > 0 && (
    <BirthdaysCard members={birthdayMembers} grow={cardsGrow} />
  )

  const subscriptionCard = subscriptionOn && subscription.data &&
    showSubscriptionCard(isStaffWorkspace(workspace), subscription.data) && (
    <SubscriptionCard
      data={subscription.data}
      onPress={() => navigation.navigate("MySubscription")}
      grow={cardsGrow}
    />
  )

  const announcementCard = announcementsOn &&
    latestAnnouncement &&
    showAnnouncementOnHome(latestAnnouncement, now) && (
    <AnnouncementCard
      item={latestAnnouncement}
      onPress={() => navigation.navigate("Announcements")}
      grow={cardsGrow}
    />
  )

  const callList = atRisk.data && atRisk.data.summary.total > 0 && (
    <CallListCard
      summary={atRisk.data.summary}
      onPress={() => navigation.navigate("AtRiskMembers")}
      grow={cardsGrow}
    />
  )

  // A member with no class to show: resuming a video is their main block,
  // right under the header instead of last.
  const continueLeads = !coachToday && !nextClass
  const continueRow = lastRecent && (
    <ContinueRow
      recent={lastRecent}
      count={recents.length}
      onOpen={() =>
        navigation.navigate("Video", {
          videoId: lastRecent.videoId,
          courseId: lastRecent.courseId,
          title: lastRecent.title,
        })
      }
      onAll={() => navigation.navigate("ContinueWatching")}
      prominent={continueLeads}
    />
  )

  // Only with cards due today: «На сегодня всё» is no news on Home.
  const due = reviews.view?.dueCount ?? 0
  const reviewsCard = due > 0 && (
    <ReviewsCard
      due={due}
      onPress={() => navigation.navigate("Reviews")}
      grow={cardsGrow}
    />
  )

  const agendaCard = multiClub && (
    <AgendaTodayCard
      items={agenda.data}
      error={agenda.error}
      onRetry={agenda.refetch}
      onOpen={openAgendaItem}
      onWeek={() => navigation.navigate("Agenda")}
      grow={cardsGrow}
    />
  )

  // Every layout: the role's main block (today / next class / resume), the
  // member's check-in, what waits for an answer, then news.
  // The expanded layout's main column. Staff have no abonement card: their
  // short cards (call list, requests) go to the side column instead, or it
  // held one announcement over a screen-tall gap beside a long main column.
  const staffSide = !subscriptionCard
  const hasSideCards = [
    subscriptionCard,
    staffSide && callList,
    staffSide && coachRequests,
    staffSide && freezeRequestsCard,
    staffSide && purchaseRequestsCard,
    announcementCard,
  ].some(Boolean)
  const expandedMain = (
    <>
      {agendaCard}
      {coachToday}
      {birthdaysCard}
      {nextClass}
      {continueLeads && continueRow}
      {checkIn}
      {!staffSide && coachRequests}
      {!staffSide && freezeRequestsCard}
      {!staffSide && purchaseRequestsCard}
      {!staffSide && callList}
      {nextEventCard}
      {reviewsCard}
      {!continueLeads && continueRow}
    </>
  )

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <CenteredColumn maxWidth={DASHBOARD_WIDTH}>
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refetchAll}
              tintColor={theme.colors.accent}
            />
          }
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              {actingAs && !shellShowsProfile && (
                <View style={styles.pillRow}>
                  <ActingAsPill />
                </View>
              )}
              <ClubSwitcherButton variant="eyebrow" />
              <Text
                style={[
                  styles.title,
                  sizeClass !== "compact" && {
                    fontSize: steppedFontSize(
                      sizeClass,
                      theme.typography.title.fontSize,
                    ),
                  },
                ]}
                numberOfLines={1}
              >
                {name ? `Привет, ${name}` : "Привет!"}
              </Text>
              {me.data && !name && !actingAs && (
                <Pressable
                  onPress={() => setEditingName(true)}
                  accessibilityRole="button"
                  hitSlop={8}
                  style={styles.addName}
                >
                  <Icon
                    name="add-circle-outline"
                    size={18}
                    color={theme.colors.accent}
                  />
                  <Text style={styles.addNameText}>Добавить имя</Text>
                </Pressable>
              )}
            </View>
            <NotificationBell />
          </View>

          <InvitationsBanner />

          <WebPushBanner />

          {/* Students and parents: the federation registry is theirs. */}
          {workspaceId && !isStaffWorkspace(workspace) && (
            <OrgConsentCard workspaceId={workspaceId} />
          )}

          {stale && <OfflineNotice />}

          {failed?.error && (
            <ErrorRetry message={failed.error} onRetry={refetchAll} />
          )}

          {access && access.variant !== "ok" && membership.data?.accessUntil && (
            <AccessBanner
              variant={access.variant}
              days={access.days}
              accessUntil={membership.data.accessUntil}
            />
          )}

          {sizeClass === "compact" ? (
            <>
              {agendaCard}
              {coachToday}
              {birthdaysCard}
              {nextClass}
              {continueLeads && continueRow}
              {checkIn}
              {coachRequests}
              {freezeRequestsCard}
              {purchaseRequestsCard}
              {callList}
              {nextEventCard}
              {subscriptionCard}
              {announcementCard}
              {reviewsCard}
              {!continueLeads && continueRow}
            </>
          ) : sizeClass === "medium" ? (
            <>
              {agendaCard}
              {coachToday}
              {birthdaysCard}
              {continueLeads && continueRow}
              <ResponsiveGrid fill>
                {coachRequests}
                {freezeRequestsCard}
                {purchaseRequestsCard}
              </ResponsiveGrid>
              {/* A coach's call list pairs with the next class instead of
                  stretching alone across the tablet. */}
              <ResponsiveGrid fill>
                {nextClass}
                {callList}
                {nextEventCard}
                {subscriptionCard}
              </ResponsiveGrid>
              {checkIn}
              <ResponsiveGrid fill>
                {reviewsCard}
                {announcementCard}
                {!continueLeads && continueRow}
              </ResponsiveGrid>
            </>
          ) : !hasSideCards ? (
            // Nothing for the side column: the main cards take the full width.
            expandedMain
          ) : (
            <SplitLayout
              main={expandedMain}
              side={
                <>
                  {subscriptionCard}
                  {staffSide && callList}
                  {staffSide && coachRequests}
                  {staffSide && freezeRequestsCard}
                  {staffSide && purchaseRequestsCard}
                  {announcementCard}
                </>
              }
            />
          )}

          {!failed && !nextEvent && showHomeFallback({
            // What's on screen, not the feature flag: staff with no group of
            // theirs get no class card. While the groups load, one may come.
            hasClassCard: !!nextClass || !!coachToday || (groupsOn && groups.loading),
            attendanceOn: !!checkIn,
            subscriptionOn,
            hasRecents,
            hasAnnouncement: !!announcementCard,
          }) && videosOn && <HomeFallback onPress={() => navigation.navigate("Courses")} />}
        </ScrollView>
      </CenteredColumn>

      {editingName && me.data && (
        <EditNameModal
          me={me.data}
          onClose={() => setEditingName(false)}
          onSaved={(updated) => {
            me.mutate(updated)
            setEditingName(false)
          }}
        />
      )}
      <BrandJoinOffer />
    </SafeAreaView>
  )
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.colors.background },
    body: { padding: theme.spacing(5), gap: theme.spacing(4) },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(3),
    },
    headerText: { flex: 1 },
    pillRow: { marginBottom: theme.spacing(2) },
    title: { ...theme.typography.title, color: theme.colors.text },
    addName: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing(1),
      marginTop: theme.spacing(1),
    },
    addNameText: { fontSize: 14, fontWeight: "600", color: theme.colors.accent },
    primaryCta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: theme.spacing(2),
      paddingVertical: theme.spacing(4),
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.accent,
    },
    primaryCtaText: {
      color: theme.colors.accentText,
      fontSize: 16,
      fontWeight: "700",
    },
  })
