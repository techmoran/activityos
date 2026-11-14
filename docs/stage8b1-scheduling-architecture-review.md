# Stage 8B.1 — Scheduling architecture review

November 13, 2026 · America/Los_Angeles. **Read-only review.** No source/schema/runtime change. See [UX specification](stage8b1-schedule-class-ux-spec.md) and [implementation plan](stage8b1-scheduling-implementation-plan.md).

## Conclusions

1. Reuse the existing versioned recurrence engine, occurrence resolver, read-only Calendar, single-occurrence persistence and one-time/session APIs. Do not replace them with a second recurrence implementation.
2. “Schedule Class” must mean either create one explicit dated class or save a recurring rule. It must **not** be a renamed call to the legacy `/generate` operation.
3. The full recurring form is **not frontend-only**: initial recurring creation ignores a selectable future business start/end, and ordinary session conflict checking still consults legacy weekly fields. Correct these contracts before promising consistent availability and date semantics.
4. No schema change is inherently required for one-time creation or weekly/biweekly/monthly rules with open/finite version intervals. A durable request-idempotency store, series-wide count termination or future reconciliation may require separately reviewed additive schema changes. Do not invent or apply a migration during this design stage.
5. Immediate operational warning: **do not use the pilot's accessible Generate Sessions for versioned/multi-day/interval/monthly/paused schedules**. The source-confirmed P0 risk remains live. This review did not disable it or perform a write.

## Evidence and inspection boundaries

Reviewed Stage 8A.1 audit/inventory/roadmap, current route/form/API/schema/migration/test sources and available Stage 6/7 reports: `docs/attendance-workspace.md`, `attendance-reporting.md`, `absence-stage7a.md`, `make-up-credits-stage7b.md`, `make-up-booking-stage7c.md`, `make-up-booking-stage7c2a.md`, Stage 7C recovery/cutover and Stage 7D cutover reports. Some earlier scheduling design discussions exist in conversation rather than separate current repository reports; current executable source/schema takes precedence over stale narrative copy.

Current Calendar browser inspection opened the Generate and One-time dialogs and an empty slot without submitting. Generate is visible/enabled; one-time slot prefill is present. No generation/create/edit/cancel/reschedule/materialization command was executed. Original Group/Instructor GETs that synchronize mirrors were not visited. Write/conflict/cancellation conclusions are source/test-derived, not a new isolated mutation test result.

Private evidence: `/tmp/activityos-8b1-20261113T220935Z` (`browser.json`, screenshots, before-state manifests, final preservation). No credentials are included in the reports.

## Exact implementation map

### Frontend and routes

| Owner | Current responsibility |
|---|---|
| `apps/web/src/app/class-sessions/page.tsx` | Calendar route `/class-sessions` |
| `apps/web/src/components/class-sessions-calendar.tsx` | Week/list, empty slot/date creation, create/edit/cancel/reschedule dialogs, legacy generation, saved/projected details and diagnostics |
| `apps/web/src/app/class-groups/page.tsx`, `[id]/page.tsx` | Group directory/workspace routes |
| `apps/web/src/components/class-group-management.tsx` | Group create/edit, recurring schedule form/version history/pause, assignments, enrollment, policies and session links |
| `apps/web/src/components/occurrence-attendance-action.tsx` (including `useOccurrenceAttendance`) | Existing attendance materialization coordinator/confirmation |
| `apps/web/src/components/class-session-attendance.tsx` | Persisted attendance view, explicit roster initialization and autosave/submission |
| `apps/web/src/components/attendance-workspace.tsx` | Read-only saved/recurring task list; only explicit action creates a dated class |
| `apps/web/src/components/absence-management.tsx` | Saved/recurring absence entry context; policy/notice association |
| `apps/web/src/components/make-up-booking-form.tsx`, `make-up-booking-management.tsx` | Eligible persisted destination selection, booking/cancellation/history |
| `apps/web/src/components/booking-confirm-dialog.tsx`, `lookup-select.tsx`, `management-shell.tsx` | Reusable modal/selector/navigation foundations |
| `apps/web/src/lib/management-api.ts`, `apps/web/src/lib/directory-query-state.ts`, Calendar-local types/helpers in `class-sessions-calendar.tsx` | Existing API client and Calendar contracts; do not create a duplicate request stack |

