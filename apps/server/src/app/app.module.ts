import { MailerModule } from '@nestjs-modules/mailer'
import { Module, ModuleMetadata } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core'

import { DefaultErrorFilter } from '../shared/filters/default-error.filter'
import { JwtModule } from '@nestjs/jwt'
import { ThrottlerModule, ThrottlerStorage } from '@nestjs/throttler'
import type Redis from 'ioredis'
import { BullModule } from '@nestjs/bullmq'
import {
    createEventEmitterListener,
    createEventEmitterPublisher,
} from '@shelfjs/events/src/lib/services/event-emitter-events.service'
import { FeaturesModule } from '@shelfjs/features'

import { EventEmitterModule } from '@nestjs/event-emitter'
import { PaymentGatewayClient } from '../domains/payments/payment-gateway.client'
import { PaymentActivationService } from '../domains/payments/services/payment-activation.service'
import { RefundService } from '../domains/payments/services/refund.service'
import { CheckPaymentConnectionHandler } from '../features/online-payments/check-payment-connection.handler'
import { CreatePaymentHandler } from '../features/online-payments/create-payment.handler'
import { DeletePaymentSettingsHandler } from '../features/online-payments/delete-payment-settings.handler'
import { GetCheckoutQuoteHandler } from '../features/online-payments/get-checkout-quote.handler'
import { GetMyPaymentHandler } from '../features/online-payments/get-my-payment.handler'
import { GetOnlinePurchaseOptionsHandler } from '../features/online-payments/get-online-purchase-options.handler'
import { GetPaymentSettingsHandler } from '../features/online-payments/get-payment-settings.handler'
import { HandleStripeWebhookHandler } from '../features/online-payments/handle-stripe-webhook.handler'
import { HandleYookassaWebhookHandler } from '../features/online-payments/handle-yookassa-webhook.handler'
import { GetPaymentJournalEntryHandler } from '../features/payment-journal/get-payment-journal-entry.handler'
import { ListPaymentJournalHandler } from '../features/payment-journal/list-payment-journal.handler'
import { PaymentJournalController } from '../features/payment-journal/payment-journal.controller'
import { ListOpenRequestsHandler } from '../features/requests/list-open-requests.handler'
import { RequestsController } from '../features/requests/requests.controller'
import { MyPaymentsController } from '../features/online-payments/my-payments.controller'
import { PaymentSettingsController } from '../features/online-payments/payment-settings.controller'
import { PaymentWebhooksController } from '../features/online-payments/payment-webhooks.controller'
import { PaymentsController } from '../features/online-payments/payments.controller'
import { CreateRefundHandler } from '../features/refunds/create-refund.handler'
import { DeleteRefundHandler } from '../features/refunds/delete-refund.handler'
import { RefundsController } from '../features/refunds/refunds.controller'
import { BankStatementsController } from '../features/bank-statements/bank-statements.controller'
import { ConfirmBankStatementHandler } from '../features/bank-statements/confirm-bank-statement.handler'
import { PreviewBankStatementHandler } from '../features/bank-statements/preview-bank-statement.handler'
import { CreateDiscountHandler } from '../features/discounts/create-discount.handler'
import { DeleteDiscountHandler } from '../features/discounts/delete-discount.handler'
import { DiscountsController } from '../features/discounts/discounts.controller'
import { ListDiscountsHandler } from '../features/discounts/list-discounts.handler'
import { UpdateDiscountHandler } from '../features/discounts/update-discount.handler'
import { ListSaleDiscountsHandler } from '../features/sale-discounts/list-sale-discounts.handler'
import { SaleDiscountsController } from '../features/sale-discounts/sale-discounts.controller'
import { AddPayrollAdjustmentHandler } from '../features/coach-payroll/add-payroll-adjustment.handler'
import { ClosePayrollMonthHandler } from '../features/coach-payroll/close-payroll-month.handler'
import { CoachPayrollController } from '../features/coach-payroll/coach-payroll.controller'
import { DeletePayrollAdjustmentHandler } from '../features/coach-payroll/delete-payroll-adjustment.handler'
import { GetMyPayrollHandler } from '../features/coach-payroll/get-my-payroll.handler'
import { GetPayrollMonthHandler } from '../features/coach-payroll/get-payroll-month.handler'
import { ListCoachRatesHandler } from '../features/coach-payroll/list-coach-rates.handler'
import { ListPayrollClassesHandler } from '../features/coach-payroll/list-payroll-classes.handler'
import { ReopenPayrollMonthHandler } from '../features/coach-payroll/reopen-payroll-month.handler'
import { SetCoachRateHandler } from '../features/coach-payroll/set-coach-rate.handler'
import { UpdatePaymentSettingsHandler } from '../features/online-payments/update-payment-settings.handler'
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod'
import { z } from 'zod'
import { AuditModule } from '../domains/audit/audit.module'
import { EmailTemplatesModule } from '../domains/email-templates/email-templates.module'
import { NotificationsModule } from '../domains/notifications/notifications.module'
import { PlaylistModule } from '../domains/playlist/playlist.module'
import { RolesModule } from '../domains/roles/roles.module'
import type { TfaEventsPublisher } from '../domains/tfa/configs/tfa-events.config'
import { TfaModule } from '../domains/tfa/tfa.module'
import { TokensModule } from '../domains/tokens/tokens.module'
import { USERS_LISTENER } from '../domains/users/configs/users-events.config'
import { UsersModule } from '../domains/users/users.module'
import { VideoReadyProcessor } from '../domains/video/services/video-ready.processor'
import { SchedulerModule } from '../domains/scheduler/scheduler.module'
import { AnalyticsModule } from '../domains/analytics/analytics.module'
import { BillingModule } from '../domains/billing/billing.module'
import { VideoModule } from '../domains/video/video.module'
import { WorkspaceModule } from '../domains/workspace/workspace.module'
import { environment } from '../environments/environment'
import { BootstrapSeedService } from './bootstrap-seed.service'
import { CreatePlaylistController } from '../features/create-playlist/create-playlist.controller'
import { CreatePlaylistHandler } from '../features/create-playlist/create-playlist.handler'
import { CreatePlaylistThumbnailUploadController } from '../features/create-playlist-thumbnail-upload/create-playlist-thumbnail-upload.controller'
import { CreatePlaylistThumbnailUploadHandler } from '../features/create-playlist-thumbnail-upload/create-playlist-thumbnail-upload.handler'
import { DeletePlaylistController } from '../features/delete-playlist/delete-playlist.controller'
import { DeletePlaylistHandler } from '../features/delete-playlist/delete-playlist.handler'
import { CancelDropInHandler } from '../features/drop-ins/cancel-drop-in.handler'
import { CreateDropInHandler } from '../features/drop-ins/create-drop-in.handler'
import { DropInsController } from '../features/drop-ins/drop-ins.controller'
import { GetMyDropInsHandler } from '../features/drop-ins/get-my-drop-ins.handler'
import { AddClassBookingHandler } from '../features/class-bookings/add-class-booking.handler'
import { BookClassHandler } from '../features/class-bookings/book-class.handler'
import { CancelClassBookingHandler } from '../features/class-bookings/cancel-class-booking.handler'
import { ClassBookingsController } from '../features/class-bookings/class-bookings.controller'
import { ClassOccurrencesController } from '../features/class-bookings/class-occurrences.controller'
import { GetClassOccurrenceHandler } from '../features/class-bookings/get-class-occurrence.handler'
import { GetMyClassBookingsHandler } from '../features/class-bookings/get-my-class-bookings.handler'
import { RemoveClassBookingHandler } from '../features/class-bookings/remove-class-booking.handler'
import { SetClassCapacityHandler } from '../features/class-bookings/set-class-capacity.handler'
import { ApproveClassSubstitutionHandler } from '../features/class-substitutions/approve-class-substitution.handler'
import { CancelClassSubstitutionHandler } from '../features/class-substitutions/cancel-class-substitution.handler'
import { ClassSubstitutionsController } from '../features/class-substitutions/class-substitutions.controller'
import { CreateClassSubstitutionHandler } from '../features/class-substitutions/create-class-substitution.handler'
import { DeclineClassSubstitutionHandler } from '../features/class-substitutions/decline-class-substitution.handler'
import { ListClassSubstitutionsHandler } from '../features/class-substitutions/list-class-substitutions.handler'
import { ListSubstituteCandidatesHandler } from '../features/class-substitutions/list-substitute-candidates.handler'
import { ClassBookingService } from '../domains/class-bookings/class-booking.service'
import { EventRegistrationService } from '../domains/event-registrations/event-registration.service'
import { CancelEventRegistrationHandler } from '../features/event-registrations/cancel-event-registration.handler'
import { EventRegistrationsController } from '../features/event-registrations/event-registrations.controller'
import { ListEventRegistrationsHandler } from '../features/event-registrations/list-event-registrations.handler'
import { MarkEventRegistrationPaidHandler } from '../features/event-registrations/mark-event-registration-paid.handler'
import { PayEventRegistrationOnlineHandler } from '../features/event-registrations/pay-event-registration-online.handler'
import { RegisterForEventHandler } from '../features/event-registrations/register-for-event.handler'
import { UnmarkEventRegistrationPaidHandler } from '../features/event-registrations/unmark-event-registration-paid.handler'
import { GetAttendanceSessionHandler } from '../features/attendance/get-session.handler'
import { AcceptPersonalTrainingHandler } from '../features/personal-trainings/accept-personal-training.handler'
import { CancelPersonalTrainingHandler } from '../features/personal-trainings/cancel-personal-training.handler'
import { DeclinePersonalTrainingHandler } from '../features/personal-trainings/decline-personal-training.handler'
import { GetPersonalTrainingHandler } from '../features/personal-trainings/get-personal-training.handler'
import { GetPersonalTrainingFormHandler } from '../features/personal-trainings/get-personal-training-form.handler'
import { ListPersonalTrainingsHandler } from '../features/personal-trainings/list-personal-trainings.handler'
import { ProposePersonalTrainingTimeHandler } from '../features/personal-trainings/propose-personal-training-time.handler'
import { RequestPersonalTrainingHandler } from '../features/personal-trainings/request-personal-training.handler'
import { SetPersonalTrainingOfferHandler } from '../features/personal-trainings/set-personal-training-offer.handler'
import { PersonalTrainingsController } from '../features/personal-trainings/personal-trainings.controller'
import { FileContentReportController } from '../features/file-content-report/file-content-report.controller'
import { FileContentReportHandler } from '../features/file-content-report/file-content-report.handler'
import { GetMeController } from '../features/get-me/get-me.controller'
import { GetMeHandler } from '../features/get-me/get-me.handler'
import { UpdateMeController } from '../features/update-me/update-me.controller'
import { UpdateMeHandler } from '../features/update-me/update-me.handler'
import { GetMyWorkspacesController } from '../features/get-my-workspaces/get-my-workspaces.controller'
import { GetMyWorkspacesHandler } from '../features/get-my-workspaces/get-my-workspaces.handler'
import { JoinWorkspaceController } from '../features/join-workspace/join-workspace.controller'
import { JoinWorkspaceHandler } from '../features/join-workspace/join-workspace.handler'
import { MyJoinRequestsController } from '../features/join-workspace/list-my-join-requests.controller'
import { ListMyJoinRequestsHandler } from '../features/join-workspace/list-my-join-requests.handler'
import { MyAgendaController } from '../features/my-agenda/my-agenda.controller'
import { GetMyAgendaHandler } from '../features/my-agenda/get-my-agenda.handler'
import { MyMembershipsController } from '../features/my-memberships/my-memberships.controller'
import { LeaveWorkspaceHandler } from '../features/my-memberships/leave-workspace.handler'
import { UpdateMembershipNotificationsHandler } from '../features/my-memberships/update-membership-notifications.handler'
import { MyInvitationsController } from '../features/workspace-invitations/my-invitations.controller'
import { WorkspaceInvitationsController } from '../features/workspace-invitations/workspace-invitations.controller'
import { ListMyInvitationsHandler } from '../features/workspace-invitations/list-my-invitations.handler'
import { AcceptWorkspaceInvitationHandler } from '../features/workspace-invitations/accept-workspace-invitation.handler'
import { DeclineWorkspaceInvitationHandler } from '../features/workspace-invitations/decline-workspace-invitation.handler'
import { ListWorkspaceInvitationsHandler } from '../features/workspace-invitations/list-workspace-invitations.handler'
import { RevokeWorkspaceInvitationHandler } from '../features/workspace-invitations/revoke-workspace-invitation.handler'
import { WorkspaceInviteController } from '../features/workspace-invite/workspace-invite.controller'
import { GetWorkspaceInviteHandler } from '../features/workspace-invite/get-workspace-invite.handler'
import { RotateWorkspaceJoinCodeHandler } from '../features/workspace-invite/rotate-workspace-join-code.handler'
import { PlatformController } from '../features/platform/platform.controller'
import { PlatformDemoClubController } from '../features/platform/platform-demo-club.controller'
import { GetPlatformDemoClubHandler } from '../features/platform/get-platform-demo-club.handler'
import { ResetPlatformDemoClubHandler } from '../features/platform/reset-platform-demo-club.handler'
import { PlatformMfaController } from '../features/platform-mfa/platform-mfa.controller'
import {
    ConfirmPlatformMfaEnrollmentHandler,
    GetPlatformMfaHandler,
    StartPlatformMfaEnrollmentHandler,
} from '../features/platform-mfa/platform-mfa.handler'
import { DemoClubService } from '../domains/demo/demo-club.service'
import { CreatePlatformWorkspaceHandler } from '../features/platform/create-platform-workspace.handler'
import { GetPlatformOverviewHandler } from '../features/platform/get-platform-overview.handler'
import { ListPlatformWorkspacesHandler } from '../features/platform/list-platform-workspaces.handler'
import { UpdatePlatformWorkspaceHandler } from '../features/platform/update-platform-workspace.handler'
import { ListPlatformAuditHandler } from '../features/platform/list-platform-audit.handler'
import { GetPlatformWorkspaceBillingHandler } from '../features/platform/get-platform-workspace-billing.handler'
import { SetPlatformWorkspaceFeatureHandler } from '../features/platform/set-platform-workspace-feature.handler'
import { LockPlatformWorkspaceFeatureHandler } from '../features/platform/lock-platform-workspace-feature.handler'
import { UnlockPlatformWorkspaceFeatureHandler } from '../features/platform/unlock-platform-workspace-feature.handler'
import { PreviewPlatformWorkspacePromoHandler } from '../features/platform/preview-platform-workspace-promo.handler'
import { ApplyPlatformWorkspacePromoHandler } from '../features/platform/apply-platform-workspace-promo.handler'
import { UpdatePlatformWorkspaceBillingHandler } from '../features/platform/update-platform-workspace-billing.handler'
import { UpdatePlatformWorkspaceModuleHandler } from '../features/platform/update-platform-workspace-module.handler'
import { WorkspaceBillingController } from '../features/workspace-billing/workspace-billing.controller'
import { GetWorkspaceBillingHandler } from '../features/workspace-billing/get-workspace-billing.handler'
import { GetWorkspaceBillingPaymentHandler } from '../features/workspace-billing/get-workspace-billing-payment.handler'
import { ListWorkspaceBillingPaymentsHandler } from '../features/workspace-billing/list-workspace-billing-payments.handler'
import { RemoveWorkspaceBillingCardHandler } from '../features/workspace-billing/remove-workspace-billing-card.handler'
import { SetWorkspaceBillingModuleHandler } from '../features/workspace-billing/set-workspace-billing-module.handler'
import { SetWorkspaceBillingPeriodHandler } from '../features/workspace-billing/set-workspace-billing-period.handler'
import { AcceptWorkspaceLegalHandler } from '../features/club-legal/accept-workspace-legal.handler'
import { GetPublicLegalHandler } from '../features/club-legal/get-public-legal.handler'
import { PublicLegalController } from '../features/club-legal/public-legal.controller'
import { WorkspaceLegalController } from '../features/club-legal/workspace-legal.controller'
import { StartWorkspaceBillingCheckoutHandler } from '../features/workspace-billing/start-workspace-billing-checkout.handler'
import { StartWorkspaceBillingCardCheckHandler } from '../features/workspace-billing/start-workspace-billing-card-check.handler'
import { GetWorkspaceOnboardingHelpHandler } from '../features/onboarding-help/get-workspace-onboarding-help.handler'
import { RequestWorkspaceOnboardingHelpHandler } from '../features/onboarding-help/request-workspace-onboarding-help.handler'
import { ListPlatformOnboardingRequestsHandler } from '../features/onboarding-help/list-platform-onboarding-requests.handler'
import { UpdatePlatformOnboardingRequestHandler } from '../features/onboarding-help/update-platform-onboarding-request.handler'
import { WorkspaceOnboardingHelpController } from '../features/onboarding-help/onboarding-help.controller'
import { PlatformOnboardingHelpController } from '../features/onboarding-help/platform-onboarding-help.controller'
import { ListPlatformWorkspacePaymentsHandler } from '../features/platform/list-platform-workspace-payments.handler'
import { RefundPlatformWorkspacePaymentHandler } from '../features/platform/refund-platform-workspace-payment.handler'
import { RetryPlatformWorkspacePaymentHandler } from '../features/platform/retry-platform-workspace-payment.handler'
import { SetPlatformWorkspaceAutopayHandler } from '../features/platform/set-platform-workspace-autopay.handler'
import { HandlePlatformYookassaWebhookHandler } from '../features/online-payments/handle-platform-yookassa-webhook.handler'
import {
    PLATFORM_AUTOPAY_QUEUE,
    PlatformAutopayProcessor,
} from '../domains/billing/platform-autopay.processor'
import { PlatformAutopayService } from '../domains/billing/services/platform-autopay.service'
import { AutopayNotificationsService } from '../domains/autopay/autopay-notifications'
import { MemberAutopayAgreementsService } from '../domains/autopay/member-autopay-agreements.service'
import {
    MEMBER_AUTOPAY_QUEUE,
    MemberAutopayProcessor,
} from '../domains/autopay/member-autopay.processor'
import { MemberAutopayService } from '../domains/autopay/member-autopay.service'
import { PlatformPaymentsService } from '../domains/billing/services/platform-payments.service'
import { TrialRemindersService } from '../domains/billing/services/trial-reminders.service'
import { GetWorkspaceOnboardingController } from '../features/workspace-onboarding/get-workspace-onboarding.controller'
import { GetWorkspaceOnboardingHandler } from '../features/workspace-onboarding/get-workspace-onboarding.handler'
import { SelfServeController } from '../features/self-serve-signup/self-serve.controller'
import { GetSelfServeConfigHandler } from '../features/self-serve-signup/get-self-serve-config.handler'
import { CreateSelfServeWorkspaceHandler } from '../features/self-serve-signup/create-self-serve-workspace.handler'
import { AddGroupMemberController } from '../features/add-group-member/add-group-member.controller'
import { AddGroupMemberHandler } from '../features/add-group-member/add-group-member.handler'
import { CreateGroupController } from '../features/create-group/create-group.controller'
import { CreateGroupHandler } from '../features/create-group/create-group.handler'
import { CreateGymController } from '../features/create-gym/create-gym.controller'
import { CreateGymHandler } from '../features/create-gym/create-gym.handler'
import { DeleteGroupController } from '../features/delete-group/delete-group.controller'
import { DeleteGroupHandler } from '../features/delete-group/delete-group.handler'
import { DeleteGymController } from '../features/delete-gym/delete-gym.controller'
import { DeleteGymHandler } from '../features/delete-gym/delete-gym.handler'
import { UpdateGymController } from '../features/update-gym/update-gym.controller'
import { UpdateGymHandler } from '../features/update-gym/update-gym.handler'
import { GetMemberProgressController } from '../features/get-member-progress/get-member-progress.controller'
import { GetMemberProgressHandler } from '../features/get-member-progress/get-member-progress.handler'
import { GetMyGroupsController } from '../features/get-my-groups/get-my-groups.controller'
import { GetMyGroupsHandler } from '../features/get-my-groups/get-my-groups.handler'
import { GetWorkspaceSettingsController } from '../features/get-workspace-settings/get-workspace-settings.controller'
import { GetWorkspaceSettingsHandler } from '../features/get-workspace-settings/get-workspace-settings.handler'
import { UpdateWorkspaceSettingsController } from '../features/update-workspace-settings/update-workspace-settings.controller'
import { UpdateWorkspaceSettingsHandler } from '../features/update-workspace-settings/update-workspace-settings.handler'
import { ListGroupsController } from '../features/list-groups/list-groups.controller'
import { ListGroupsHandler } from '../features/list-groups/list-groups.handler'
import { GetGroupHandler } from '../features/list-groups/get-group.handler'
import { ListGroupMembersHandler } from '../features/list-groups/list-group-members.handler'
import { ListGymsController } from '../features/list-gyms/list-gyms.controller'
import { ListGymsHandler } from '../features/list-gyms/list-gyms.handler'
import { ListRolesController } from '../features/list-roles/list-roles.controller'
import { ListRolesHandler } from '../features/list-roles/list-roles.handler'
import { RemoveGroupMemberController } from '../features/remove-group-member/remove-group-member.controller'
import { RemoveGroupMemberHandler } from '../features/remove-group-member/remove-group-member.handler'
import { SyncGroupMembersController } from '../features/sync-group-members/sync-group-members.controller'
import { SyncGroupMembersHandler } from '../features/sync-group-members/sync-group-members.handler'
import { UpdateGroupController } from '../features/update-group/update-group.controller'
import { UpdateGroupHandler } from '../features/update-group/update-group.handler'
import { UpdateMemberProfileController } from '../features/update-member-profile/update-member-profile.controller'
import { UpdateMemberProfileHandler } from '../features/update-member-profile/update-member-profile.handler'
import { UpdateMemberRoleController } from '../features/update-member-role/update-member-role.controller'
import { UpdateMemberRoleHandler } from '../features/update-member-role/update-member-role.handler'
import { GetWorkspaceStatsController } from '../features/get-workspace-stats/get-workspace-stats.controller'
import { GetWorkspaceStatsHandler } from '../features/get-workspace-stats/get-workspace-stats.handler'
import { ClassPackNotifierService } from '../domains/subscriptions/services/class-pack-notifier.service'
import { SubscriptionFreezeService } from '../domains/subscriptions/services/subscription-freeze.service'
import { SubscriptionService } from '../domains/subscriptions/services/subscription.service'
import { JoinRequestService } from '../domains/workspace/services/join-request.service'
import { StoreReviewMembershipService } from '../domains/workspace/services/store-review-membership.service'
import { WorkspaceInvitationService } from '../domains/workspace/services/workspace-invitation.service'
import { PlansController } from '../features/manage-plans/plans.controller'
import { CreatePlanHandler } from '../features/manage-plans/create-plan.handler'
import { ListPlansHandler } from '../features/manage-plans/list-plans.handler'
import { GetPlanHandler } from '../features/manage-plans/get-plan.handler'
import { ListRenewalCandidatesController } from '../features/list-renewal-candidates/list-renewal-candidates.controller'
import { ListRenewalCandidatesHandler } from '../features/list-renewal-candidates/list-renewal-candidates.handler'
import { AwaitingPaymentController } from '../features/list-awaiting-payment/list-awaiting-payment.controller'
import { ListAwaitingPaymentHandler } from '../features/list-awaiting-payment/list-awaiting-payment.handler'
import { ExportController } from '../features/data-export/export.controller'
import { ExportService } from '../features/data-export/export.service'
import { UpdatePlanHandler } from '../features/manage-plans/update-plan.handler'
import { DeletePlanHandler } from '../features/manage-plans/delete-plan.handler'
import { MemberSubscriptionsController } from '../features/member-subscriptions/member-subscriptions.controller'
import { AssignSubscriptionHandler } from '../features/member-subscriptions/assign-subscription.handler'
import { ListMemberSubscriptionsHandler } from '../features/member-subscriptions/list-member-subscriptions.handler'
import { CancelSubscriptionHandler } from '../features/member-subscriptions/cancel-subscription.handler'
import { EndSubscriptionFreezeHandler } from '../features/member-subscriptions/end-subscription-freeze.handler'
import { FreezeSubscriptionHandler } from '../features/member-subscriptions/freeze-subscription.handler'
import { MarkSubscriptionPaidHandler } from '../features/member-subscriptions/mark-subscription-paid.handler'
import { UnmarkSubscriptionPaidHandler } from '../features/member-subscriptions/unmark-subscription-paid.handler'
import { GetMySubscriptionController } from '../features/get-my-subscription/get-my-subscription.controller'
import { GetMySubscriptionHandler } from '../features/get-my-subscription/get-my-subscription.handler'
import { GetMyRanksController } from '../features/get-my-ranks/get-my-ranks.controller'
import { GetMyRanksHandler } from '../features/get-my-ranks/get-my-ranks.handler'
import { GetMyAchievementsController } from '../features/get-my-achievements/get-my-achievements.controller'
import { GetMyAchievementsHandler } from '../features/get-my-achievements/get-my-achievements.handler'
import { GetMemberAchievementsController } from '../features/get-my-achievements/get-member-achievements.controller'
import { GetMemberAchievementsHandler } from '../features/get-my-achievements/get-member-achievements.handler'
import { AchievementsController } from '../features/manage-achievements/achievements.controller'
import { DirectionsController } from '../features/manage-directions/directions.controller'
import { ListDirectionsHandler } from '../features/manage-directions/list-directions.handler'
import { CreateDirectionHandler } from '../features/manage-directions/create-direction.handler'
import { UpdateDirectionHandler } from '../features/manage-directions/update-direction.handler'
import { DeleteDirectionHandler } from '../features/manage-directions/delete-direction.handler'
import { DirectionManagersController } from '../features/manage-directions/direction-managers.controller'
import {
    AssignDirectionManagerHandler,
    ListDirectionManagersHandler,
    RemoveDirectionManagerHandler,
} from '../features/manage-directions/direction-managers.handler'
import { ListAchievementsHandler } from '../features/manage-achievements/list-achievements.handler'
import { CreateAchievementHandler } from '../features/manage-achievements/create-achievement.handler'
import { UpdateAchievementHandler } from '../features/manage-achievements/update-achievement.handler'
import { DeleteAchievementHandler } from '../features/manage-achievements/delete-achievement.handler'
import { SeedDefaultAchievementsHandler } from '../features/manage-achievements/seed-default-achievements.handler'
import { ReorderAchievementsHandler } from '../features/manage-achievements/reorder-achievements.handler'
import { AchievementNotifierService } from '../features/get-my-achievements/achievement-notifier.service'
import { TrainingJournalController } from '../features/training-journal/training-journal.controller'
import { ListJournalHandler } from '../features/training-journal/list-journal.handler'
import { CreateJournalEntryHandler } from '../features/training-journal/create-journal-entry.handler'
import { DeleteJournalEntryHandler } from '../features/training-journal/delete-journal-entry.handler'
import { UpdateJournalEntryHandler } from '../features/training-journal/update-journal-entry.handler'
import { SetJournalFocusHandler } from '../features/training-journal/set-journal-focus.handler'
import { ClearJournalFocusHandler } from '../features/training-journal/clear-journal-focus.handler'
import { GetJournalFocusHandler } from '../features/training-journal/get-journal-focus.handler'
import { CheckJournalFocusHandler } from '../features/training-journal/check-journal-focus.handler'
import { GetJournalSummaryHandler } from '../features/training-journal/get-journal-summary.handler'
import { LeaderboardController } from '../features/attendance-leaderboard/leaderboard.controller'
import { GetAttendanceLeaderboardHandler } from '../features/attendance-leaderboard/get-attendance-leaderboard.handler'
import { SetLeaderboardVisibilityHandler } from '../features/attendance-leaderboard/set-leaderboard-visibility.handler'
import { LeaderboardCacheService } from '../features/attendance-leaderboard/leaderboard-cache.service'
import { CheckInFollowUpService } from '../features/attendance/check-in-follow-up.service'
import { RankService } from '../domains/ranks/services/rank.service'
import { NotificationProducerModule } from '../domains/notifications/notification-producer.module'
import { RealtimeModule } from '../domains/realtime/realtime.module'
import { RealtimeGateway } from '../domains/realtime/realtime.gateway'
import { RanksController } from '../features/manage-ranks/ranks.controller'
import { CreateLadderHandler } from '../features/manage-ranks/create-ladder.handler'
import { ListLaddersHandler } from '../features/manage-ranks/list-ladders.handler'
import { UpdateLadderHandler } from '../features/manage-ranks/update-ladder.handler'
import { DeleteLadderHandler } from '../features/manage-ranks/delete-ladder.handler'
import { CreateLevelHandler } from '../features/manage-ranks/create-level.handler'
import { UpdateLevelHandler } from '../features/manage-ranks/update-level.handler'
import { DeleteLevelHandler } from '../features/manage-ranks/delete-level.handler'
import { MemberRanksController } from '../features/member-ranks/member-ranks.controller'
import { PromoteMemberHandler } from '../features/member-ranks/promote-member.handler'
import { GetMemberRanksHandler } from '../features/member-ranks/get-member-ranks.handler'
import { AtRiskMembersController } from '../features/at-risk-members/at-risk-members.controller'
import { CallListCacheService } from '../domains/retention/call-list-cache.service'
import { ListAtRiskMembersHandler } from '../features/at-risk-members/list-at-risk-members.handler'
import { LogAtRiskContactHandler } from '../features/at-risk-members/log-at-risk-contact.handler'
import { MessagesModule } from '../domains/messages/messages.module'
import { CancelClubMessageHandler } from '../features/club-messages/cancel-club-message.handler'
import {
    ClubMessagesController,
    MyClubMessagesController,
} from '../features/club-messages/club-messages.controller'
import { GetClubMessageHandler } from '../features/club-messages/get-club-message.handler'
import { GetMyClubMessageHandler } from '../features/club-messages/get-my-club-message.handler'
import { ListClubMessageRecipientsHandler } from '../features/club-messages/list-club-message-recipients.handler'
import { ListClubMessagesHandler } from '../features/club-messages/list-club-messages.handler'
import { ListMyClubMessagesHandler } from '../features/club-messages/list-my-club-messages.handler'
import { MarkClubMessageReadHandler } from '../features/club-messages/mark-club-message-read.handler'
import { PreviewClubMessageHandler } from '../features/club-messages/preview-club-message.handler'
import { SendClubMessageHandler } from '../features/club-messages/send-club-message.handler'
import { PublicUnsubscribeController } from '../features/public-unsubscribe/public-unsubscribe.controller'
import { UnsubscribeClubMessagesHandler } from '../features/public-unsubscribe/unsubscribe-club-messages.handler'
import { ClubAnalyticsController } from '../features/club-analytics/club-analytics.controller'
import { GetCoachAnalyticsHandler } from '../features/club-analytics/get-coach-analytics.handler'
import { GetCohortRetentionHandler } from '../features/club-analytics/get-cohort-retention.handler'
import { GetRevenueForecastHandler } from '../features/club-analytics/get-revenue-forecast.handler'
import { GetScheduleOccupancyHandler } from '../features/club-analytics/get-schedule-occupancy.handler'
import { RefreshAnalyticsHandler } from '../features/club-analytics/refresh-analytics.handler'
import {
    ANALYTICS_REFRESH_QUEUE,
    AnalyticsRefreshProcessor,
} from '../features/club-analytics/refresh-analytics.processor'
import { RankGradingsController } from '../features/rank-gradings/rank-gradings.controller'
import { CreateRankGradingHandler } from '../features/rank-gradings/create-rank-grading.handler'
import { ListRankGradingsHandler } from '../features/rank-gradings/list-rank-gradings.handler'
import { GetRankGradingHandler } from '../features/rank-gradings/get-rank-grading.handler'
import { UpdateRankGradingHandler } from '../features/rank-gradings/update-rank-grading.handler'
import { DeleteRankGradingHandler } from '../features/rank-gradings/delete-rank-grading.handler'
import { AddRankGradingCandidatesHandler } from '../features/rank-gradings/add-rank-grading-candidates.handler'
import { UpdateRankGradingCandidateHandler } from '../features/rank-gradings/update-rank-grading-candidate.handler'
import { RemoveRankGradingCandidateHandler } from '../features/rank-gradings/remove-rank-grading-candidate.handler'
import { RecordRankGradingResultsHandler } from '../features/rank-gradings/record-rank-grading-results.handler'
import { RankReadinessController } from '../features/rank-readiness/rank-readiness.controller'
import { GetRankReadinessHandler } from '../features/rank-readiness/get-rank-readiness.handler'
import { GetMyRankProgressController } from '../features/get-my-rank-progress/get-my-rank-progress.controller'
import { GetMyRankProgressHandler } from '../features/get-my-rank-progress/get-my-rank-progress.handler'
import { MyAutopaysController } from '../features/member-autopay/my-autopays.controller'
import { MemberAutopaysController } from '../features/member-autopay/member-autopays.controller'
import { ListMyAutopaysHandler } from '../features/member-autopay/list-my-autopays.handler'
import { CancelMyAutopayHandler } from '../features/member-autopay/cancel-my-autopay.handler'
import { AcceptMyAutopayTermsHandler } from '../features/member-autopay/accept-my-autopay-terms.handler'
import { ListMemberAutopaysHandler } from '../features/member-autopay/list-member-autopays.handler'
import { CancelMemberAutopayHandler } from '../features/member-autopay/cancel-member-autopay.handler'
import { MyFreezeRequestsController } from '../features/subscription-freeze-requests/my-freeze-requests.controller'
import { FreezeRequestsController } from '../features/subscription-freeze-requests/freeze-requests.controller'
import { RequestSubscriptionFreezeHandler } from '../features/subscription-freeze-requests/request-subscription-freeze.handler'
import { CancelSubscriptionFreezeRequestHandler } from '../features/subscription-freeze-requests/cancel-subscription-freeze-request.handler'
import { ListPendingFreezeRequestsHandler } from '../features/subscription-freeze-requests/list-pending-freeze-requests.handler'
import { ApproveSubscriptionFreezeRequestHandler } from '../features/subscription-freeze-requests/approve-subscription-freeze-request.handler'
import { DeclineSubscriptionFreezeRequestHandler } from '../features/subscription-freeze-requests/decline-subscription-freeze-request.handler'
import { MyPurchaseRequestsController } from '../features/subscription-purchase-requests/my-purchase-requests.controller'
import { PurchaseRequestsController } from '../features/subscription-purchase-requests/purchase-requests.controller'
import { GetMyPurchaseRequestOptionsHandler } from '../features/subscription-purchase-requests/get-my-purchase-request-options.handler'
import { RequestSubscriptionPurchaseHandler } from '../features/subscription-purchase-requests/request-subscription-purchase.handler'
import { CancelSubscriptionPurchaseRequestHandler } from '../features/subscription-purchase-requests/cancel-subscription-purchase-request.handler'
import { ListPendingPurchaseRequestsHandler } from '../features/subscription-purchase-requests/list-pending-purchase-requests.handler'
import { ApproveSubscriptionPurchaseRequestHandler } from '../features/subscription-purchase-requests/approve-subscription-purchase-request.handler'
import { DeclineSubscriptionPurchaseRequestHandler } from '../features/subscription-purchase-requests/decline-subscription-purchase-request.handler'
import { AnnouncementsController } from '../features/manage-announcements/announcements.controller'
import { CreateAnnouncementHandler } from '../features/manage-announcements/create-announcement.handler'
import { ListAnnouncementsHandler } from '../features/manage-announcements/list-announcements.handler'
import { UpdateAnnouncementHandler } from '../features/manage-announcements/update-announcement.handler'
import { DeleteAnnouncementHandler } from '../features/manage-announcements/delete-announcement.handler'
import { GetAnnouncementFeedHandler } from '../features/manage-announcements/get-feed.handler'
import { HealthController } from '../features/health/health.controller'
import { ListAuditEventsController } from '../features/list-audit-events/list-audit-events.controller'
import { ListAuditEventsHandler } from '../features/list-audit-events/list-audit-events.handler'
import { AddWorkspaceMemberController } from '../features/add-workspace-member/add-workspace-member.controller'
import { AddWorkspaceMemberHandler } from '../features/add-workspace-member/add-workspace-member.handler'
import { AddWorkspaceDependentController } from '../features/dependents/add-workspace-dependent.controller'
import { AddWorkspaceDependentHandler } from '../features/dependents/add-workspace-dependent.handler'
import { AddMyDependentHandler } from '../features/dependents/add-my-dependent.handler'
import { ConfirmMyDependentHandler } from '../features/dependents/confirm-my-dependent.handler'
import { DeleteMyDependentHandler } from '../features/dependents/delete-my-dependent.handler'
import { ListMyDependentsHandler } from '../features/dependents/list-my-dependents.handler'
import { MyDependentsController } from '../features/dependents/my-dependents.controller'
import { UnlinkMyDependentHandler } from '../features/dependents/unlink-my-dependent.handler'
import { UpdateMyDependentHandler } from '../features/dependents/update-my-dependent.handler'
import { InviteWorkspaceMemberController } from '../features/invite-workspace-member/invite-workspace-member.controller'
import { InviteWorkspaceMemberHandler } from '../features/invite-workspace-member/invite-workspace-member.handler'
import { ClubImportController } from '../features/club-import/club-import.controller'
import { ClubImportEngine } from '../features/club-import/club-import.engine'
import {
    CLUB_IMPORT_QUEUE,
    ClubImportProcessor,
} from '../features/club-import/club-import.processor'
import { ApplyClubImportHandler } from '../features/club-import/apply-club-import.handler'
import { GetClubImportHandler } from '../features/club-import/get-club-import.handler'
import { GetClubImportTemplateHandler } from '../features/club-import/get-club-import-template.handler'
import { ListClubImportRowsHandler } from '../features/club-import/list-club-import-rows.handler'
import { PreviewClubImportHandler } from '../features/club-import/preview-club-import.handler'
import { UploadClubImportHandler } from '../features/club-import/upload-club-import.handler'
import { AttachVideosToPlaylistController } from '../features/attach-videos-to-playlist/attach-videos-to-playlist.controller'
import { AttachVideosToPlaylistHandler } from '../features/attach-videos-to-playlist/attach-videos-to-playlist.handler'
import { DetachVideoFromPlaylistController } from '../features/detach-video-from-playlist/detach-video-from-playlist.controller'
import { DetachVideoFromPlaylistHandler } from '../features/detach-video-from-playlist/detach-video-from-playlist.handler'
import { MovePlaylistVideoController } from '../features/move-playlist-video/move-playlist-video.controller'
import { MovePlaylistVideoHandler } from '../features/move-playlist-video/move-playlist-video.handler'
import { UpdatePlaylistVideoController } from '../features/update-playlist-video/update-playlist-video.controller'
import { UpdatePlaylistVideoHandler } from '../features/update-playlist-video/update-playlist-video.handler'
import { CreatePlaylistChapterController } from '../features/create-playlist-chapter/create-playlist-chapter.controller'
import { CreatePlaylistChapterHandler } from '../features/create-playlist-chapter/create-playlist-chapter.handler'
import { UpdatePlaylistChapterController } from '../features/update-playlist-chapter/update-playlist-chapter.controller'
import { UpdatePlaylistChapterHandler } from '../features/update-playlist-chapter/update-playlist-chapter.handler'
import { MovePlaylistChapterController } from '../features/move-playlist-chapter/move-playlist-chapter.controller'
import { MovePlaylistChapterHandler } from '../features/move-playlist-chapter/move-playlist-chapter.handler'
import { DeletePlaylistChapterController } from '../features/delete-playlist-chapter/delete-playlist-chapter.controller'
import { DeletePlaylistChapterHandler } from '../features/delete-playlist-chapter/delete-playlist-chapter.handler'
import { ListWorkspaceMembersController } from '../features/list-workspace-members/list-workspace-members.controller'
import { ListWorkspaceMembersHandler } from '../features/list-workspace-members/list-workspace-members.handler'
import { ListPendingUsersController } from '../features/list-pending-users/list-pending-users.controller'
import { ListPendingUsersHandler } from '../features/list-pending-users/list-pending-users.handler'
import { GetMyWorkspaceMembershipController } from '../features/get-my-workspace-membership/get-my-workspace-membership.controller'
import { GetMyWorkspaceMembershipHandler } from '../features/get-my-workspace-membership/get-my-workspace-membership.handler'
import { FirebaseDevicesController } from '../features/register-firebase-device/firebase-devices.controller'
import { RegisterFirebaseDeviceHandler } from '../features/register-firebase-device/register-firebase-device.handler'
import { UnregisterFirebaseDeviceHandler } from '../features/register-firebase-device/unregister-firebase-device.handler'
import { WebPushSubscriptionsController } from '../features/web-push-subscriptions/web-push-subscriptions.controller'
import { SubscribeWebPushHandler } from '../features/web-push-subscriptions/subscribe-web-push.handler'
import { UnsubscribeWebPushHandler } from '../features/web-push-subscriptions/unsubscribe-web-push.handler'
import { GetWebPushConfigHandler } from '../features/web-push-subscriptions/get-web-push-config.handler'
import { NotificationsInboxController } from '../features/notifications-inbox/notifications-inbox.controller'
import { GetMyNotificationsHandler } from '../features/notifications-inbox/get-my-notifications.handler'
import { MarkNotificationsSeenHandler } from '../features/notifications-inbox/mark-notifications-seen.handler'
import { NotificationPreferencesController } from '../features/notification-preferences/notification-preferences.controller'
import { GetNotificationPreferencesHandler } from '../features/notification-preferences/get-notification-preferences.handler'
import { UpdateNotificationPreferencesHandler } from '../features/notification-preferences/update-notification-preferences.handler'
import { DeleteAccountController } from '../features/delete-account/delete-account.controller'
import { DeleteAccountHandler } from '../features/delete-account/delete-account.handler'
import { MyConsentController } from '../features/personal-data-consent/my-consent.controller'
import { GetMyConsentHandler } from '../features/personal-data-consent/get-my-consent.handler'
import { AcceptMyConsentHandler } from '../features/personal-data-consent/accept-my-consent.handler'
import { ExportMyDataController } from '../features/export-my-data/export-my-data.controller'
import { ExportMyDataHandler } from '../features/export-my-data/export-my-data.handler'
import { SaveVideoProgressController } from '../features/save-video-progress/save-video-progress.controller'
import { SaveVideoProgressHandler } from '../features/save-video-progress/save-video-progress.handler'
import { SetVideoFavoriteController } from '../features/set-video-favorite/set-video-favorite.controller'
import { SetVideoFavoriteHandler } from '../features/set-video-favorite/set-video-favorite.handler'
import { ListMyFavoritesController } from '../features/list-my-favorites/list-my-favorites.controller'
import { ListMyFavoritesHandler } from '../features/list-my-favorites/list-my-favorites.handler'
import { MyVideoBookmarksController } from '../features/manage-my-video-bookmarks/my-video-bookmarks.controller'
import { ListMyVideoBookmarksHandler } from '../features/manage-my-video-bookmarks/list-my-video-bookmarks.handler'
import { PutMyVideoBookmarkHandler } from '../features/manage-my-video-bookmarks/put-my-video-bookmark.handler'
import { MyVideoNoteController } from '../features/manage-my-video-note/my-video-note.controller'
import { GetMyVideoNoteHandler } from '../features/manage-my-video-note/get-my-video-note.handler'
import { PutMyVideoNoteHandler } from '../features/manage-my-video-note/put-my-video-note.handler'
import { ListMyVideoNotesController } from '../features/list-my-video-notes/list-my-video-notes.controller'
import { ListMyVideoNotesHandler } from '../features/list-my-video-notes/list-my-video-notes.handler'
import { ListMyReviewsController } from '../features/bookmark-reviews/list-my-reviews.controller'
import { ListMyReviewsHandler } from '../features/bookmark-reviews/list-my-reviews.handler'
import { ReviewMyBookmarkController } from '../features/bookmark-reviews/review-my-bookmark.controller'
import { ReviewMyBookmarkHandler } from '../features/bookmark-reviews/review-my-bookmark.handler'
import { StudyPlansController } from '../features/study-plans/study-plans.controller'
import { ListMyStudyPlansHandler } from '../features/study-plans/list-my-study-plans.handler'
import { GetMyStudyPlanMapHandler } from '../features/study-plans/get-my-study-plan-map.handler'
import { CreateMyStudyPlanHandler } from '../features/study-plans/create-my-study-plan.handler'
import { GetMyStudyPlanHandler } from '../features/study-plans/get-my-study-plan.handler'
import { UpdateMyStudyPlanHandler } from '../features/study-plans/update-my-study-plan.handler'
import { DeleteMyStudyPlanHandler } from '../features/study-plans/delete-my-study-plan.handler'
import { AddMyStudyPlanItemHandler } from '../features/study-plans/add-my-study-plan-item.handler'
import { UpdateMyStudyPlanItemHandler } from '../features/study-plans/update-my-study-plan-item.handler'
import { DeleteMyStudyPlanItemHandler } from '../features/study-plans/delete-my-study-plan-item.handler'
import { ReorderMyStudyPlanItemsHandler } from '../features/study-plans/reorder-my-study-plan-items.handler'
import { PlanTemplatesController } from '../features/plan-templates/plan-templates.controller'
import { ListPlanTemplatesHandler } from '../features/plan-templates/list-plan-templates.handler'
import { GetPlanTemplateHandler } from '../features/plan-templates/get-plan-template.handler'
import { CreatePlanTemplateHandler } from '../features/plan-templates/create-plan-template.handler'
import { UpdatePlanTemplateHandler } from '../features/plan-templates/update-plan-template.handler'
import { ReplacePlanTemplateItemsHandler } from '../features/plan-templates/replace-plan-template-items.handler'
import { DeletePlanTemplateHandler } from '../features/plan-templates/delete-plan-template.handler'
import { ReorderPlanTemplatesHandler } from '../features/plan-templates/reorder-plan-templates.handler'
import { PublishStudyPlanTemplateHandler } from '../features/plan-templates/publish-study-plan-template.handler'
import { AssignPlanTemplatesHandler } from '../features/plan-templates/assign-plan-templates.handler'
import { AddPlanTemplateToMyPlansHandler } from '../features/plan-templates/add-plan-template-to-my-plans.handler'
import { GroupScheduleController } from '../features/manage-group-schedule/group-schedule.controller'
import { CreateGroupSlotHandler } from '../features/manage-group-schedule/create-group-slot.handler'
import { UpdateGroupSlotHandler } from '../features/manage-group-schedule/update-group-slot.handler'
import { DeleteGroupSlotHandler } from '../features/manage-group-schedule/delete-group-slot.handler'
import { MoveGroupOccurrenceHandler } from '../features/manage-group-schedule/move-group-occurrence.handler'
import { SplitGroupSlotHandler } from '../features/manage-group-schedule/split-group-slot.handler'
import { CreateGroupExceptionHandler } from '../features/manage-group-schedule/create-group-exception.handler'
import { UpdateGroupExceptionHandler } from '../features/manage-group-schedule/update-group-exception.handler'
import { DeleteGroupExceptionHandler } from '../features/manage-group-schedule/delete-group-exception.handler'
import { ClubAboutController } from '../features/club-about/club-about.controller'
import { GetClubAboutHandler } from '../features/club-about/get-club-about.handler'
import { UpdateClubAboutHandler } from '../features/club-about/update-club-about.handler'
import { ClubPublicProfileController } from '../features/club-public-profile/club-public-profile.controller'
import { GetClubPublicProfileHandler } from '../features/club-public-profile/get-club-public-profile.handler'
import { UpdateClubPublicProfileHandler } from '../features/club-public-profile/update-club-public-profile.handler'
import { CreateClubLogoUploadHandler } from '../features/club-public-profile/create-club-logo-upload.handler'
import { PublicClubsController } from '../features/public-clubs/public-clubs.controller'
import { GetPublicClubHandler } from '../features/public-clubs/get-public-club.handler'
import { SearchPublicClubsHandler } from '../features/public-clubs/search-public-clubs.handler'
import { PublicPricingController } from '../features/public-pricing/public-pricing.controller'
import { GetPublicPricingHandler } from '../features/public-pricing/get-public-pricing.handler'
import { QuotePublicPricingHandler } from '../features/public-pricing/quote-public-pricing.handler'
import {
    DemoRequestsController,
    PlatformDemoRequestsController,
} from '../features/demo-requests/demo-requests.controller'
import { CreateDemoRequestHandler } from '../features/demo-requests/create-demo-request.handler'
import { ListPlatformDemoRequestsHandler } from '../features/demo-requests/list-platform-demo-requests.handler'
import { CreateLeadHandler } from '../features/leads/create-lead.handler'
import { EraseLeadHandler } from '../features/leads/erase-lead.handler'
import { GetLeadConversionReportHandler } from '../features/leads/get-lead-conversion-report.handler'
import { GetLeadHandler } from '../features/leads/get-lead.handler'
import { GetTrialLinkHandler } from '../features/leads/get-trial-link.handler'
import { LeadsController } from '../features/leads/leads.controller'
import { LinkLeadMemberHandler } from '../features/leads/link-lead-member.handler'
import { ListLeadsHandler } from '../features/leads/list-leads.handler'
import { SetLeadStatusHandler } from '../features/leads/set-lead-status.handler'
import { UpdateLeadHandler } from '../features/leads/update-lead.handler'
// Federation hub (docs/design/2026-11-26-federation-hub-mvp.md).
import { OrgRbacService } from '../domains/organizations/org-access'
import { OrgMetricsCacheService } from '../domains/organizations/org-metrics-cache.service'
import { OrgNotifierService } from '../domains/organizations/org-notifier.service'
import { MyOrganizationsController } from '../features/organizations/my-organizations.controller'
import { OrganizationsController } from '../features/organizations/organizations.controller'
import { ListMyOrganizationsHandler } from '../features/organizations/list-my-organizations.handler'
import { GetOrganizationHandler } from '../features/organizations/get-organization.handler'
import { UpdateOrganizationHandler } from '../features/organizations/update-organization.handler'
import { CreateOrganizationLogoUploadHandler } from '../features/organizations/create-organization-logo-upload.handler'
import { ListOrganizationClubsHandler } from '../features/organizations/list-organization-clubs.handler'
import { InviteClubToOrganizationHandler } from '../features/organizations/invite-club-to-organization.handler'
import { RemoveClubFromOrganizationHandler } from '../features/organizations/remove-club-from-organization.handler'
import { ListOrgMembersHandler } from '../features/organizations/list-org-members.handler'
import { AddOrgMemberHandler } from '../features/organizations/add-org-member.handler'
import { RemoveOrgMemberHandler } from '../features/organizations/remove-org-member.handler'
import { ListOrgAuditEventsHandler } from '../features/organizations/list-org-audit-events.handler'
import { CreatePlatformOrganizationHandler } from '../features/platform/create-organization.handler'
import { ListPlatformOrganizationsHandler } from '../features/platform/list-organizations.handler'
import { ClubOrganizationsController } from '../features/club-organizations/club-organizations.controller'
import { ListClubOrganizationsHandler } from '../features/club-organizations/list-club-organizations.handler'
import { AcceptOrganizationInviteHandler } from '../features/club-organizations/accept-organization-invite.handler'
import { DeclineOrganizationInviteHandler } from '../features/club-organizations/decline-organization-invite.handler'
import { UpdateOrganizationSharingHandler } from '../features/club-organizations/update-organization-sharing.handler'
import { LeaveOrganizationHandler } from '../features/club-organizations/leave-organization.handler'
import { OrgAnnouncementsController } from '../features/organizations/announcements/org-announcements.controller'
import { ListOrgAnnouncementsHandler } from '../features/organizations/announcements/list-org-announcements.handler'
import { CreateOrgAnnouncementHandler } from '../features/organizations/announcements/create-org-announcement.handler'
import { UpdateOrgAnnouncementHandler } from '../features/organizations/announcements/update-org-announcement.handler'
import { DeleteOrgAnnouncementHandler } from '../features/organizations/announcements/delete-org-announcement.handler'
import { OrgRegistryController } from '../features/organizations/registry/org-registry.controller'
import { SearchOrganizationRegistryHandler } from '../features/organizations/registry/search-organization-registry.handler'
import { GetOrganizationRegistryPersonHandler } from '../features/organizations/registry/get-organization-registry-person.handler'
import { OrgEventsController } from '../features/organizations/events/org-events.controller'
import { ListOrgEventsHandler } from '../features/organizations/events/list-org-events.handler'
import { GetOrgEventHandler } from '../features/organizations/events/get-org-event.handler'
import { CreateOrgEventHandler } from '../features/organizations/events/create-org-event.handler'
import { UpdateOrgEventHandler } from '../features/organizations/events/update-org-event.handler'
import { DeleteOrgEventHandler } from '../features/organizations/events/delete-org-event.handler'
import { ListOrgEventRegistrationsHandler } from '../features/organizations/events/list-org-event-registrations.handler'
import { OrgLadderTemplatesController } from '../features/organizations/ladder-templates/org-ladder-templates.controller'
import { ListOrgLadderTemplatesHandler } from '../features/organizations/ladder-templates/list-org-ladder-templates.handler'
import { CreateOrgLadderTemplateHandler } from '../features/organizations/ladder-templates/create-org-ladder-template.handler'
import { UpdateOrgLadderTemplateHandler } from '../features/organizations/ladder-templates/update-org-ladder-template.handler'
import { DeleteOrgLadderTemplateHandler } from '../features/organizations/ladder-templates/delete-org-ladder-template.handler'
import { CreateOrgLadderTemplateLevelHandler } from '../features/organizations/ladder-templates/create-org-ladder-template-level.handler'
import { UpdateOrgLadderTemplateLevelHandler } from '../features/organizations/ladder-templates/update-org-ladder-template-level.handler'
import { DeleteOrgLadderTemplateLevelHandler } from '../features/organizations/ladder-templates/delete-org-ladder-template-level.handler'
import { MyClubOrganizationsController } from '../features/club-organizations/consent/my-club-organizations.controller'
import { ListMyClubOrganizationsHandler } from '../features/club-organizations/consent/list-my-club-organizations.handler'
import { SetMyOrganizationConsentHandler } from '../features/club-organizations/consent/set-my-organization-consent.handler'
import { ClubOrgEventsController } from '../features/club-organizations/events/club-org-events.controller'
import { ListClubOrgEventsHandler } from '../features/club-organizations/events/list-club-org-events.handler'
import { RegisterForOrgEventHandler } from '../features/club-organizations/events/register-for-org-event.handler'
import { CancelOrgEventRegistrationHandler } from '../features/club-organizations/events/cancel-org-event-registration.handler'
import { OrgTournamentsController } from '../features/organizations/tournaments/org-tournaments.controller'
import { ClubTournamentsController } from '../features/club-organizations/tournaments/club-tournaments.controller'
import { CreateOrgTournamentHandler } from '../features/organizations/tournaments/create-org-tournament.handler'
import { GetOrgTournamentHandler } from '../features/organizations/tournaments/get-org-tournament.handler'
import { UpdateOrgTournamentHandler } from '../features/organizations/tournaments/update-org-tournament.handler'
import { SetOrgTournamentStatusHandler } from '../features/organizations/tournaments/set-org-tournament-status.handler'
import { PublishOrgTournamentResultsHandler } from '../features/organizations/tournaments/publish-org-tournament-results.handler'
import { ListTournamentDivisionsHandler } from '../features/organizations/tournaments/list-tournament-divisions.handler'
import { CreateTournamentDivisionsHandler } from '../features/organizations/tournaments/create-tournament-divisions.handler'
import { CopyTournamentDivisionsHandler } from '../features/organizations/tournaments/copy-tournament-divisions.handler'
import { UpdateTournamentDivisionHandler } from '../features/organizations/tournaments/update-tournament-division.handler'
import { DeleteTournamentDivisionHandler } from '../features/organizations/tournaments/delete-tournament-division.handler'
import { AssignTournamentMatsHandler } from '../features/organizations/tournaments/assign-tournament-mats.handler'
import { ListTournamentEntriesHandler } from '../features/organizations/tournaments/list-tournament-entries.handler'
import { RecordTournamentWeighInHandler } from '../features/organizations/tournaments/record-tournament-weigh-in.handler'
import { MoveTournamentEntryHandler } from '../features/organizations/tournaments/move-tournament-entry.handler'
import { SetTournamentEntryWithdrawnHandler } from '../features/organizations/tournaments/set-tournament-entry-withdrawn.handler'
import { DrawTournamentDivisionHandler } from '../features/organizations/tournaments/draw-tournament-division.handler'
import { GetTournamentBracketHandler } from '../features/organizations/tournaments/get-tournament-bracket.handler'
import { GetTournamentMatQueueHandler } from '../features/organizations/tournaments/get-tournament-mat-queue.handler'
import { RecordTournamentMatchResultHandler } from '../features/organizations/tournaments/record-tournament-match-result.handler'
import { UndoTournamentMatchResultHandler } from '../features/organizations/tournaments/undo-tournament-match-result.handler'
import { GetTournamentResultsHandler } from '../features/organizations/tournaments/get-tournament-results.handler'
import { GetClubTournamentHandler } from '../features/club-organizations/tournaments/get-club-tournament.handler'
import { DeclareTournamentEntryHandler } from '../features/club-organizations/tournaments/declare-tournament-entry.handler'
import { ConfirmTournamentEntryHandler } from '../features/club-organizations/tournaments/confirm-tournament-entry.handler'
import { ListClubTournamentAthletesHandler } from '../features/club-organizations/tournaments/list-club-tournament-athletes.handler'
import { GetClubTournamentBracketHandler } from '../features/club-organizations/tournaments/get-club-tournament-bracket.handler'
import { GetClubTournamentResultsHandler } from '../features/club-organizations/tournaments/get-club-tournament-results.handler'
import { ListOrgEventStudentsHandler } from '../features/club-organizations/events/list-org-event-students.handler'
import { ClubLadderTemplatesController } from '../features/club-organizations/templates/club-ladder-templates.controller'
import { ListAdoptableLadderTemplatesHandler } from '../features/club-organizations/templates/list-adoptable-ladder-templates.handler'
import { CreateRankLadderFromTemplateHandler } from '../features/manage-ranks/create-ladder-from-template.handler'
import { CreatePublicTrialRequestHandler } from '../features/public-trial-requests/create-public-trial-request.handler'
import { GetPublicTrialFormHandler } from '../features/public-trial-requests/get-public-trial-form.handler'
import { PublicTrialRequestsController } from '../features/public-trial-requests/public-trial-requests.controller'
import { ReportClientErrorController } from '../features/report-client-error/report-client-error.controller'
import { ReportClientErrorHandler } from '../features/report-client-error/report-client-error.handler'
import { WorkspaceEventsController } from '../features/manage-workspace-events/workspace-events.controller'
import { CreateWorkspaceEventHandler } from '../features/manage-workspace-events/create-workspace-event.handler'
import { UpdateWorkspaceEventHandler } from '../features/manage-workspace-events/update-workspace-event.handler'
import { DeleteWorkspaceEventHandler } from '../features/manage-workspace-events/delete-workspace-event.handler'
import { ListWorkspaceEventsHandler } from '../features/manage-workspace-events/list-workspace-events.handler'
import { AttendanceController } from '../features/attendance/attendance.controller'
import { SelfCheckInController } from '../features/self-check-in/self-check-in.controller'
import { SelfCheckInHandler } from '../features/self-check-in/self-check-in.handler'
import { SelfCheckInPreviewHandler } from '../features/self-check-in/self-check-in-preview.handler'
import { CheckInCardController } from '../features/check-in-card/check-in-card.controller'
import { GetMyCheckInCardHandler } from '../features/check-in-card/get-my-check-in-card.handler'
import { GetMemberCheckInCardHandler } from '../features/check-in-card/get-member-check-in-card.handler'
import { LookupCheckInCardHandler } from '../features/check-in-card/lookup-check-in-card.handler'
import { ListBirthdaysTodayController } from '../features/birthdays/list-birthdays-today.controller'
import { ListBirthdaysTodayHandler } from '../features/birthdays/list-birthdays-today.handler'
import { CreateAttendanceSessionHandler } from '../features/attendance/create-session.handler'
import { MarkRecordsHandler } from '../features/attendance/mark-records.handler'
import { UnmarkRecordHandler } from '../features/attendance/unmark-record.handler'
import { ChangeRecordAbonementHandler } from '../features/attendance/change-record-abonement.handler'
import { GetSessionRosterHandler } from '../features/attendance/get-roster.handler'
import { ListSessionsHandler } from '../features/attendance/list-sessions.handler'
import { DeleteSessionHandler } from '../features/attendance/delete-session.handler'
import { UpdateSessionHandler } from '../features/attendance/update-session.handler'
import { GetMyAttendanceHandler } from '../features/attendance/get-my-attendance.handler'
import { GetMemberAttendanceController } from '../features/attendance/get-member-attendance.controller'
import { GetMemberAttendanceHandler } from '../features/attendance/get-member-attendance.handler'
import { GetAttendanceOverviewHandler } from '../features/attendance/get-overview.handler'
import { GetWorkspaceScheduleController } from '../features/get-workspace-schedule/get-workspace-schedule.controller'
import { GetWorkspaceScheduleHandler } from '../features/get-workspace-schedule/get-workspace-schedule.handler'
import { GroupCoachesController } from '../features/manage-group-coaches/group-coaches.controller'
import { AddGroupCoachHandler } from '../features/manage-group-coaches/add-group-coach.handler'
import { RemoveGroupCoachHandler } from '../features/manage-group-coaches/remove-group-coach.handler'
import { VideoTimestampsController } from '../features/manage-video-timestamps/video-timestamps.controller'
import { CreateVideoTimestampHandler } from '../features/manage-video-timestamps/create-video-timestamp.handler'
import { UpdateVideoTimestampHandler } from '../features/manage-video-timestamps/update-video-timestamp.handler'
import { DeleteVideoTimestampHandler } from '../features/manage-video-timestamps/delete-video-timestamp.handler'
import { VideoSubtitlesController } from '../features/manage-video-subtitles/video-subtitles.controller'
import { CreateVideoSubtitleUploadHandler } from '../features/manage-video-subtitles/create-video-subtitle-upload.handler'
import { CreateVideoSubtitleHandler } from '../features/manage-video-subtitles/create-video-subtitle.handler'
import { DeleteVideoSubtitleHandler } from '../features/manage-video-subtitles/delete-video-subtitle.handler'
import { RejectPendingMemberController } from '../features/reject-pending-member/reject-pending-member.controller'
import { RejectPendingMemberHandler } from '../features/reject-pending-member/reject-pending-member.handler'
import { RemoveWorkspaceMemberController } from '../features/remove-workspace-member/remove-workspace-member.controller'
import { RemoveWorkspaceMemberHandler } from '../features/remove-workspace-member/remove-workspace-member.handler'
import { UpdateWorkspaceMemberAccessController } from '../features/update-workspace-member-access/update-workspace-member-access.controller'
import { UpdateWorkspaceMemberAccessHandler } from '../features/update-workspace-member-access/update-workspace-member-access.handler'
import { UpdateMemberNotesController } from '../features/update-member-notes/update-member-notes.controller'
import { UpdateMemberNotesHandler } from '../features/update-member-notes/update-member-notes.handler'
import { GetPlaylistController } from '../features/get-playlist/get-playlist.controller'
import { GetPlaylistHandler } from '../features/get-playlist/get-playlist.handler'
import { ListPlaylistsController } from '../features/get-playlists/list-playlists.controller'
import { ListPlaylistsHandler } from '../features/get-playlists/list-playlists.handler'
import { RefreshTokenController } from '../features/refresh-token/refresh-token.controller'
import { RefreshTokenHandler } from '../features/refresh-token/refresh-token.handler'
import { SignOutController } from '../features/sign-out/sign-out.controller'
import { SignOutHandler } from '../features/sign-out/sign-out.handler'
import { SignOutEverywhereController } from '../features/sign-out-everywhere/sign-out-everywhere.controller'
import { SignOutEverywhereHandler } from '../features/sign-out-everywhere/sign-out-everywhere.handler'
import { ResendCodeController } from '../features/resend-code/resend-code.controller'
import { ResendCodeHandler } from '../features/resend-code/resend-code.handler'
import { SendAuthCodeController } from '../features/send-auth-code/send-auth-code.controller'
import { SendAuthCodeHandler } from '../features/send-auth-code/send-auth-code.handler'
import { SendEmailNotificationProcessor } from '../features/send-email-notification/send-email-notification.processor'
import { MailHealthService } from '../domains/notifications/services/mail-health.service'
import {
    ClubThrottlerGuard,
    throttleErrorMessage,
} from '../shared/guards/club-throttler.guard'
import { SendNotificationHandler } from '../features/send-notification/send-notification.handler'
import { SendNotificationListener } from '../features/send-notification/send-notification.listener'
import { SignInController } from '../features/sign-in/sign-in.controller'
import { SignInHandler } from '../features/sign-in/sign-in.handler'
import { UpdatePlaylistController } from '../features/update-playlist/update-playlist.controller'
import { UpdatePlaylistHandler } from '../features/update-playlist/update-playlist.handler'
import { CourseAudienceController } from '../features/manage-course-audience/course-audience.controller'
import { GetCourseAudienceHandler } from '../features/manage-course-audience/get-course-audience.handler'
import { UpdateCourseAudienceHandler } from '../features/manage-course-audience/update-course-audience.handler'
import { CompleteVideoUploadController } from '../features/complete-video-upload/complete-video-upload.controller'
import { CompleteVideoUploadHandler } from '../features/complete-video-upload/complete-video-upload.handler'
import { AbortVideoUploadController } from '../features/abort-video-upload/abort-video-upload.controller'
import { AbortVideoUploadHandler } from '../features/abort-video-upload/abort-video-upload.handler'
import { CreateVideoUploadController } from '../features/create-video-upload/create-video-upload.controller'
import { CreateVideoUploadHandler } from '../features/create-video-upload/create-video-upload.handler'
import { CreateVideoThumbnailUploadController } from '../features/create-video-thumbnail-upload/create-video-thumbnail-upload.controller'
import { CreateVideoThumbnailUploadHandler } from '../features/create-video-thumbnail-upload/create-video-thumbnail-upload.handler'
import { CreateCategoryController } from '../features/create-category/create-category.controller'
import { CreateCategoryHandler } from '../features/create-category/create-category.handler'
import { CreateTagController } from '../features/create-tag/create-tag.controller'
import { CreateTagHandler } from '../features/create-tag/create-tag.handler'
import { DeleteVideoController } from '../features/delete-video/delete-video.controller'
import { DeleteVideoHandler } from '../features/delete-video/delete-video.handler'
import { DeleteCategoryController } from '../features/delete-category/delete-category.controller'
import { DeleteCategoryHandler } from '../features/delete-category/delete-category.handler'
import { DeleteTagController } from '../features/delete-tag/delete-tag.controller'
import { DeleteTagHandler } from '../features/delete-tag/delete-tag.handler'
import { GetVideoManifestController } from '../features/get-video-manifest/get-video-manifest.controller'
import { GetVideoPlaybackController } from '../features/get-video-playback/get-video-playback.controller'
import { GetVideoPlaybackHandler } from '../features/get-video-playback/get-video-playback.handler'
import { GetOfflineManifestController } from '../features/get-offline-manifest/get-offline-manifest.controller'
import { GetOfflineManifestHandler } from '../features/get-offline-manifest/get-offline-manifest.handler'
import { GetOfflineDownloadController } from '../features/get-offline-download/get-offline-download.controller'
import { GetOfflineDownloadHandler } from '../features/get-offline-download/get-offline-download.handler'
import { GetWebPlaybackController } from '../features/get-web-playback/get-web-playback.controller'
import { GetWebPlaybackHandler } from '../features/get-web-playback/get-web-playback.handler'
import { GetVideoController } from '../features/get-video/get-video.controller'
import { GetVideoHandler } from '../features/get-video/get-video.handler'
import { GetWorkspaceVideoController } from '../features/get-video/get-workspace-video.controller'
import { GetWorkspaceVideoHandler } from '../features/get-video/get-workspace-video.handler'
import { SearchVideosController } from '../features/search-videos/search-videos.controller'
import { SearchVideosHandler } from '../features/search-videos/search-videos.handler'
import { AskClubVideosController } from '../features/ask-club-videos/ask-club-videos.controller'
import {
    AcceptClubVideoAnswersNoticeHandler,
    AskClubVideosHandler,
    GetClubVideoAnswersStateHandler,
} from '../features/ask-club-videos/ask-club-videos.handler'
import { TechniquesController } from '../features/techniques/techniques.controller'
import { ListTechniquesHandler } from '../features/techniques/list-techniques.handler'
import { GetTechniqueHandler } from '../features/techniques/get-technique.handler'
import { VideoTextController } from '../features/video-text/video-text.controller'
import { GetSubtitleCuesHandler } from '../features/video-text/get-subtitle-cues.handler'
import { GetVideoTextStatusHandler } from '../features/video-text/get-video-text-status.handler'
import { RegenerateVideoTextHandler } from '../features/video-text/regenerate-video-text.handler'
import { MyVideoReviewsController } from '../features/video-reviews/my-video-reviews.controller'
import { VideoReviewsController } from '../features/video-reviews/video-reviews.controller'
import { ReviewClipManifestController } from '../features/video-reviews/review-clip-manifest.controller'
import { CreateMyVideoReviewHandler } from '../features/video-reviews/create-my-video-review.handler'
import { CompleteMyVideoReviewUploadHandler } from '../features/video-reviews/complete-my-video-review-upload.handler'
import { ListMyVideoReviewsHandler } from '../features/video-reviews/list-my-video-reviews.handler'
import { DeleteMyVideoReviewHandler } from '../features/video-reviews/delete-my-video-review.handler'
import { ListClubVideoReviewsHandler } from '../features/video-reviews/list-club-video-reviews.handler'
import { GetVideoReviewHandler } from '../features/video-reviews/get-video-review.handler'
import { GetVideoReviewPlaybackHandler } from '../features/video-reviews/get-video-review-playback.handler'
import { SetVideoReviewStatusHandler } from '../features/video-reviews/set-video-review-status.handler'
import {
    AddVideoReviewCommentHandler,
    DeleteVideoReviewCommentHandler,
    UpdateVideoReviewCommentHandler,
} from '../features/video-reviews/video-review-comment.handler'
import { MyReviewClipsController } from '../features/video-reviews/my-review-clips.controller'
import { CreateMyReviewClipHandler } from '../features/video-reviews/create-my-review-clip.handler'
import { CompleteMyReviewClipUploadHandler } from '../features/video-reviews/complete-my-review-clip-upload.handler'
import { ListMyReviewClipsHandler } from '../features/video-reviews/list-my-review-clips.handler'
import {
    GetMyReviewClipHandler,
    GetMyReviewClipPlaybackHandler,
} from '../features/video-reviews/get-my-review-clip.handler'
import { DeleteMyReviewClipHandler } from '../features/video-reviews/delete-my-review-clip.handler'
import {
    AddMyReviewNoteHandler,
    AddMyReviewNoteToJournalHandler,
    DeleteMyReviewNoteHandler,
    UpdateMyReviewNoteHandler,
} from '../features/video-reviews/my-review-note.handler'
import { ListCategoriesController } from '../features/list-categories/list-categories.controller'
import { ListCategoriesHandler } from '../features/list-categories/list-categories.handler'
import { ListTagsController } from '../features/list-tags/list-tags.controller'
import { ListTagsHandler } from '../features/list-tags/list-tags.handler'
import { ListVideosController } from '../features/list-videos/list-videos.controller'
import { ListVideosHandler } from '../features/list-videos/list-videos.handler'
import { UpdateCategoryController } from '../features/update-category/update-category.controller'
import { UpdateCategoryHandler } from '../features/update-category/update-category.handler'
import { UpdateTagController } from '../features/update-tag/update-tag.controller'
import { UpdateTagHandler } from '../features/update-tag/update-tag.handler'
import { UpdateVideoController } from '../features/update-video/update-video.controller'
import { UpdateVideoHandler } from '../features/update-video/update-video.handler'
import { BulkUpdateVideosController } from '../features/bulk-update-videos/bulk-update-videos.controller'
import { BulkUpdateVideosHandler } from '../features/bulk-update-videos/bulk-update-videos.handler'
import { FilesModule } from '../infrastructure/files/files.module'
import { PrismaModule } from '../infrastructure/prisma'
import { GeocodingService } from '../shared/services/geocoding.service'
import { RbacService } from '../shared/services/rbac.service'
import { QueueModule } from '../infrastructure/queue/queue.module'
import { RedisModule } from '../infrastructure/redis/redis.module'
import { REDIS_CLIENT } from '../infrastructure/redis/redis.constants'
import { RedisThrottlerStorage } from '../infrastructure/redis/redis-throttler.storage'
import { LoggingInterceptor } from '../shared/interceptors/logging.interceptor'
import {
    CreateAiTokenHandler,
    ListAiTokensHandler,
    RevokeAiTokenHandler,
} from '../features/ai-tokens/ai-tokens.handler'
import { AiTokensController } from '../features/ai-tokens/ai-tokens.controller'
import { McpController } from '../features/mcp/mcp.controller'
import { McpServerService } from '../features/mcp/mcp-server.service'
import { AiChatController } from '../features/ai-chat/ai-chat.controller'
import {
    AcceptAiChatWarningHandler,
    AskAiChatHandler,
    DeleteAiChatConversationHandler,
    GetAiChatConversationHandler,
    GetAiChatStateHandler,
    ListAiChatConversationsHandler,
} from '../features/ai-chat/ai-chat.handler'
import { AiChatService } from '../features/ai-chat/ai-chat.service'
import { LlmChatClient } from '../domains/ai-assistant/llm-chat.client'
const coreModules: ModuleMetadata['imports'] = [
    FeaturesModule.forRoot({}),
    EventEmitterModule.forRoot(),
    PrismaModule.forRoot({
        url: environment.databaseUrl,
        poolMax: environment.databasePoolMax,
    }),
    FilesModule.forRoot({
        ...environment.s3Storage,
    }),
    QueueModule.forRoot({
        host: environment.redis.host,
        port: environment.redis.port,
        password: environment.redis.password,
        db: environment.redis.db,
    }),
    RedisModule.forRoot({
        host: environment.redis.host,
        port: environment.redis.port,
        password: environment.redis.password,
        db: environment.redis.db,
    }),
    JwtModule.register({ global: true }),
    MailerModule.forRoot({
        defaults: {
            from: environment.notifications.defaults.from,
        },
        transport: environment.notifications.transport,
        // The `email` BullMQ queue owns retries (EMAIL_JOB_OPTS backoff); the
        // mailer's own retry loop (on by default since v4) would multiply them.
        retry: false,
    }),
    EmailTemplatesModule.forRoot({}),
    NotificationsModule,
    ThrottlerModule.forRoot({
        // Shown to the person who hit a limit (the join-by-code screen, sign-in);
        // the join route gets its own text, see throttleErrorMessage.
        errorMessage: throttleErrorMessage,
        // Keep the names `short` and `default`: per-route @Throttle overrides
        // (join, sign-in) are keyed on them.
        throttlers: environment.production
            ? [
                  // Per person once signed in, per IP before (ClubThrottlerGuard).
                  // The IP bucket still has to fit a whole gym on one Wi-Fi —
                  // twenty phones refreshing tokens at the start of class.
                  { name: 'short', ttl: 1_000, limit: 20 },
                  { name: 'default', ttl: 60_000, limit: 600 },
              ]
            : [
                  // Dev: React StrictMode + Turbopack HMR fan out a lot
                  // of concurrent requests on every page mount, which
                  // trips a 5/sec limit constantly. Keep a generous
                  // ceiling here so it still catches runaway loops.
                  { name: 'short', ttl: 1_000, limit: 200 },
                  { name: 'default', ttl: 60_000, limit: 5_000 },
              ],
    }),
    BullModule.registerQueue({ name: 'video-transcode' }),
    BullModule.registerQueue({ name: PLATFORM_AUTOPAY_QUEUE }),
    BullModule.registerQueue({ name: MEMBER_AUTOPAY_QUEUE }),
    BullModule.registerQueue({ name: CLUB_IMPORT_QUEUE }),
    BullModule.registerQueue({ name: ANALYTICS_REFRESH_QUEUE }),
    SchedulerModule,
]

