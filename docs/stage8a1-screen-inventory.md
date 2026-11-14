# Stage 8A.1 — Administrator screen inventory

Read-only audit, November 13, 2026 (America/Los_Angeles). Git `f6ef68488b6787077119a6127d5f1b77035e4ae8`. No redesign implemented.

**25 surfaces: 19 Next.js page templates and six significant embedded views** (group schedules/enrollments/policies/instructor assignments/sessions-history, plus Calendar session popup). Calendar and Class Sessions are one route, not two independent screens. Add/edit/pause/booking dialogs are workflows within these surfaces, not extra page counts.

Evidence: **B** = current browser inspection; **C** = current source and existing test inspection only. B does not mean a mutation journey completed. Two B detail routes had only genuine not-found states because the original has zero credits/bookings. Group and Instructor list/detail GETs can synchronize mirrors, so those routes were deliberately not exercised against original data. No fabricated records/screens. Full evidence and limitations are in [the audit](stage8a1-ui-ux-audit.md).

## S01 — Overview

- **Route / evidence:** `/` — B.
- **Current purpose:** Business operations overview.
- **Current primary action:** Add student (also repeated in Quick actions).
- **Other visible actions:** KPI links; Add instructor; Schedule a class; calendar links.
- **Key information:** Active students/instructors/groups, organization-local weekly classes, today.
- **Dependencies / destinations:** Students, Instructors, Class Groups, Calendar.
- **Issues:** F03 F11 F21 F23 F25; see finding register in the audit.
- **Recommended page purpose:** Business operations overview, with the next task made explicit.
- **Recommended primary action:** Contextual next task; no artificial universal primary button.
- **Essential information:** Today and genuinely actionable work; keep all four KPIs.
- **Secondary / progressive disclosure:** Collapse future capabilities; de-emphasize repeated shortcuts. Existing other actions remain available but visually secondary.
- **Next step:** Open the exact relevant session or task.

## S02 — Students directory

- **Route / evidence:** `/students` — B.
- **Current purpose:** Find and manage students.
- **Current primary action:** Add student.
- **Other visible actions:** Search, status, clear, pagination, edit, profile.
- **Key information:** Name/contact/status/class information on the selected server page.
- **Dependencies / destinations:** Student profile; StudentModal.
- **Issues:** F12 F13 F28; see finding register in the audit.
- **Recommended page purpose:** Find and manage students, with the next task made explicit.
- **Recommended primary action:** Add student.
- **Essential information:** Search, names, active status and group membership.
- **Secondary / progressive disclosure:** Secondary row actions; show advanced filters on demand. Existing other actions remain available but visually secondary.
- **Next step:** Saved profile with an explicit Enroll in class next step.

## S03 — Student profile

- **Route / evidence:** `/students/[id]` — B.
- **Current purpose:** Manage one student and their enrollments.
- **Current primary action:** No single dominant next action; Add enrollment is below credits.
- **Other visible actions:** Balance/history/bookings links; enrollment add/deactivate/re-enroll/transfer.
- **Key information:** Contact/status, created date, credit totals, enrollment periods.
- **Dependencies / destinations:** Students, bookings, credits, group lookups.
- **Issues:** F04 F06 F07 F14 F19; see finding register in the audit.
- **Recommended page purpose:** Manage one student and their enrollments, with the next task made explicit.
- **Recommended primary action:** Enroll in class when unassigned; otherwise manage current enrollment contextually.
- **Essential information:** Student identity and current classes first.
- **Secondary / progressive disclosure:** Historical enrollment periods, detailed credit totals and transfer controls. Existing other actions remain available but visually secondary.
- **Next step:** Enrollment success names the class; remain on student profile.

## S04 — Instructors directory

- **Route / evidence:** `/instructors` — C.
- **Current purpose:** Find and manage instructors.
- **Current primary action:** Add instructor.
- **Other visible actions:** Search/status/clear/pagination/profile/edit.
- **Key information:** Contact/status and class-group counts.
- **Dependencies / destinations:** Instructor detail; creation modal.
- **Issues:** F09 F12 F25 F29; see finding register in the audit.
- **Recommended page purpose:** Find and manage instructors, with the next task made explicit.
- **Recommended primary action:** Add instructor.
- **Essential information:** Name, status and current classes.
- **Secondary / progressive disclosure:** Extra filters and less common edit controls. Existing other actions remain available but visually secondary.
- **Next step:** Saved instructor profile or clearly refreshed row.