There is no standalone Schedule Class route/component yet. There is no independent Class Group timezone. Group create/edit owns status/capacity/compatibility instructor workflow; scheduling is a separate series/occurrence responsibility.

### APIs and DTO/service owners

All paths below have `/api/v1` prefix. `g`=class group, `s`=stable schedule, `v`=version, `id`=session.

| Existing API | DTO | Service |
|---|---|---|
| `POST /class-sessions` | `CreateClassSessionDto` | `ClassSessionsService.createOneTime` |
| `GET /class-sessions`, `GET /class-sessions/:id` | `ListClassSessionsDto` / UUID | `list`, `getById` |
| `GET /class-sessions/calendar` | `ClassSessionsCalendarDto` | `listCalendar` |
| `PATCH /class-sessions/:id` | `UpdateClassSessionDto` | `updateSession` |
| `POST /class-sessions/:id/cancel` | `CancelClassSessionDto` | `cancelSession`, booking cancellation service |
| `POST /class-sessions/:id/reschedule` | `RescheduleClassSessionDto` | `rescheduleSession` |
| `GET/POST /class-groups/:g/schedules` | `CreateRecurringScheduleDto` | `ClassGroupsService.listSchedules/createSchedule` |
| `PATCH /class-groups/:g/schedules/:s` | `UpdateRecurringScheduleDto` | Legacy edit returns conflict for existing schedules; use versions |
| `GET/POST /class-groups/:g/schedules/:s/versions` | `CreateRecurringScheduleVersionDto` | `RecurringScheduleVersionsService.list/create` |
| `GET /class-groups/:g/schedules/:s/versions/:v/occurrences` | `CalculateOccurrencesQueryDto` | `RecurringScheduleVersionsService.calculate` |
| `POST /class-groups/:g/schedules/:s/generate` | `GenerateClassSessionsDto` | **Legacy** `ClassSessionsService.generateFromSchedule` |
| `POST /class-groups/:g/schedules/:s/materialize` | `MaterializeOccurrenceDto` | Resolver-backed `materializeOccurrence`, created 201/existing 200 |
| `DELETE /class-groups/:g/schedules/:s` | Scoped IDs | Archive lifecycle; saved sessions retained |
| `GET/POST /class-groups/:g/schedules/:s/pauses`, `POST .../:pause/resume`, `POST .../:pause/cancel` | Pause/resume DTOs | `RecurringSchedulePausesService` |
| `GET/POST /class-groups/:g/instructor-assignments` | `CreateInstructorAssignmentDto` | `ClassGroupInstructorAssignmentsService`; GET currently synchronizes mirrors |
| `GET /class-groups/lookup`, `/instructors/lookup` | Validated directory queries | Bounded read-only selectors, avoid synchronizing list/detail services |
| `GET .../:id/attendance`, `POST .../attendance/initialize`, `PATCH .../attendance`, `POST .../attendance/submit` | Attendance DTOs | Explicit attendance lifecycle in `ClassSessionsService` |

Controller files: `apps/api/src/class-sessions/class-sessions.controller.ts`, `apps/api/src/class-groups/class-groups.controller.ts`. DTO files live in their respective `dto/` directories. The version occurrence endpoint evaluates a stored version; it is not an unsaved-form preview API. No unified transactional scheduling endpoint exists.

### Authoritative calculation and related services