const controllers: ModuleMetadata['controllers'] = [
    SignInController,
    SendAuthCodeController,
    ResendCodeController,
    RefreshTokenController,
    SignOutController,
    SignOutEverywhereController,
    GetMyWorkspacesController,
    JoinWorkspaceController,
    MyJoinRequestsController,
    MyAgendaController,
    MyMembershipsController,
    MyInvitationsController,
    WorkspaceInvitationsController,
    WorkspaceInviteController,
    PlatformController,
    PlatformOnboardingHelpController,
    PlatformDemoRequestsController,
    PlatformDemoClubController,
    PlatformMfaController,
    CreateVideoUploadController,
    CreateVideoThumbnailUploadController,
    CreateTagController,
    CreateCategoryController,
    CompleteVideoUploadController,
    AbortVideoUploadController,
    GetVideoController,
    // Before GetWorkspaceVideoController: `videos/search` must not match `videos/:videoId`.
    SearchVideosController,
    AskClubVideosController,
    TechniquesController,
    VideoTextController,
    GetWorkspaceVideoController,
    MyVideoReviewsController,
    VideoReviewsController,
    ReviewClipManifestController,
    MyReviewClipsController,
    GetVideoPlaybackController,
    GetOfflineManifestController,
    GetOfflineDownloadController,
    GetWebPlaybackController,
    GetVideoManifestController,
    ListVideosController,
    DeleteVideoController,
    UpdateVideoController,
    BulkUpdateVideosController,
    ListTagsController,
    ListCategoriesController,
    UpdateTagController,
    UpdateCategoryController,
    DeleteTagController,
    DeleteCategoryController,
    CreatePlaylistController,
    CreatePlaylistThumbnailUploadController,
    ListPlaylistsController,
    GetPlaylistController,
    UpdatePlaylistController,
    CourseAudienceController,
    DeletePlaylistController,
    AttachVideosToPlaylistController,
    DetachVideoFromPlaylistController,
    MovePlaylistVideoController,
    UpdatePlaylistVideoController,
    CreatePlaylistChapterController,
    UpdatePlaylistChapterController,
    MovePlaylistChapterController,
    DeletePlaylistChapterController,
    AddWorkspaceMemberController,
    AddWorkspaceDependentController,
    MyDependentsController,
    InviteWorkspaceMemberController,
    ClubImportController,
    ListWorkspaceMembersController,
    ListPendingUsersController,
    GetMyWorkspaceMembershipController,
    GetMemberProgressController,
    GetMemberAttendanceController,
    GetMyGroupsController,
    ListGymsController,
    CreateGymController,
    UpdateGymController,
    DeleteGymController,
    ListGroupsController,
    CreateGroupController,
    UpdateGroupController,
    DeleteGroupController,
    AddGroupMemberController,
    RemoveGroupMemberController,
    SyncGroupMembersController,
    ListRolesController,
    UpdateMemberRoleController,
    UpdateMemberProfileController,
    GetWorkspaceSettingsController,
    UpdateWorkspaceSettingsController,
    RemoveWorkspaceMemberController,
    RejectPendingMemberController,
    UpdateWorkspaceMemberAccessController,
    UpdateMemberNotesController,
    FirebaseDevicesController,
    WebPushSubscriptionsController,
    NotificationsInboxController,
    NotificationPreferencesController,
    DeleteAccountController,
    MyConsentController,
    ExportMyDataController,
    SaveVideoProgressController,
    SetVideoFavoriteController,
    ListMyFavoritesController,
    MyVideoBookmarksController,
    MyVideoNoteController,
    ListMyVideoNotesController,
    ListMyReviewsController,
    ReviewMyBookmarkController,
    StudyPlansController,
    PlanTemplatesController,
    VideoTimestampsController,
    VideoSubtitlesController,
    GroupScheduleController,
    WorkspaceEventsController,
    ClubAboutController,
    ClubPublicProfileController,
    PublicClubsController,
    PublicPricingController,
    DemoRequestsController,
    ReportClientErrorController,
    AttendanceController,
    SelfCheckInController,
    CheckInCardController,
    ListBirthdaysTodayController,
    DropInsController,
    ClassBookingsController,
    EventRegistrationsController,
    ClassOccurrencesController,
    ClassSubstitutionsController,
    PersonalTrainingsController,
    GetWorkspaceScheduleController,
    GroupCoachesController,
    HealthController,
    ListAuditEventsController,
    GetWorkspaceStatsController,
    PlansController,
    ListRenewalCandidatesController,
    AwaitingPaymentController,
    ExportController,
    MemberSubscriptionsController,
    GetMySubscriptionController,
    GetMyRanksController,
    GetMyAchievementsController,
    GetMemberAchievementsController,
    TrainingJournalController,
    AchievementsController,
    DirectionsController,
    DirectionManagersController,
    LeaderboardController,
    RanksController,
    MemberRanksController,
    AtRiskMembersController,
    ClubMessagesController,
    MyClubMessagesController,
    PublicUnsubscribeController,
    ClubAnalyticsController,
    AnnouncementsController,
    GetMeController,
    UpdateMeController,
    FileContentReportController,
    RankReadinessController,
    RankGradingsController,
    GetMyRankProgressController,
    MyAutopaysController,
    MemberAutopaysController,
    MyFreezeRequestsController,
    FreezeRequestsController,
    MyPurchaseRequestsController,
    PurchaseRequestsController,
    WorkspaceBillingController,
    WorkspaceLegalController,
    PublicLegalController,
    WorkspaceOnboardingHelpController,
    GetWorkspaceOnboardingController,
    SelfServeController,
    PaymentSettingsController,
    PaymentsController,
    PaymentJournalController,
    RequestsController,
    RefundsController,
    BankStatementsController,
    DiscountsController,
    SaleDiscountsController,
    CoachPayrollController,
    LeadsController,
    // Federation hub. `orgs/mine` before `orgs/:organizationId`.
    MyOrganizationsController,
    OrganizationsController,
    ClubOrganizationsController,
    OrgAnnouncementsController,
    OrgRegistryController,
    OrgEventsController,
    OrgLadderTemplatesController,
    MyClubOrganizationsController,
    ClubOrgEventsController,
    ClubLadderTemplatesController,
    OrgTournamentsController,
    ClubTournamentsController,
    PublicTrialRequestsController,
    MyPaymentsController,
    PaymentWebhooksController,
    // ИИ-ассистент (docs/mcp.md): tokens in the admin, the MCP endpoint.
    AiTokensController,
    McpController,
    AiChatController,
]