## S05 — Instructor profile

- **Route / evidence:** `/instructors/[id]` — C.
- **Current purpose:** View one instructor and assigned groups.
- **Current primary action:** Edit instructor.
- **Other visible actions:** Back; class-group links.
- **Key information:** Contact/status, assigned classes and capacity.
- **Dependencies / destinations:** Instructors, Class Group detail.
- **Issues:** F09 F19 F25; see finding register in the audit.
- **Recommended page purpose:** View one instructor and assigned groups, with the next task made explicit.
- **Recommended primary action:** No forced primary; Edit instructor is secondary unless editing is intended.
- **Essential information:** Identity and current teaching groups.
- **Secondary / progressive disclosure:** Inactive/historical context. Existing other actions remain available but visually secondary.
- **Next step:** Return to profile with saved confirmation.

## S06 — Class Groups directory

- **Route / evidence:** `/class-groups` — C.
- **Current purpose:** Find and manage class groups.
- **Current primary action:** Add class group.
- **Other visible actions:** Search/status/instructor filters; clear; pagination; group links.
- **Key information:** Group, current instructor, capacity and timetable summary.
- **Dependencies / destinations:** Class Group workspace; creation modal.
- **Issues:** F09 F12 F25; see finding register in the audit.
- **Recommended page purpose:** Find and manage class groups, with the next task made explicit.
- **Recommended primary action:** Add class group.
- **Essential information:** Group name, instructor, enrolled/capacity, status.
- **Secondary / progressive disclosure:** Advanced filter combination and archived items. Existing other actions remain available but visually secondary.
- **Next step:** New group workspace with next setup step.

## S07 — Class Group workspace overview

- **Route / evidence:** `/class-groups/[id]` — C.
- **Current purpose:** Manage one class and its operational setup.
- **Current primary action:** Edit group, with other primary actions in expanded sections.
- **Other visible actions:** Students, assignments, schedules, policies, sessions/history.
- **Key information:** Compact overview and six expandable sections.
- **Dependencies / destinations:** Directory, enrollment, schedules, instructor and policy subsections, Calendar.
- **Issues:** F05 F09 F15; see finding register in the audit.
- **Recommended page purpose:** Manage one class and its operational setup, with the next task made explicit.
- **Recommended primary action:** Contextual missing-setup task; otherwise Edit group secondary.
- **Essential information:** Current instructor, students/capacity, next class and schedule health.
- **Secondary / progressive disclosure:** Keep existing collapsible sections; avoid simultaneous forms. Existing other actions remain available but visually secondary.
- **Next step:** Confirmed change shown in relevant section.

## S08 — Recurring schedule

- **Route / evidence:** `/class-groups/[id]#recurring-schedules` — C.
- **Current purpose:** Configure a series timetable and pauses.
- **Current primary action:** Add schedule; per-row Edit/Pause/Archive.
- **Other visible actions:** Version history, effective date, interval, anchor confirmation/reset, resume.
- **Key information:** Weekly/monthly rules, active/future versions, timezone and pause impact.
- **Dependencies / destinations:** Version APIs, read-only calculator, Calendar.
- **Issues:** F01 F05 F09 F15 F19; see finding register in the audit.
- **Recommended page purpose:** Configure a series timetable and pauses, with the next task made explicit.
- **Recommended primary action:** Add schedule when empty; otherwise Change timetable on selected series.
- **Essential information:** Plain-language current rule, next effective change and pause state.
- **Secondary / progressive disclosure:** Anchor reset, technical provenance, version history and advanced patterns. Existing other actions remain available but visually secondary.
- **Next step:** Summary of effective change and explicit treatment of existing sessions.

## S09 — Class Group enrollment section

- **Route / evidence:** `/class-groups/[id] → Students` — C.
- **Current purpose:** Manage enrollment in one group.
- **Current primary action:** Add enrollment.
- **Other visible actions:** Search/status; deactivate; re-enroll; transfer selector/action on every row.
- **Key information:** Active roster, capacity and retained historical periods.
- **Dependencies / destinations:** Student lookups; enrollment APIs; transfer destination lookup.
- **Issues:** F06 F07 F12 F15; see finding register in the audit.
- **Recommended page purpose:** Manage enrollment in one group, with the next task made explicit.
- **Recommended primary action:** Add student to this class.
- **Essential information:** Current roster and capacity.
- **Secondary / progressive disclosure:** Transfer and historical periods through a selected-student action. Existing other actions remain available but visually secondary.
- **Next step:** Named enrollment/transfer receipt and refreshed roster.