- `apps/api/src/class-groups/recurrence-rule.ts`: mutually exclusive DTO normalization, weekday mask and interval limits.
- `apps/api/src/class-groups/recurrence-calculator.ts`: pure structured weekly/monthly cadence, stable anchor, boundaries, pause/DST calculation; no persistence.
- `apps/api/src/class-groups/occurrence-resolver.service.ts`: version, assignment and candidate timezone resolution, pauses and explicit unresolved diagnostics; batch/transaction-aware entry points.
- `apps/api/src/class-sessions/session-time.ts`: Temporal local-to-instant resolution, strict date/time/range and IANA utilities.
- `apps/api/src/class-groups/recurring-schedule-versions.service.ts`, `recurring-schedule-pauses.service.ts`, `class-group-instructor-assignments.service.ts`: independent effective-dated lifecycles.
- `apps/api/src/organization/organization-timezone.service.ts`: timezone history and compatibility mirror.
- `apps/api/src/attendance/attendance-roster-resolver.service.ts`, `attendance-participation.service.ts`: historical enrollment-at-start roster and make-up participation.
- `apps/api/src/absences/absence-occurrence.service.ts`, `absence-requests.service.ts`: immutable original occurrence/notice/policy relationships and reschedule-chain resolution.
- `apps/api/src/bookings/make-up-bookings.service.ts`, `booking-cancellation.service.ts`, `make-up-booking.domain.ts`: persisted canonical root/leaf destination, eligibility, occupancy and audited credit restoration/forfeit.
- `apps/api/src/credits/credit-eligibility.service.ts`, `credits.service.ts`: issuance and ledger readers; scheduling must not bypass them.

## Data model and constraints

`prisma/schema.prisma` remains unchanged. Important fields/relations:

| Model | Scheduling meaning and relevant fields |
|---|---|
| Organization | `timezone` compatibility field; timezone versions; tenant boundary |
| ClassGroup | Stable group, status, capacity, `instructorId` compatibility mirror, organization; no own timezone field |
| RecurringSchedule | Stable series ID, group/organization, legacy `dayOfWeek/startTime/endTime`, `archivedAt`; not the full recurrence rule |
| RecurringScheduleVersion | `scheduleId`, group/organization, `timezoneVersionId`, local DATE `effectiveFrom/effectiveTo`, anchor/provenance, frequency, interval, pattern, weekdayMask/dayOfMonth/ordinal/weekday, times and ambiguity policy |
| OrganizationTimezoneVersion | IANA timezone and UTC timestamp effective intervals/provenance |
| ClassGroupInstructorAssignment | Group/instructor ownership over local effective dates; authoritative recurring assignment |
| RecurringSchedulePause | Local half-open `startsOn/endsBefore`, cancellation metadata; suppresses rather than shifts cadence |
| ClassSession | Dated state: schedule/version/assignment optional links, instructor snapshot, immutable `sourceOccurrenceDate`, mutable local sessionDate, timezone/UTC instants, origin/manuallyModifiedAt, status, rescheduledFromSessionId |
| ClassSessionHistory | Append session event snapshots; current legacy writes rely on this even where provenance fields are incomplete |
| AttendanceSheet/Record/Event | One saved session roster, exact historical enrollment, submitted state and audit events |
| AbsenceRequest + policy versions/events | Saved or recurring source date/version evidence; original policy selection retained |
| MakeUpCredit/CreditTransaction/MakeUpBooking/events/attendance participation | Conserved ledger, canonical persisted session root/leaf, capacity and immutable audit protections |

Important existing uniqueness/integrity:

- RecurringSchedule legacy tuple `(classGroupId, dayOfWeek, startTime, endTime)` remains unique. This is not uniqueness of every structured recurrence rule; it can reject distinct cadence rules sharing a representative legacy tuple.
- Version composite FKs tie version → schedule → group → organization; effective-date exclusion/configuration checks are in SQL migrations, not fully expressed by Prisma.
- Session unique `(organizationId, recurringScheduleId, sessionDate)` retained.
- Partial unique `class_sessions_occurrence_identity_key` on `(organization_id, recurring_schedule_id, source_occurrence_date)` for non-null recurring identity, migration `20261104100000_class_session_occurrence_identity`.
- Ordinary one-time rows have null schedule/source identity. PostgreSQL null handling means recurring indexes do **not** globally deduplicate one-time class/date/time commands.
- Rescheduled replacement FK/unique relationships retain same organization/group and one direct replacement. Canonical booking functions follow root/leaf chains.
- Attendance and booking migrations add tenant-scoped candidate keys/FKs, immutable history and deferred consistency/capacity triggers. Do not replace these with client-side validation.