const handlers: ModuleMetadata['providers'] = [
    SignInHandler,
    SendAuthCodeHandler,
    ResendCodeHandler,
    SendNotificationHandler,
    RefreshTokenHandler,
    SignOutHandler,
    SignOutEverywhereHandler,
    GetMyWorkspacesHandler,
    JoinWorkspaceHandler,
    ListMyJoinRequestsHandler,
    GetMyAgendaHandler,
    LeaveWorkspaceHandler,
    UpdateMembershipNotificationsHandler,
    ListMyInvitationsHandler,
    AcceptWorkspaceInvitationHandler,
    DeclineWorkspaceInvitationHandler,
    ListWorkspaceInvitationsHandler,
    RevokeWorkspaceInvitationHandler,
    GetWorkspaceInviteHandler,
    RotateWorkspaceJoinCodeHandler,
    ListPlatformWorkspacesHandler,
    CreatePlatformWorkspaceHandler,
    GetPlatformOverviewHandler,
    GetPlatformDemoClubHandler,
    ResetPlatformDemoClubHandler,
    GetPlatformMfaHandler,
    StartPlatformMfaEnrollmentHandler,
    ConfirmPlatformMfaEnrollmentHandler,
    UpdatePlatformWorkspaceHandler,
    ListPlatformAuditHandler,
    CreateVideoUploadHandler,
    CreateVideoThumbnailUploadHandler,
    CreateTagHandler,
    CreateCategoryHandler,
    CompleteVideoUploadHandler,
    AbortVideoUploadHandler,
    GetVideoHandler,
    GetWorkspaceVideoHandler,
    SearchVideosHandler,
    GetClubVideoAnswersStateHandler,
    AcceptClubVideoAnswersNoticeHandler,
    AskClubVideosHandler,
    ListTechniquesHandler,
    GetTechniqueHandler,
    GetVideoTextStatusHandler,
    RegenerateVideoTextHandler,
    GetSubtitleCuesHandler,
    CreateMyVideoReviewHandler,
    CompleteMyVideoReviewUploadHandler,
    ListMyVideoReviewsHandler,
    DeleteMyVideoReviewHandler,
    ListClubVideoReviewsHandler,
    GetVideoReviewHandler,
    GetVideoReviewPlaybackHandler,
    SetVideoReviewStatusHandler,
    AddVideoReviewCommentHandler,
    UpdateVideoReviewCommentHandler,
    DeleteVideoReviewCommentHandler,
    CreateMyReviewClipHandler,
    CompleteMyReviewClipUploadHandler,
    ListMyReviewClipsHandler,
    GetMyReviewClipHandler,
    GetMyReviewClipPlaybackHandler,
    DeleteMyReviewClipHandler,
    AddMyReviewNoteHandler,
    UpdateMyReviewNoteHandler,
    DeleteMyReviewNoteHandler,
    AddMyReviewNoteToJournalHandler,
    GetVideoPlaybackHandler,
    GetOfflineManifestHandler,
    GetOfflineDownloadHandler,
    GetWebPlaybackHandler,
    ListVideosHandler,
    DeleteVideoHandler,
    UpdateVideoHandler,
    BulkUpdateVideosHandler,
    ListTagsHandler,
    ListCategoriesHandler,
    UpdateTagHandler,
    UpdateCategoryHandler,
    DeleteTagHandler,
    DeleteCategoryHandler,
    CreatePlaylistHandler,
    CreatePlaylistThumbnailUploadHandler,
    UpdatePlaylistHandler,
    GetCourseAudienceHandler,
    UpdateCourseAudienceHandler,
    DeletePlaylistHandler,
    AttachVideosToPlaylistHandler,
    DetachVideoFromPlaylistHandler,
    MovePlaylistVideoHandler,
    UpdatePlaylistVideoHandler,
    CreatePlaylistChapterHandler,
    UpdatePlaylistChapterHandler,
    MovePlaylistChapterHandler,
    DeletePlaylistChapterHandler,
    ListPlaylistsHandler,
    GetPlaylistHandler,
    AddWorkspaceMemberHandler,
    AddWorkspaceDependentHandler,
    ListMyDependentsHandler,
    AddMyDependentHandler,
    ConfirmMyDependentHandler,
    UpdateMyDependentHandler,
    UnlinkMyDependentHandler,
    DeleteMyDependentHandler,
    InviteWorkspaceMemberHandler,
    UploadClubImportHandler,
    GetClubImportHandler,
    GetClubImportTemplateHandler,
    ListClubImportRowsHandler,
    PreviewClubImportHandler,
    ApplyClubImportHandler,
    ListWorkspaceMembersHandler,
    ListPendingUsersHandler,
    GetMyWorkspaceMembershipHandler,
    GetMemberProgressHandler,
    GetMyGroupsHandler,
    ListGymsHandler,
    CreateGymHandler,
    UpdateGymHandler,
    DeleteGymHandler,
    ListGroupsHandler,
    GetGroupHandler,
    ListGroupMembersHandler,
    CreateGroupHandler,
    UpdateGroupHandler,
    DeleteGroupHandler,
    AddGroupMemberHandler,
    RemoveGroupMemberHandler,
    SyncGroupMembersHandler,
    ListRolesHandler,
    UpdateMemberRoleHandler,
    UpdateMemberProfileHandler,
    GetWorkspaceSettingsHandler,
    UpdateWorkspaceSettingsHandler,
    RegisterFirebaseDeviceHandler,
    UnregisterFirebaseDeviceHandler,
    SubscribeWebPushHandler,
    UnsubscribeWebPushHandler,
    GetWebPushConfigHandler,
    GetMyNotificationsHandler,
    MarkNotificationsSeenHandler,
    GetNotificationPreferencesHandler,
    UpdateNotificationPreferencesHandler,
    DeleteAccountHandler,
    GetMyConsentHandler,
    AcceptMyConsentHandler,
    ExportMyDataHandler,
    SaveVideoProgressHandler,
    SetVideoFavoriteHandler,
    ListMyFavoritesHandler,
    ListMyVideoBookmarksHandler,
    PutMyVideoBookmarkHandler,
    GetMyVideoNoteHandler,
    PutMyVideoNoteHandler,
    ListMyVideoNotesHandler,
    ListMyReviewsHandler,
    ReviewMyBookmarkHandler,
    ListMyStudyPlansHandler,
    GetMyStudyPlanMapHandler,
    CreateMyStudyPlanHandler,
    GetMyStudyPlanHandler,
    UpdateMyStudyPlanHandler,
    DeleteMyStudyPlanHandler,
    AddMyStudyPlanItemHandler,
    UpdateMyStudyPlanItemHandler,
    DeleteMyStudyPlanItemHandler,
    ReorderMyStudyPlanItemsHandler,
    ListPlanTemplatesHandler,
    GetPlanTemplateHandler,
    CreatePlanTemplateHandler,
    UpdatePlanTemplateHandler,
    ReplacePlanTemplateItemsHandler,
    DeletePlanTemplateHandler,
    ReorderPlanTemplatesHandler,
    PublishStudyPlanTemplateHandler,
    AssignPlanTemplatesHandler,
    AddPlanTemplateToMyPlansHandler,
    CreateVideoTimestampHandler,
    UpdateVideoTimestampHandler,
    DeleteVideoTimestampHandler,
    CreateVideoSubtitleUploadHandler,
    CreateVideoSubtitleHandler,
    DeleteVideoSubtitleHandler,
    CreateGroupSlotHandler,
    UpdateGroupSlotHandler,
    DeleteGroupSlotHandler,
    MoveGroupOccurrenceHandler,
    SplitGroupSlotHandler,
    CreateGroupExceptionHandler,
    UpdateGroupExceptionHandler,
    DeleteGroupExceptionHandler,
    CreateWorkspaceEventHandler,
    UpdateWorkspaceEventHandler,
    DeleteWorkspaceEventHandler,
    ListWorkspaceEventsHandler,
    GetClubAboutHandler,
    UpdateClubAboutHandler,
    GetClubPublicProfileHandler,
    UpdateClubPublicProfileHandler,
    CreateClubLogoUploadHandler,
    GetPublicClubHandler,
    SearchPublicClubsHandler,
    GetPublicPricingHandler,
    QuotePublicPricingHandler,
    CreateDemoRequestHandler,
    ListPlatformDemoRequestsHandler,
    ReportClientErrorHandler,
    CreateAttendanceSessionHandler,
    MarkRecordsHandler,
    SelfCheckInHandler,
    SelfCheckInPreviewHandler,
    GetMyCheckInCardHandler,
    GetMemberCheckInCardHandler,
    LookupCheckInCardHandler,
    ListBirthdaysTodayHandler,
    ChangeRecordAbonementHandler,
    CreateDropInHandler,
    CancelDropInHandler,
    GetMyDropInsHandler,
    BookClassHandler,
    CancelClassBookingHandler,
    GetMyClassBookingsHandler,
    GetClassOccurrenceHandler,
    AddClassBookingHandler,
    RemoveClassBookingHandler,
    SetClassCapacityHandler,
    RegisterForEventHandler,
    CancelEventRegistrationHandler,
    ListEventRegistrationsHandler,
    MarkEventRegistrationPaidHandler,
    UnmarkEventRegistrationPaidHandler,
    PayEventRegistrationOnlineHandler,
    CreateClassSubstitutionHandler,
    ApproveClassSubstitutionHandler,
    DeclineClassSubstitutionHandler,
    CancelClassSubstitutionHandler,
    ListClassSubstitutionsHandler,
    ListSubstituteCandidatesHandler,
    AcceptPersonalTrainingHandler,
    CancelPersonalTrainingHandler,
    DeclinePersonalTrainingHandler,
    GetPersonalTrainingHandler,
    GetPersonalTrainingFormHandler,
    ListPersonalTrainingsHandler,
    ProposePersonalTrainingTimeHandler,
    RequestPersonalTrainingHandler,
    SetPersonalTrainingOfferHandler,
    GetAttendanceSessionHandler,
    UnmarkRecordHandler,
    GetSessionRosterHandler,
    ListSessionsHandler,
    DeleteSessionHandler,
    GetMyAttendanceHandler,
    GetMemberAttendanceHandler,
    UpdateSessionHandler,
    GetAttendanceOverviewHandler,
    GetWorkspaceScheduleHandler,
    AddGroupCoachHandler,
    RemoveGroupCoachHandler,
    RemoveWorkspaceMemberHandler,
    RejectPendingMemberHandler,
    UpdateWorkspaceMemberAccessHandler,
    UpdateMemberNotesHandler,
    ListAuditEventsHandler,
    GetWorkspaceStatsHandler,
    CreatePlanHandler,
    ListPlansHandler,
    GetPlanHandler,
    ListRenewalCandidatesHandler,
    UpdatePlanHandler,
    DeletePlanHandler,
    AssignSubscriptionHandler,
    ListMemberSubscriptionsHandler,
    CancelSubscriptionHandler,
    FreezeSubscriptionHandler,
    MarkSubscriptionPaidHandler,
    UnmarkSubscriptionPaidHandler,
    ListAwaitingPaymentHandler,
    EndSubscriptionFreezeHandler,
    GetMySubscriptionHandler,
    GetMyRanksHandler,
    GetMyAchievementsHandler,
    GetMemberAchievementsHandler,
    ListJournalHandler,
    CreateJournalEntryHandler,
    DeleteJournalEntryHandler,
    UpdateJournalEntryHandler,
    SetJournalFocusHandler,
    ClearJournalFocusHandler,
    GetJournalFocusHandler,
    CheckJournalFocusHandler,
    GetJournalSummaryHandler,
    ListAchievementsHandler,
    CreateAchievementHandler,
    UpdateAchievementHandler,
    DeleteAchievementHandler,
    SeedDefaultAchievementsHandler,
    ReorderAchievementsHandler,
    ListDirectionsHandler,
    CreateDirectionHandler,
    UpdateDirectionHandler,
    DeleteDirectionHandler,
    ListDirectionManagersHandler,
    AssignDirectionManagerHandler,
    RemoveDirectionManagerHandler,
    AchievementNotifierService,
    ClassPackNotifierService,
    CheckInFollowUpService,
    LeaderboardCacheService,
    GetAttendanceLeaderboardHandler,
    SetLeaderboardVisibilityHandler,
    CreateLadderHandler,
    ListLaddersHandler,
    UpdateLadderHandler,
    DeleteLadderHandler,
    CreateLevelHandler,
    UpdateLevelHandler,
    DeleteLevelHandler,
    PromoteMemberHandler,
    GetMemberRanksHandler,
    CallListCacheService,
    ListAtRiskMembersHandler,
    LogAtRiskContactHandler,
    PreviewClubMessageHandler,
    SendClubMessageHandler,
    ListClubMessagesHandler,
    GetClubMessageHandler,
    ListClubMessageRecipientsHandler,
    CancelClubMessageHandler,
    ListMyClubMessagesHandler,
    GetMyClubMessageHandler,
    MarkClubMessageReadHandler,
    UnsubscribeClubMessagesHandler,
    GetCohortRetentionHandler,
    GetScheduleOccupancyHandler,
    GetCoachAnalyticsHandler,
    GetRevenueForecastHandler,
    RefreshAnalyticsHandler,
    GetRankReadinessHandler,
    CreateRankGradingHandler,
    ListRankGradingsHandler,
    GetRankGradingHandler,
    UpdateRankGradingHandler,
    DeleteRankGradingHandler,
    AddRankGradingCandidatesHandler,
    UpdateRankGradingCandidateHandler,
    RemoveRankGradingCandidateHandler,
    RecordRankGradingResultsHandler,
    GetMyRankProgressHandler,
    ListMyAutopaysHandler,
    CancelMyAutopayHandler,
    AcceptMyAutopayTermsHandler,
    ListMemberAutopaysHandler,
    CancelMemberAutopayHandler,
    RequestSubscriptionFreezeHandler,
    CancelSubscriptionFreezeRequestHandler,
    ListPendingFreezeRequestsHandler,
    ApproveSubscriptionFreezeRequestHandler,
    DeclineSubscriptionFreezeRequestHandler,
    GetMyPurchaseRequestOptionsHandler,
    RequestSubscriptionPurchaseHandler,
    CancelSubscriptionPurchaseRequestHandler,
    ListPendingPurchaseRequestsHandler,
    ApproveSubscriptionPurchaseRequestHandler,
    DeclineSubscriptionPurchaseRequestHandler,
    CreateAnnouncementHandler,
    ListAnnouncementsHandler,
    UpdateAnnouncementHandler,
    DeleteAnnouncementHandler,
    GetAnnouncementFeedHandler,
    GetMeHandler,
    UpdateMeHandler,
    FileContentReportHandler,
    GetPlatformWorkspaceBillingHandler,
    UpdatePlatformWorkspaceBillingHandler,
    UpdatePlatformWorkspaceModuleHandler,
    SetPlatformWorkspaceFeatureHandler,
    LockPlatformWorkspaceFeatureHandler,
    UnlockPlatformWorkspaceFeatureHandler,
    PreviewPlatformWorkspacePromoHandler,
    ApplyPlatformWorkspacePromoHandler,
    GetWorkspaceBillingHandler,
    GetWorkspaceOnboardingHandler,
    GetSelfServeConfigHandler,
    CreateSelfServeWorkspaceHandler,
    VideoReadyProcessor,
    GetPaymentSettingsHandler,
    UpdatePaymentSettingsHandler,
    DeletePaymentSettingsHandler,
    CheckPaymentConnectionHandler,
    ListPaymentJournalHandler,
    GetPaymentJournalEntryHandler,
    ListOpenRequestsHandler,
    CreateRefundHandler,
    DeleteRefundHandler,
    PreviewBankStatementHandler,
    ConfirmBankStatementHandler,
    ListDiscountsHandler,
    CreateDiscountHandler,
    UpdateDiscountHandler,
    DeleteDiscountHandler,
    ListSaleDiscountsHandler,
    GetPayrollMonthHandler,
    ListPayrollClassesHandler,
    ListCoachRatesHandler,
    SetCoachRateHandler,
    AddPayrollAdjustmentHandler,
    DeletePayrollAdjustmentHandler,
    ClosePayrollMonthHandler,
    ReopenPayrollMonthHandler,
    GetMyPayrollHandler,
    ListLeadsHandler,
    GetLeadHandler,
    CreateLeadHandler,
    UpdateLeadHandler,
    SetLeadStatusHandler,
    LinkLeadMemberHandler,
    EraseLeadHandler,
    GetLeadConversionReportHandler,
    // Federation hub (docs/design/2026-11-26-federation-hub-mvp.md).
    OrgMetricsCacheService,
    OrgNotifierService,
    ListMyOrganizationsHandler,
    GetOrganizationHandler,
    UpdateOrganizationHandler,
    CreateOrganizationLogoUploadHandler,
    ListOrganizationClubsHandler,
    InviteClubToOrganizationHandler,
    RemoveClubFromOrganizationHandler,
    ListOrgMembersHandler,
    AddOrgMemberHandler,
    RemoveOrgMemberHandler,
    ListOrgAuditEventsHandler,
    CreatePlatformOrganizationHandler,
    ListPlatformOrganizationsHandler,
    ListClubOrganizationsHandler,
    AcceptOrganizationInviteHandler,
    DeclineOrganizationInviteHandler,
    UpdateOrganizationSharingHandler,
    LeaveOrganizationHandler,
    ListOrgAnnouncementsHandler,
    CreateOrgAnnouncementHandler,
    UpdateOrgAnnouncementHandler,
    DeleteOrgAnnouncementHandler,
    SearchOrganizationRegistryHandler,
    GetOrganizationRegistryPersonHandler,
    ListOrgEventsHandler,
    GetOrgEventHandler,
    CreateOrgEventHandler,
    UpdateOrgEventHandler,
    DeleteOrgEventHandler,
    ListOrgEventRegistrationsHandler,
    ListOrgLadderTemplatesHandler,
    CreateOrgLadderTemplateHandler,
    UpdateOrgLadderTemplateHandler,
    DeleteOrgLadderTemplateHandler,
    CreateOrgLadderTemplateLevelHandler,
    UpdateOrgLadderTemplateLevelHandler,
    DeleteOrgLadderTemplateLevelHandler,
    ListMyClubOrganizationsHandler,
    SetMyOrganizationConsentHandler,
    ListClubOrgEventsHandler,
    RegisterForOrgEventHandler,
    CancelOrgEventRegistrationHandler,
    ListOrgEventStudentsHandler,
    CreateOrgTournamentHandler,
    GetOrgTournamentHandler,
    UpdateOrgTournamentHandler,
    SetOrgTournamentStatusHandler,
    PublishOrgTournamentResultsHandler,
    ListTournamentDivisionsHandler,
    CreateTournamentDivisionsHandler,
    CopyTournamentDivisionsHandler,
    UpdateTournamentDivisionHandler,
    DeleteTournamentDivisionHandler,
    AssignTournamentMatsHandler,
    ListTournamentEntriesHandler,
    RecordTournamentWeighInHandler,
    MoveTournamentEntryHandler,
    SetTournamentEntryWithdrawnHandler,
    DrawTournamentDivisionHandler,
    GetTournamentBracketHandler,
    GetTournamentMatQueueHandler,
    RecordTournamentMatchResultHandler,
    UndoTournamentMatchResultHandler,
    GetTournamentResultsHandler,
    GetClubTournamentHandler,
    DeclareTournamentEntryHandler,
    ConfirmTournamentEntryHandler,
    ListClubTournamentAthletesHandler,
    GetClubTournamentBracketHandler,
    GetClubTournamentResultsHandler,
    ListAdoptableLadderTemplatesHandler,
    CreateRankLadderFromTemplateHandler,
    GetTrialLinkHandler,
    GetPublicTrialFormHandler,
    CreatePublicTrialRequestHandler,
    GetOnlinePurchaseOptionsHandler,
    GetCheckoutQuoteHandler,
    CreatePaymentHandler,
    GetMyPaymentHandler,
    HandleYookassaWebhookHandler,
    HandleStripeWebhookHandler,
    HandlePlatformYookassaWebhookHandler,
    StartWorkspaceBillingCheckoutHandler,
    StartWorkspaceBillingCardCheckHandler,
    GetWorkspaceOnboardingHelpHandler,
    RequestWorkspaceOnboardingHelpHandler,
    ListPlatformOnboardingRequestsHandler,
    UpdatePlatformOnboardingRequestHandler,
    SetWorkspaceBillingModuleHandler,
    AcceptWorkspaceLegalHandler,
    GetPublicLegalHandler,
    ListWorkspaceBillingPaymentsHandler,
    GetWorkspaceBillingPaymentHandler,
    RemoveWorkspaceBillingCardHandler,
    SetWorkspaceBillingPeriodHandler,
    ListPlatformWorkspacePaymentsHandler,
    RetryPlatformWorkspacePaymentHandler,
    RefundPlatformWorkspacePaymentHandler,
    SetPlatformWorkspaceAutopayHandler,
    ListAiTokensHandler,
    CreateAiTokenHandler,
    RevokeAiTokenHandler,
    GetAiChatStateHandler,
    AcceptAiChatWarningHandler,
    ListAiChatConversationsHandler,
    GetAiChatConversationHandler,
    DeleteAiChatConversationHandler,
    AskAiChatHandler,
]