## S10 — Class Group policies

- **Route / evidence:** `/class-groups/[id]#policies` — C.
- **Current purpose:** View inherited policy or schedule an explicit exception.
- **Current primary action:** Review Class Group override (after expansion).
- **Other visible actions:** Schedule return to inheritance; history; confirm/cancel.
- **Key information:** Policy source/current rule, future transitions and history.
- **Dependencies / destinations:** Settings default; group policy APIs.
- **Issues:** F08 F15 F19 F30; see finding register in the audit.
- **Recommended page purpose:** View inherited policy or schedule an explicit exception, with the next task made explicit.
- **Recommended primary action:** Change policy for this group, secondary to clear inherited summary.
- **Essential information:** Inherited versus override source and active effective rule.
- **Secondary / progressive disclosure:** Override form, raw timestamp/anchor-independent technical fields and history. Existing other actions remain available but visually secondary.
- **Next step:** Future change clearly Scheduled; current inheritance remains truthful.

## S11 — Permanent instructor assignments

- **Route / evidence:** `/class-groups/[id] → Instructor assignments` — C.
- **Current purpose:** Manage effective-dated primary teaching ownership.
- **Current primary action:** Schedule instructor change.
- **Other visible actions:** Assignment history, current/upcoming labels.
- **Key information:** Instructor identities and half-open date periods.
- **Dependencies / destinations:** Instructor lookup and assignment APIs.
- **Issues:** F09 F15 F19; see finding register in the audit.
- **Recommended page purpose:** Manage effective-dated primary teaching ownership, with the next task made explicit.
- **Recommended primary action:** Schedule instructor change.
- **Essential information:** Current instructor and nearest future change.
- **Secondary / progressive disclosure:** Historical assignments and interval mechanics. Existing other actions remain available but visually secondary.
- **Next step:** Named instructor/date confirmation; existing session snapshots unchanged.

## S12 — Group sessions and history

- **Route / evidence:** `/class-groups/[id] → Sessions and history` — C.
- **Current purpose:** Review saved occurrences and open their details.
- **Current primary action:** Open session in calendar (informational).
- **Other visible actions:** Full Calendar link; session links.
- **Key information:** Recent/upcoming persisted sessions, statuses and time zone.
- **Dependencies / destinations:** ClassSession list and Calendar session deep links.
- **Issues:** F19 F23; see finding register in the audit.
- **Recommended page purpose:** Review saved occurrences and open their details, with the next task made explicit.
- **Recommended primary action:** No forced primary; View calendar contextual link.
- **Essential information:** Next saved sessions; explain when only projections exist.
- **Secondary / progressive disclosure:** Completed/cancelled history. Existing other actions remain available but visually secondary.
- **Next step:** Open exact persisted session with group/date context.

## S13 — Calendar / Class Sessions

- **Route / evidence:** `/class-sessions` — B.
- **Current purpose:** Find and operate on dated classes.
- **Current primary action:** One-time Session; Generate Sessions is secondary.
- **Other visible actions:** Week/list; Today; previous/next; group/instructor/status filters; empty-slot creation.
- **Key information:** Persisted sessions plus recurring projections, timezone, diagnostics.
- **Dependencies / destinations:** Session popup, attendance, absence form, recurring schedules.
- **Issues:** F01 F10 F12 F23 F24; see finding register in the audit.
- **Recommended page purpose:** Find and operate on dated classes, with the next task made explicit.
- **Recommended primary action:** Find/select a class; New one-time class as supporting creation action.
- **Essential information:** Date/week, session identity/status, instructor and actionable diagnostic count.
- **Secondary / progressive disclosure:** Generation and advanced diagnostics; retain transparent projection distinction. Existing other actions remain available but visually secondary.
- **Next step:** Chosen session opens with task-specific next action.

## S14 — Session popup and session operations