Relevant applied migrations: `20261102100000_class_sessions_database_foundation`; `20261103110000_scheduling_v2_database_foundation`; `20261103115000_scheduling_v2_timezone_snapshot_provenance`; `20261103120000_scheduling_v2_timezone_version_lifecycle`; monthly enum/constraint migrations `20261103130000`/`20261103130100`; occurrence identity `20261104100000`; attendance foundation/submission `20261106100000`/`20261107100000`; absence policy `20261109080000`; credit foundation `20261109110000`; booking `20261111010000`; make-up attendance `20261111120000`/`20261111200000`; hierarchical policies `20261113070000`. Applied history must not be rewritten.

## One-time semantics: reusable but not a universal conflict contract

`createOneTime` creates ClassSession + CREATED history atomically; no recurring schedule. It validates active scoped group/instructor, resolves local date/time using current organization timezone and locks organization → group advisory/row → instructors. Explicit alternative instructor is allowed and does not change the permanent assignment.

`assertNoSessionConflict` currently checks the selected instructor against **legacy weekly recurring rows** and persisted SCHEDULED UTC intervals. It does not resolve every versioned projected occurrence and is not an explicit same-group/different-instructor overlap guard. Thus both false conflicts (paused/biweekly-off legacy weekday) and missed conflicts (new version weekday/assignment) are possible. Do not promise complete Calendar-aware availability from this helper.

Frontend in-flight locks reduce double-clicks. Same-instructor overlapping saved classes are rejected under scheduling locks. However, no durable one-time request key or universal one-time tuple index exists; one-time creation is not the same as returning an existing recurring identity. Do not claim retry-safe exactly-once semantics or link a manually created class to a recurring source because its date/time happens to match.

Provenance gap: current one-time creation/reschedule omits explicit origin, and schema default is LEGACY_UNCLASSIFIED; ordinary edits do not populate manuallyModifiedAt. The resolver-backed materialization path does set GENERATED/version/assignment/source fields. Future new-write provenance hardening is advisable using existing columns, but it must not relabel historical rows or be represented as already implemented.

## Recurring semantics and compatibility

Existing `createSchedule` atomically creates stable schedule + provider-confirmed initial version, but **initial effectiveFrom and anchor are organization-local today**, effectiveTo is open and the create DTO accepts neither selected business start/end nor anchor. It derives one legacy weekday and performs conservative legacy collision checks (monthly day rules can check all weekdays). Do not implement the proposed future start by “create today, then append a future version”: that leaves unintended earlier dates and partial failure risk.

Required extension: initial explicit local effectiveFrom/end/anchor, validated and persisted in the same transaction as the stable schedule. Existing versions already store these fields, so this extension need not change schema. Existing callers can retain documented today/open defaults; new form must submit explicit intent. Preserve legacy compatibility fields without treating them as the new source of truth.

Version append locks organization, group advisory and schedule row. It preserves inherited anchor by default; confirms migration-inferred anchors; changing anchor requires resetAnchor. It rejects backdating before local today, invalid half-open ranges, start ≤ latest version start and overlap with a closed prior range. It can close the previous open interval; it does not replace historical rule payloads. Already scheduled later versions restrict where a new append can go. The API is **not** an arbitrary “edit this and every future session” operation.

## Recurrence support and bounds

| Provider option | Engine representation | Current endpoint fit / limits |
|---|---|---|
| Weekly, multiple weekdays | WEEKLY/WEEKLY_DAYS, mask, interval 1 | Existing normalizer/calculator/version APIs support it; initial chosen start/end need extension |
| Every two weeks | Same rule, interval 2 | Supported; anchor week is Monday-containing anchor, not last save time |
| Every N weeks | Interval 1–52 | Supported; preserve anchor across versions |
| Monthly date | MONTHLY_DAY_OF_MONTH, interval 1–12 | Day 1–31, missing date skipped |
| Monthly ordinal weekday | MONTHLY_NTH_WEEKDAY | First–fifth; missing fifth skipped |
| Last weekday / last day | Distinct MONTHLY_LAST_WEEKDAY / MONTHLY_LAST_DAY | Supported, not equivalent to day 31/fifth weekday |
| Daily | No DAILY enum | All-seven-days weekly interval-1 could be an explicit UI alias; arbitrary daily interval unsupported |
| No end | effectiveTo null | Open rule supported; never unbounded persistence |
| Ends on date | Exclusive effectiveTo next local date | Version schema/API supports; initial creation DTO currently does not |
| After N classes | No persisted count-end condition | Do not expose without separate semantics/model assessment |