const domainModules: ModuleMetadata['imports'] = [
    TokensModule.forRoot({
        jwt: {
            secret: environment.jwt.secret,
            issuerUrl: environment.jwt.issuerUrl,
            audienceUrl: environment.jwt.audienceUrl,
            accessTokenTTL: environment.jwt.accessTokenTTL,
            refreshTokenTTL: environment.jwt.refreshTokenTTL,
        },
    }),
    RolesModule.forRoot({}),
    UsersModule.forRoot({
        eventsProvider: createEventEmitterPublisher(),
        completeCodeTimeout: environment.completeCodeTimeout
    }),
    TfaModule.forRoot({
        eventsProvider: {
            useFactory: (): TfaEventsPublisher => ({
                send: async () => undefined,
            }),
        },
        encryptionKey: environment.encryptionKey,
    }),
    WorkspaceModule.forRoot({
        eventsProvider: createEventEmitterPublisher(),
        encryptionKey: environment.encryptionKey,
    }),
    VideoModule,
    PlaylistModule,
    AuditModule,
    // Shared singletons (the gateway wires the emitter; feature handlers +
    // VideoService emit through the producer).
    RealtimeModule,
    NotificationProducerModule,
    AnalyticsModule,
    BillingModule,
    // «Сообщения»: ClubMessageDeliveryService (send handler + dispatcher).
    MessagesModule,
]