- **Route / evidence:** `/class-sessions?sessionId=[id] (projection via card)` — B persisted; C projection/actions.
- **Current purpose:** Act on a single dated class without confusing series ownership.
- **Current primary action:** Persisted: Edit competes with Attendance/Reschedule/Cancel; projection: Take Attendance.
- **Other visible actions:** Record absence; policy/history; manage recurring schedule; close.
- **Key information:** Date/time/instructor/status, raw UTC and stored timezone, relationship/history.
- **Dependencies / destinations:** Attendance, Absences, Group schedule.
- **Issues:** F01 F08 F19 F24 F30; see finding register in the audit.
- **Recommended page purpose:** Act on a single dated class without confusing series ownership, with the next task made explicit.
- **Recommended primary action:** Take/Continue/View attendance based on state.
- **Essential information:** Who/when/where, current state and policy source.
- **Secondary / progressive disclosure:** Raw instants/provenance and change history; destructive actions in clear secondary menu. Existing other actions remain available but visually secondary.
- **Next step:** Exact attendance page or selected-student absence workflow.

## S15 — Attendance workspace

- **Route / evidence:** `/attendance` — B.
- **Current purpose:** Choose classes requiring attendance work.
- **Current primary action:** Take Attendance/Continue/View per row; Refresh is secondary.
- **Other visible actions:** Date presets, filters, Reports tab, materialization confirmation.
- **Key information:** Organization-local range, state/actionable counts and cards.
- **Dependencies / destinations:** Attendance sheet or read-only session; reports.
- **Issues:** F10 F19 F29; see finding register in the audit.
- **Recommended page purpose:** Choose classes requiring attendance work, with the next task made explicit.
- **Recommended primary action:** Continue the next due class; multiple row actions are valid here.
- **Essential information:** Due classes and completion state.
- **Secondary / progressive disclosure:** Advanced filters and technical materialization explanation. Existing other actions remain available but visually secondary.
- **Next step:** Class attendance with roster prepared only after explicit confirmation.

## S16 — Session attendance

- **Route / evidence:** `/class-sessions/[id]/attendance` — B submitted; C editing/submission.
- **Current purpose:** Record marks safely and submit one roster.
- **Current primary action:** Take Attendance if uninitialized; Submit Attendance if draft; none if submitted.
- **Other visible actions:** Status buttons, clear selection, retry, synchronize roster, Calendar/student links.
- **Key information:** Session, status, save feedback, roster and mark totals.
- **Dependencies / destinations:** Attendance workspace, Calendar, student profiles.
- **Issues:** F08 F19 F30; see finding register in the audit.
- **Recommended page purpose:** Record marks safely and submit one roster, with the next task made explicit.
- **Recommended primary action:** State-dependent Take Attendance / Submit Attendance.
- **Essential information:** Class/date, save state, unmarked count and roster.
- **Secondary / progressive disclosure:** Detailed provenance/revision/audit data, but never hide pending saves/conflicts. Existing other actions remain available but visually secondary.
- **Next step:** Explicit Submitted receipt; immutable submitted view.

## S17 — Attendance reporting

- **Route / evidence:** `/attendance/reports` — B.
- **Current purpose:** Review historical completion and participation.
- **Current primary action:** No required mutation action; Refresh reports is secondary.
- **Other visible actions:** Presets, dates, group/student lookups, grouping, pagination, workspace links.
- **Key information:** Rates/denominators, completion, diagnostics, groups, trends and student history.
- **Dependencies / destinations:** Workspace, student attendance sheets, group profiles.
- **Issues:** F12 F19 F22 F26; see finding register in the audit.
- **Recommended page purpose:** Review historical completion and participation, with the next task made explicit.
- **Recommended primary action:** No forced primary; Open outstanding attendance contextually.
- **Essential information:** Reporting period, timezone, rates and missing-submission count.
- **Secondary / progressive disclosure:** Methodology, large breakdowns and individual history. Existing other actions remain available but visually secondary.
- **Next step:** Filtered operational task or relevant historical sheet.

## S18 — Absence list / Record absence

- **Route / evidence:** `/absences; /absences?sessionId=[id] or recurring source parameters` — B list; C recording.
- **Current purpose:** Find notices and record absence for a selected occurrence.
- **Current primary action:** Record absence only when source is selected; otherwise Calendar link.
- **Other visible actions:** Filters, pagination, credit/settings links, request links.
- **Key information:** Notice state, student/group/date; source-specific recording form.
- **Dependencies / destinations:** Calendar → notice detail; student lookup.
- **Issues:** F02 F04 F12 F16; see finding register in the audit.
- **Recommended page purpose:** Find notices and record absence for a selected occurrence, with the next task made explicit.
- **Recommended primary action:** Record absence, beginning with occurrence selection if absent.
- **Essential information:** Student/class/date and notice status.
- **Secondary / progressive disclosure:** Claimed timestamp and exceptional overrides. Existing other actions remain available but visually secondary.
- **Next step:** Saved absence with explicit eligibility/next task.