Pure recurrence/resolver requests are limited to **56 inclusive local calendar days**. Calendar API is bounded to **7 days**. Legacy generation additionally stays inside the next 56 local days from today. Attendance workspace has its own 31-day/1,000-candidate bound. These are not interchangeable horizons. A rule ending months later or never may be valid; its display loads bounded windows on demand.

DST: recurring spring gap skipped/reported; fall ambiguity follows explicit EARLIER/LATER. Candidate timezone resolution computes local start under each candidate and accepts exactly the version whose UTC interval contains it; zero/multiple candidates produce diagnostics. Instructor assignment uses half-open local-date boundaries. No fallback to current instructor mirror when recurrence assignment is missing. Pauses preserve anchors and produce no catch-up classes.

## Projection, dated persistence and dependent domains

Calendar merges recurring resolver output with persisted session state. Saved `(schedule, sourceOccurrenceDate)` wins before status/instructor filtering; legacy fallback uses schedule/sessionDate conservatively. Cancelled/completed/edited/rescheduled source dates must not reappear as ordinary recurring classes. Navigation/filtering must remain read-only.

`materializeOccurrence` is the existing safe **single expected date** command used for attendance. It checks existing identity first, even cancelled/completed/rescheduled state; verifies expected version/timezone/assignment IDs, resolves within its transaction, checks conflicts, inserts session/history atomically and returns existing/created without changing historical sessions. No roster is created by that command. Taking attendance subsequently explicitly initializes the historical enrollment roster.

Absence recording can reference a verified unsaved recurring date directly; it need not create a session. It retains notice/policy/version evidence and checks exact enrollment intervals. Booking eligibility currently reads **persisted future SCHEDULED leaf sessions**, not every Calendar projection, with compatibility, available credit, capacity and submitted-attendance restrictions. Removing Generate from ordinary UX must not imply that all visible recurring dates immediately become bookable. A separately approved bounded availability/materialization strategy is needed for projected booking destinations; do not use attendance initialization as a workaround.

## Edit, cancel and reschedule protections

- Persisted update only when SCHEDULED; date/time edits blocked once any attendance sheet exists. Instructor-only changes follow current narrower guard; do not claim all edits are universally blocked by attendance.
- Cancellation/reschedule blocked by any attendance sheet. Provider session cancellation integrates audited make-up booking cancellation/credit outcomes when authorized; it is not a plain status toggle.
- Reschedule creates a replacement linked to the cancelled original, preserving canonical root and history; capacity/history triggers constrain booked occurrences. Do not detach the source or reuse a one-time create call as a reschedule.
- Completed/cancelled state retains its history; recurring archive keeps saved classes; pause suppresses rule dates but is not cancellation of saved sessions.
- No existing automatic future-session reconciliation, “entire series” rewrite or complete dated projection-exception API is established. Version changes affect unsaved projections; existing records/absence snapshots remain authoritative. Show the divergence and require separate impact review, not silent deletion/overwrite.

## Conflict/duplication assessment