const listeners: ModuleMetadata['providers'] = [
    createEventEmitterListener({
        injectionToken: USERS_LISTENER,
    }),
    SendNotificationListener,
    SendEmailNotificationProcessor,
]

// Validation errors reach the (Russian-speaking) admin UI verbatim, so zod's
// built-in messages must be Russian. Set once, before any schema parses.
z.config(z.locales.ru())

@Module({
  imports: [...coreModules, ...domainModules],
  controllers: [...controllers],
  providers: [
      {
          provide: APP_PIPE,
          useClass: ZodValidationPipe,
      },
      {
          provide: APP_INTERCEPTOR,
          useClass: ZodSerializerInterceptor,
      },
      {
          provide: APP_INTERCEPTOR,
          useClass: LoggingInterceptor,
      },
      {
          provide: APP_GUARD,
          useClass: ClubThrottlerGuard,
      },
      {
          // Counters in Redis so every replica shares one bucket. Declared here
          // because the guard above resolves its storage from this module first.
          provide: ThrottlerStorage,
          inject: [REDIS_CLIENT],
          useFactory: (redis: Redis) => new RedisThrottlerStorage(redis),
      },
      {
          provide: APP_FILTER,
          useClass: DefaultErrorFilter,
      },
      RbacService,
      // Org console authz (federation hub), next to the club one.
      OrgRbacService,
      ExportService,
      SubscriptionService,
      PaymentGatewayClient,
      PaymentActivationService,
      RefundService,
      // Clubs paying ClubSpace by card (domains/billing): next to the
      // PaymentGatewayClient they share with the club payments.
      PlatformPaymentsService,
      PlatformAutopayService,
      // Day-23/28 trial reminders, run by the hourly autopay pass.
      TrialRemindersService,
      PlatformAutopayProcessor,
      // Member autopay (domains/autopay): agreements written by the payment
      // activation, the hourly charge / reminder pass and its notices.
      AutopayNotificationsService,
      MemberAutopayAgreementsService,
      MemberAutopayService,
      MemberAutopayProcessor,
      JoinRequestService,
      StoreReviewMembershipService,
      WorkspaceInvitationService,
      SubscriptionFreezeService,
      // In-person demo kit (docs/demo.md): generate / reset the demo club.
      DemoClubService,
      // «Запись на занятие»: bookings, waitlist, late cancels (domains/class-bookings).
      ClassBookingService,
      // Registration for paid / limited events (domains/event-registrations).
      EventRegistrationService,
      RankService,
      // «Импорт клуба»: the shared engine and its background worker.
      ClubImportEngine,
      ClubImportProcessor,
      // «Пересчитать» analytics: one background rebuild per club at a time.
      AnalyticsRefreshProcessor,
      MailHealthService,
      GeocodingService,
      BootstrapSeedService,
      RealtimeGateway,
      // ИИ-ассистент: the MCP server behind POST /mcp.
      McpServerService,
      // ИИ-ассистент chat in the admin: the model client and the turn runner.
      LlmChatClient,
      AiChatService,
      ...handlers,
      ...listeners,
  ],
})
export class AppModule {}
