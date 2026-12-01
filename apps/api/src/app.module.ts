import { ReportingController } from './reporting/reporting.controller';
import { ReportingService } from './reporting/reporting.service';
import { BillingController, ParentBillingController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { BillingWorker } from './billing/billing-worker';
import { HolidayCalendarService } from './billing/holiday-calendar.service';
import { LedgerService } from './billing/ledger.service';
import { TuitionService } from './billing/tuition.service';
import { ParentStudentController } from './parent/parent-portal.controller';
import { ParentPortalService } from './parent/parent-portal.service';
import { GuardiansController, ParentPortalController } from './families/guardians.controller';
import { GuardiansService } from './families/guardians.service';
import { GuardianMailAdapter, GuardianMailWorker } from './families/guardian-mail.service';
import { MembershipsController } from './identity/memberships.controller';
import { ClerkIdentityService } from './identity/clerk-identity.service';
import { IdentityService } from './identity/identity.service';
import { WorkspaceGuard } from './identity/workspace.guard';
import { WorkspacesController } from './identity/workspaces.controller';
import {ManagedRecurringController} from './class-groups/managed-recurring.controller';
import {ManagedRecurringService} from './class-groups/managed-recurring.service';
import {AttendanceCreditService} from './attendance/attendance-credit.service';
import { PolicyManagementController } from './credit-policies/policy-management.controller';
import { PolicyManagementService } from './credit-policies/policy-management.service';
import {AdminConfigurationService} from './make-up-lifecycle/admin-configuration.service';
import {AdminConfigurationController} from './make-up-lifecycle/admin-configuration.controller';
import { SectionsService } from './sections/sections.service';
import { SectionsController } from './sections/sections.controller';
import { MakeUpLifecycleService } from './make-up-lifecycle/lifecycle.service';
import { MakeUpLifecycleController } from './make-up-lifecycle/lifecycle.controller';
import { AttendanceMatrixService } from './attendance/attendance-matrix.service';
import { RecurringScheduleCreationService } from './class-groups/recurring-schedule-creation.service';
import { SchedulingSafetyService } from './class-groups/scheduling-safety.service';
import { GroupPolicyService } from './credit-policies/group-policy.service';
import { GroupPolicyController, SessionPolicyController, EffectiveOrganizationPolicyController } from './credit-policies/group-policy.controller';
import { AttendanceParticipationService } from './attendance/attendance-participation.service';
import { BookingCancellationService } from './bookings/booking-cancellation.service';
import { MakeUpBookingsController } from './bookings/make-up-bookings.controller';
import { MakeUpBookingsService } from './bookings/make-up-bookings.service';
import { DevelopmentBookingAdminGuard } from './bookings/development-booking-admin.guard';
import { CreditsController, CreditPoliciesController, CreditLifecycleController, StudentCreditBalanceController } from './credits/credits.controller';
import { CreditsService } from './credits/credits.service';
import { CreditEligibilityService } from './credits/credit-eligibility.service';
import { DevelopmentCreditAdminGuard } from './credits/development-credit-admin.guard';
import { AbsenceRequestsController, AbsencePolicyController } from './absences/absence-requests.controller';
import { AbsenceRequestsService } from './absences/absence-requests.service';
import { AbsenceOccurrenceService } from './absences/absence-occurrence.service';
import { AbsencePolicyService } from './absences/absence-policy.service';
import { AttendanceReportingController, StudentAttendanceHistoryController } from './attendance/attendance-reporting.controller';
import { AttendanceReportingService } from './attendance/attendance-reporting.service';
import { AttendanceWorkspaceController } from './attendance/attendance-workspace.controller';
import { AttendanceWorkspaceService } from './attendance/attendance-workspace.service';
import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { HealthController } from './health/health.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { StudentsController } from './students/students.controller';
import { StudentsService } from './students/students.service';
import { InstructorsController } from './instructors/instructors.controller';
import { ClassGroupsController } from './class-groups/class-groups.controller';
import { DemoOrganizationService } from './common/demo-organization.service';
import { InstructorsService } from './instructors/instructors.service';
import { ClassGroupsService } from './class-groups/class-groups.service';
import { RecurringScheduleVersionsService } from './class-groups/recurring-schedule-versions.service';
import { RecurringSchedulePausesService } from './class-groups/recurring-schedule-pauses.service';
import { ClassGroupInstructorAssignmentsService } from './class-groups/class-group-instructor-assignments.service';
import { OccurrenceResolverService } from './class-groups/occurrence-resolver.service';
import { OrganizationController } from './organization/organization.controller';
import { OrganizationTimezoneService } from './organization/organization-timezone.service';
import { EnrollmentsController, ClassGroupEnrollmentsController, StudentEnrollmentsController } from './enrollments/enrollments.controller';
import { EnrollmentsService } from './enrollments/enrollments.service';
import { ClassSessionsService } from './class-sessions/class-sessions.service';
import { ClassSessionsController } from './class-sessions/class-sessions.controller';
import { AttendanceRosterResolverService } from './attendance/attendance-roster-resolver.service';

@Module({
  imports: [PrismaModule],
  controllers: [ReportingController, BillingController, ParentBillingController, ParentStudentController, GuardiansController, ParentPortalController, WorkspacesController, MembershipsController, ManagedRecurringController,PolicyManagementController,AdminConfigurationController,SectionsController,MakeUpLifecycleController,GroupPolicyController, SessionPolicyController, EffectiveOrganizationPolicyController, MakeUpBookingsController, CreditsController, CreditPoliciesController, CreditLifecycleController, StudentCreditBalanceController, AbsenceRequestsController, AbsencePolicyController, AttendanceReportingController, StudentAttendanceHistoryController, AttendanceWorkspaceController, HealthController, DashboardController, StudentsController, InstructorsController, ClassGroupsController, OrganizationController,
    EnrollmentsController, ClassGroupEnrollmentsController, StudentEnrollmentsController, ClassSessionsController],
  providers: [ReportingService, BillingService, BillingWorker, HolidayCalendarService, LedgerService, TuitionService, ParentPortalService, GuardiansService, GuardianMailAdapter, GuardianMailWorker, ClerkIdentityService, IdentityService, WorkspaceGuard, ManagedRecurringService,AttendanceCreditService,PolicyManagementService,AdminConfigurationService,SectionsService,MakeUpLifecycleService,AttendanceMatrixService,RecurringScheduleCreationService,SchedulingSafetyService,GroupPolicyService, AttendanceParticipationService, BookingCancellationService, MakeUpBookingsService, DevelopmentBookingAdminGuard, CreditsService, CreditEligibilityService, DevelopmentCreditAdminGuard, AbsenceRequestsService, AbsenceOccurrenceService, AbsencePolicyService, AttendanceReportingService, AttendanceWorkspaceService, DemoOrganizationService, DashboardService, StudentsService, InstructorsService, ClassGroupsService, RecurringScheduleVersionsService, RecurringSchedulePausesService, ClassGroupInstructorAssignmentsService, OccurrenceResolverService, AttendanceRosterResolverService, EnrollmentsService, ClassSessionsService, OrganizationTimezoneService]
})
export class AppModule {}