## S19 — Absence review and credit issuance

- **Route / evidence:** `/absences/[id]` — B.
- **Current purpose:** Review a notice and take the next permitted eligibility action.
- **Current primary action:** Acknowledge when recorded; Issue Credit if eligible; otherwise mostly Withdraw/Refresh.
- **Other visible actions:** Reject/withdraw, override reason, policy, audit history, credit links.
- **Key information:** Notice state, historical policy, attendance evaluation and credit blockers.
- **Dependencies / destinations:** Attendance, policy Settings, credit detail.
- **Issues:** F02 F04 F08 F16 F19; see finding register in the audit.
- **Recommended page purpose:** Review a notice and take the next permitted eligibility action, with the next task made explicit.
- **Recommended primary action:** Contextual next step: review / complete attendance / issue / explain policy block.
- **Essential information:** Student/class/date, notice state and authoritative current credit blocker first.
- **Secondary / progressive disclosure:** Historical evidence, override controls, raw IDs and full audit timeline. Existing other actions remain available but visually secondary.
- **Next step:** Credit receipt or precise policy/attendance explanation; never retroactively rebind policy.

## S20 — Credit history

- **Route / evidence:** `/make-up-credits` — B empty; C populated.
- **Current purpose:** Find issued credits and their availability.
- **Current primary action:** No issuance action here; Absences is a navigation link.
- **Other visible actions:** Student lookup, order, clear, refresh, pagination, detail/source links.
- **Key information:** Student/source, issued/expiry, status and available quantity.
- **Dependencies / destinations:** Absence detail, credit detail, student balance.
- **Issues:** F04 F08 F12 F19 F22; see finding register in the audit.
- **Recommended page purpose:** Find issued credits and their availability, with the next task made explicit.
- **Recommended primary action:** No forced primary; contextual Review eligible absences when empty.
- **Essential information:** Available/used/expired distinctions and source.
- **Secondary / progressive disclosure:** Ledger posting details and advanced filters. Existing other actions remain available but visually secondary.
- **Next step:** Credit detail or eligible absence without suggesting automatic issuance.

## S21 — Credit detail

- **Route / evidence:** `/make-up-credits/[id]` — B not-found only; C populated.
- **Current purpose:** Explain one credit and permitted lifecycle actions.
- **Current primary action:** Context-dependent; expire/revoke require confirmation.
- **Other visible actions:** Student/absence/session links; balance; ledger; retry.
- **Key information:** Availability, expiry, recorded policy, lifecycle ledger.
- **Dependencies / destinations:** Source absence, student, booking workflow.
- **Issues:** F08 F19 F20; see finding register in the audit.
- **Recommended page purpose:** Explain one credit and permitted lifecycle actions, with the next task made explicit.
- **Recommended primary action:** Book a make-up class when usable; no forced action when historical.
- **Essential information:** Availability, expiry and source.
- **Secondary / progressive disclosure:** Immutable ledger and administration/revocation behind explicit disclosure. Existing other actions remain available but visually secondary.
- **Next step:** Booking selector or clearly confirmed lifecycle outcome.

## S22 — Make-up bookings / booking wizard

- **Route / evidence:** `/make-up-bookings[?studentId=...]` — B empty; C eligible selection/confirmation.
- **Current purpose:** Choose a student, credit and eligible destination, or inspect bookings.
- **Current primary action:** Choose credit/class then Confirm booking; initially no dominant New booking action.
- **Other visible actions:** Filters, optional raw session UUID, date range, refresh, history.
- **Key information:** Bookings, student credit balance, eligible seats and credit expiry.
- **Dependencies / destinations:** Student, credit, eligible-session API, booking receipt.
- **Issues:** F08 F12 F17 F19 F22 F30; see finding register in the audit.
- **Recommended page purpose:** Choose a student, credit and eligible destination, or inspect bookings, with the next task made explicit.
- **Recommended primary action:** Book make-up class → choose student, credit, class.
- **Essential information:** Student, usable credits, eligible classes/capacity.
- **Secondary / progressive disclosure:** History filters and session UUID in advanced area; retain financial confirmation. Existing other actions remain available but visually secondary.
- **Next step:** Receipt with class, student, credit consumed and cancellation rules.

## S23 — Booking detail / cancellation