| Concern | Existing protection | Gap / required treatment |
|---|---|---|
| Instructor vs saved session | One-time/update/reschedule/legacy generation check overlapping SCHEDULED UTC intervals under locks | Reuse; classify conflicts accurately, don't bypass after preview |
| Instructor vs recurring date | Resolver-backed materialization checks bounded related groups/assignments and saved shadows | Ordinary one-time helper uses legacy weekly rows; unify before claiming complete scheduling safety |
| Group vs group occurrence | Resolver reports overlapping expected actual intervals in provided group set | Same group with different instructors/persisted exceptions needs explicit write-time group conflict contract; no global class-group range exclusion |
| Identical recurring occurrence | Source identity partial unique plus schedule/date constraint | Legacy unknown identities must block/review, never guess/backfill from mutable date |
| One-time command retry | In-flight UI lock and same-instructor overlap detection | No durable command key/receipt. Preserve uncertainty; durable idempotency is a distinct backend/schema decision |
| Multiple rules/versions | Effective exclusions and legacy stable-row unique tuple | Version writes are not comprehensive organization-wide future availability checks; conservative legacy uniqueness can overreject |
| No-end future conflicts | Bounded resolver windows, checks on each later write | Cannot certify all future time. State preview horizon and enforce again on later persistence |

Transaction design for any extension must reuse established organization-first, scoped group/schedule and deterministic instructor lock ordering. Resolve/validate inside the same transaction before writing; preview is advisory. All writers that can affect occupancy and class ownership must participate. Do not simply call the resolver's independent snapshot API then insert after its snapshot expires. Preserve DB constraints/triggers and stable reason codes; existing conflicts may be 400 or 409, not one invented universal status.

## Why Generate Sessions remains P0

`generateFromSchedule` reads RecurringSchedule legacy weekday/time, current group instructor mirror and current organization timezone. It does **not** select versioned frequency/interval/multi-weekday, effective bounds, pause intervals or per-occurrence assignments/timezone candidates. It filters every matching legacy weekday, then inserts saved sessions. Existing DST handling/conflict checks and limited horizon do not make that rule selection correct.

Concrete deterministic risk: version rule every other Monday anchored November 16, 2026 should include Nov 16 and Nov 30, not Nov 23. Legacy generation includes all three Mondays. A pause covering Nov 23 or a new Wednesday-only version can likewise be ignored. Monthly rules can produce weekly rows from the representative legacy weekday. Saved wrong-date sessions then take precedence over otherwise correct projections and can enter attendance/absence/booking workflows.

Duplicate nuance: exact same schedule/source/date duplication is mitigated by prechecks, retained unique constraints and skipDuplicates. **Do not claim it invariably creates identical-key duplicates.** Semantically extra/wrong-date classes, missing additional weekdays, different-series or different-instructor duplicates and moved/legacy source uncertainty are separate risks. Existing records are not proof that such a bad write occurred; no mutation reproduction was authorized.

Browser verified the normal pilot's Generate Sessions control/dialog is accessible. Source verifies the registered POST has no version-aware eligibility gate. Recommended decision: remove/disable it in the ordinary creation experience with an honest explanation, and deprecate/gate the backend entry under separately approved work. Merely hiding a button leaves direct callers. A limited legacy path would need explicit proven equivalence (single weekday, interval1, no active/future rule/assignment/timezone divergence, no pauses/unsupported identities) and authorization; this is more complex than a label change. Do not classify or regenerate existing legacy rows to make them fit.

## Backend gaps and migration assessment

Mandatory for full target: atomic initial business start/end/anchor; date-aware read-only assignment/timezone defaults; read-only unsaved-rule preview reusing calculator/resolver; write-time consistent conflict validation; honest projected booking availability; explicit provenance for new writes. Keep existing one-time alternative-instructor capability.

Schema fields already cover effective dates, anchors, weekly/monthly rules, source identities and provenance: **no migration required for those contract/logic/UI improvements**. Native DAILY, after-N-occurrences, durable command deduplication and reconciliation exceptions require separate design; some may need additive schema. No migration is proposed or executed by this stage. Historical empty-install replay limitations and 24-candidate backfill migration remain existing concerns, not an excuse to rewrite applied migration history.

## Preservation status

Read-only baseline covers all 28 application tables, migration history and complete captured schema; all 19 applied checksums and 47 enabled triggers are verified at closure. Existing 19 backup archives and 272 captured old/active/copy client files are hash-checked. Source files, Git state and runtime identities are checked against this task's start. Only three Stage 8B.1 Markdown reports are added. Final evidence: `preservation.json` in the private directory. No dependency install, environment change, process restart, client generation, migration, database write, backup change, stage/commit/push or deployment.