- **Route / evidence:** `/make-up-bookings/[id]` — B not-found only; C populated.
- **Current purpose:** Explain a booking and cancellation consequences.
- **Current primary action:** No forced primary; Cancel booking is secondary if permitted.
- **Other visible actions:** Student/source credit/Calendar/attendance links; refresh; ledger/history.
- **Key information:** Session, booking state, original expiry, cutoff and expected restore/forfeit.
- **Dependencies / destinations:** Booking history, source credit, session attendance.
- **Issues:** F08 F19 F20 F30; see finding register in the audit.
- **Recommended page purpose:** Explain a booking and cancellation consequences, with the next task made explicit.
- **Recommended primary action:** View class or attendance contextually.
- **Essential information:** Class/student/status and cancellation/credit consequence.
- **Secondary / progressive disclosure:** Raw booking ID, ledger/events, historical evaluation timestamp. Existing other actions remain available but visually secondary.
- **Next step:** Cancellation receipt states restored, expired-on-restore or forfeited accurately.

## S24 — Settings Hub

- **Route / evidence:** `/settings` — B.
- **Current purpose:** Choose an organization configuration area.
- **Current primary action:** Absence & Make-up Policy is the sole functional card.
- **Other visible actions:** Five Coming Soon cards; sidebar.
- **Key information:** Policy navigation plus Organization Profile/Notifications/Payments/Users & Permissions/Preferences placeholders.
- **Dependencies / destinations:** Dedicated policy page.
- **Issues:** F18 F25; see finding register in the audit.
- **Recommended page purpose:** Choose an organization configuration area, with the next task made explicit.
- **Recommended primary action:** Manage Absence & Make-up Policy.
- **Essential information:** The available configuration area.
- **Secondary / progressive disclosure:** Compact Future settings group rather than five equally weighted inactive destinations. Existing other actions remain available but visually secondary.
- **Next step:** Dedicated current-policy summary.

## S25 — Organization policy

- **Route / evidence:** `/settings/absence-make-up-policy` — B.
- **Current purpose:** View current rules and schedule a future organization default.
- **Current primary action:** + New Policy.
- **Other visible actions:** Refresh; Scheduled/History pagination; conditional legacy approval disclosure.
- **Key information:** Active rule, credits flag, minimum notice, effective periods, timezone.
- **Dependencies / destinations:** Settings Hub; organization policy API; group inheritance.
- **Issues:** F08 F18 F19 F22 F29; see finding register in the audit.
- **Recommended page purpose:** View current rules and schedule a future organization default, with the next task made explicit.
- **Recommended primary action:** + New Policy; preserve current default visibility.
- **Essential information:** Active credits/notice, next scheduled change and inheritance scope.
- **Secondary / progressive disclosure:** Empty histories/pagination, UTC suffixes, advanced legacy approvals. Existing other actions remain available but visually secondary.
- **Next step:** Scheduled receipt; active changes only at boundary; historical absences unchanged.

## Routing and unavailable destinations

All 19 page templates are present. `/absences` exists but has no dedicated sidebar item. There is no independent `/calendar` route, no separate schedule/enrollment page, and no Notifications, Payments, Users & Permissions, Organization Profile or General Preferences settings page. Their Settings cards correctly do not navigate. There is no general notification inbox or payment-management workflow to audit. Original populated credit and booking detail behavior is code-derived; only genuine empty/not-found states were browser-inspected. Existing Instructor/Class Group pages are implemented, not marked unimplemented merely because this audit avoided their side-effecting GETs.

## Component ownership

`src/app/**/page.tsx` routes compose `ManagementShell` plus directory/workspace components. Main owners: `student-directory.tsx`, `student-modal.tsx`, `student-details.tsx`, `enrollment-management.tsx`, `instructor-management.tsx`, `class-group-management.tsx`, `class-sessions-calendar.tsx`, `class-session-attendance.tsx`, `attendance-workspace.tsx`, `attendance-reports.tsx`, `absence-management.tsx`, `credit-management.tsx`, `credit-issuance-panel.tsx`, `student-credit-balance.tsx`, `make-up-booking-management.tsx`, `make-up-booking-form.tsx`, `settings-hub.tsx`, `organization-policy-panel.tsx`. All are under `apps/web/src/components/`.

Cross-cutting reuse: `LookupSelect`, `DirectoryPagination`, `BookingConfirmDialog`, `PolicySummary`, `SessionPolicyPreview`, `AttendanceNavigation`, URL query utilities, existing modal/form/status styles in `globals.css`. Reuse these rather than adding an unrelated design system.
