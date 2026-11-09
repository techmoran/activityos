# Stage 7A — Absence requests and organization policy foundation

## Status and migration gate

Implemented on `main`, starting from clean HEAD `ad40754`. No commit was made.
Migration `20261109080000_absence_policy_foundation` is applied **only** to the
new isolated restore database. The original `activityos.public` remains at the
13 previously applied migrations; this 14th migration is intentionally pending.
Absence endpoints return an explicit HTTP 503 migration-gate message on that
unmigrated database. Existing attendance, reporting and scheduling remain available.
Do not run the original migration without separate approval.

## Schema and migration

New tables/models:

- `organization_make_up_policy_versions` / `OrganizationMakeUpPolicyVersion`:
  organization, unique version number, half-open UTC effective interval, minimum
  notice hours (24 default), eligible source statuses (ABSENT/EXCUSED), immutable
  reserved future-rules JSON, creation time and nullable trusted actor metadata.
- `absence_requests` / `AbsenceRequest`: scoped student and exact enrollment,
  group, canonical source branch, resolved session/time evidence, available
  schedule/timezone/instructor-assignment references, immutable server recording
  and claimed timestamps, applied policy, notice evaluation, workflow/eligibility,
  review and withdrawal metadata.
- `absence_make_up_events` / `AbsenceMakeUpEvent`: append-only lifecycle events,
  previous/new state, reason, evaluation evidence, explicit server event timestamp
  and nullable actor. No actor is fabricated in development mode.

Four new enums define source kind, workflow, eligibility and event type. Existing
AttendanceStatus is reused for the policy status array. The migration changes no
existing table columns or row values; Prisma adds inverse relations on relevant
existing models. Existing composite candidate keys are reused.

Database protections:

- Exact enrollment `(id,organization,student,group)` FK and scoped student/group,
  instructor, session, recurring schedule/version, timezone and assignment FKs.
- Scoped policy and event/request relationships.
- Exclusive SESSION versus RECURRING identity branches.
- Partial unique indexes on organization/student/schedule/source date, or on
  organization/student/root session, across all workflow states.
- Non-overlapping policy periods through GiST exclusion and valid effective dates.
  This reuses `btree_gist` already provided by the existing foundation.
- Notice/status/reason/withdrawal metadata checks and date/state query indexes.
- Immutable policy configurations (only one effectiveTo closure is permitted).
- Immutable canonical source and original notice evidence; legal workflow transitions.
- Absence events reject update, delete and truncate; absence requests and policy
  history also reject deletion/truncation. Existing attendance triggers are unchanged.

The restored database metadata verifies 30 constraints and 14 indexes on the new
tables, with six new enabled protection triggers plus both existing attendance guards.
All DDL is enclosed by BEGIN/COMMIT. No credit, booking, capacity or roster changes
are included. There is no backfill and no policy initialization during migration.

## Source identity and historical eligibility

Persisted recurring sources use the existing immutable sourceOccurrenceDate. Missing
recurring identity is rejected; mutable sessionDate is never substituted. One-time
sources use the root session identity. Legacy one-time provenance requires exactly
one CREATED history record explicitly identifying no recurring schedule; otherwise
it is rejected. Explicit MANUAL_ONE_TIME provenance is supported directly.

Reschedule parent/child traversal is capped at 32 and detects cycles. New notices
against a superseded source require selection of the current replacement. Source
and replacement share the canonical lesson identity, preventing duplicate notices.
An identical-source retry returns the existing request without resetting evidence.

Projected sources use the transaction-aware existing resolver and require exact
expected schedule, timezone and instructor-assignment version IDs. Paused/unresolved
or stale projections are rejected. No class session is materialized to record notice.
Persisted sessions remain authoritative when present; unavailable historical version
references remain null rather than being inferred from current configuration.

Enrollment eligibility is `enrolledAt <= startsAt < endedAt` (open-ended when null).
Zero or multiple qualifying periods are rejected; the client cannot choose an
ambiguous period. Inactive students and transferred/historical periods are supported.
Acknowledgment revalidates occurrence and enrollment, retaining original evidence if
configuration has changed. Notice override cannot bypass those checks.

## Policy and lifecycle

On the first **explicit record-absence command**, if the organization has no policy,
a 24-hour default version is created in the same transaction at that command's
server-recorded timestamp. This is not a guessed historical business start date.
GET and startup never create policies. The explicit policy-version command also
bootstraps the current default when needed, then appends a future version.

Policy changes use organization locking, close the prior open interval and append
configuration. Identical boundary/configuration retries return the existing version;
conflicting/overlapping or retroactive changes are rejected. Old evaluations retain
the originally applied policy even after later versions become active.

On-time means server `recordedAt <= startsAt - minimumNoticeHours`. Claimed timestamps
are stored separately and never prove timeliness; invalid/future claims are rejected.
Snapshots include policy, threshold, cutoff, actual/claimed notice, evaluation time,
source start, attendance verification and result.

- On-time: ELIGIBLE_PENDING_ATTENDANCE until qualifying ended/submitted attendance
  can be verified, then ELIGIBLE at the evaluating command.
- Late: PENDING_REVIEW. Acknowledgment without an explicit lateness override is
  INELIGIBLE. Override requires an audited review reason.
- Positive/nonqualifying or missing student marks on a submitted ended roster:
  INELIGIBLE; the notice override does not change attendance or bypass this conflict.
- No state issues or exposes an available credit.

Workflow: RECORDED -> ACKNOWLEDGED / REJECTED / WITHDRAWN;
ACKNOWLEDGED -> WITHDRAWN. Other transitions conflict. Identical completed review/
withdraw commands are idempotent; different completed decisions/reasons cannot rewrite
history. Original evidence is immutable. Every supported transition emits an event
in the same transaction. Development actor identities remain null.

Writes serialize under organization -> student when needed -> class-group row locks,
sharing existing enrollment/scheduling protocols. GET uses REPEATABLE READ, READ ONLY
transactions. No class-group list service, mirror synchronization or attendance writes
are invoked. Direct privileged writes bypassing application protocols are not a
supported command path.

## API contracts

All responses use `{data: ...}`; errors use the existing error envelope. Clients may
not submit organization, actor, enrollment, trusted recording time or workflow state.

- POST `/api/v1/absence-requests`: studentId, reason, optional claimedNoticeAt, and
  either sessionId or classGroupId/scheduleId/sourceOccurrenceDate with all three
  expected version IDs. Returns `{request,duplicate}`. Duplicate source requests
  retain the existing row, notice and state; POST responses use HTTP 201.
- GET `/api/v1/absence-requests`: optional studentId, classGroupId, state, eligibility,
  fromDate/toDate; default window is organization-local last 30 through next 30 days.
  Maximum 366 inclusive days. Returns items, organization, range and pagination.
- GET `/api/v1/absence-requests/:id`: scoped evidence, policy, display names and audit.
- POST `/:id/review`: decision ACKNOWLEDGED/REJECTED, reason, optional boolean
  overrideNotice (null is invalid).
- POST `/:id/withdraw`: reason.
- GET `/api/v1/organization/absence-policy-versions`: paginated policy history.
- POST the same policy route: future effectiveFrom with an explicit offset/Z,
  minimumNoticeHours, eligibleAbsenceStatuses. This small policy lifecycle API
  supports the version foundation; there is no policy-editor redesign.

Pagination defaults to 1/25; sizes 10/25/50. List filtering precedes database paging;
ordering is startsAt descending then unique ID. Counts and rows share a snapshot.
Future-dated policy intervals become effective by read-time selection, not background
writes. No read path initializes notices, sessions, policies or attendance.

## Provider UI

Calendar persisted/projection dialogs now link to `/absences` with occurrence context.
The server verifies that context; display labels are never trusted persistence fields.
`/absences` provides student selection, reason/optional claim recording, bounded list,
state/date filters and paging. `/absences/[id]` shows eligibility explanations, applied
policy, immutable notice evidence, acknowledgment/rejection/withdrawal and read-only
audit history. Inputs survive errors; in-flight commands are guarded against duplicate
submission and abandoned requests are aborted. Existing Calendar/Attendance actions
remain unchanged. This is not the Stage 7D workspace and has no credit balances.

## Verification

- API unit suite: 112 passing.
- Stage 7A PostgreSQL integration: 23 passing.
- Existing Stage 6A/6B/6C isolated integration: 28/12/15 passing.
- Full web suite: 126 passing.
- Focused mocked Playwright: 15 passing, including desktop/mobile absence recording,
  review and withdrawal plus existing attendance/reporting/calendar regressions.
- API/web lint, TypeScript and production builds pass; Prisma validates and the
  client was generated. Original migration status correctly reports one pending
  migration, not an up-to-date database. git diff --check passes.

Tests cover notice thresholds, claims, concurrent duplicates, projected/no-write
resolution, persisted/one-time/rescheduled identity, unknown legacy rejection,
enrollment boundaries/transfers/re-enrollment/ambiguity, policy versions/overlaps,
legal/idempotent transitions, tenant/FK integrity, null overrides, immutable audit,
pagination and no attendance/materialization side effects. No destructive foundation
teardown or disabled audit trigger was used; synthetic fixtures are retained.
Browser scenarios use synthetic intercepted responses; PostgreSQL tests execute real
queries. No browser scenario submits business changes to the original database.

## Backup, isolated migration and preservation evidence

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/absence-stage7a-20261109T071513Z`.

Fresh full backup: `activityos-full.dump`, 103170 bytes, SHA-256:
`430cfce81cf621206dc497c34389f1873ed2329f37331d0e9b6c3598e850a7c4`.
It was restored without cleaning/deleting existing databases into
`activityos_stage7a_restore_20261109t071513z`. All 15 protected datasets matched before
and after applying ONLY the new migration there. New domain tables remain empty in
that restored copy; constraints/indexes/triggers and applied migration metadata were
verified. Synthetic tests use a separate schema clone:
`activityos_stage7a_test_20261109t071513z`.

Original PostgreSQL 17.11 `activityos.public` still has no new absence tables or new
migration record. Its before/after IDs, complete values and SHA-256 hashes match for
all 15 datasets: 1 organization, 27 students, 6 instructors, 6 groups, 42 enrollments,
6 schedules, 6 versions, 7 assignments, 1 timezone version, 0 pauses, 31 sessions,
35 session-history rows, 7 attendance sheets, 23 attendance records, 37 audit events.
Legacy provenance and the unresolved enrollment discrepancy were not changed.
Existing backups and recovery databases remain intact.

Before any separately approved original deployment, recheck database identity, the
single pending migration, backup/restore evidence and live hashes. If live data has
changed, capture and verify a fresh backup again. Never run reset/db push/seed.

Recovery: retain additive schema/history and disable the new feature or roll back
application code first; existing column shapes remain compatible. If data recovery
is needed, restore the verified archive into a new isolated database, compare its
protected rows, and obtain approval before changing any original connection. No
DROP/down/reset or original overwrite is part of this stage.

## Stage 7B dependencies and limits

Eligibility is a recorded command-time evaluation, not a live credit balance. Credit
issuance must revalidate current source attendance, identity, enrollment and policy
under locks rather than trusting this cached state. Stage 7B must add a credit-issuance
withdrawal guard before enabling credits, and define any further audited eligibility
transitions. No credits, expiry, bookings, capacity changes, roster modifications,
parent self-service or authentication were implemented. Actors remain unavailable
until a trusted server identity exists. Unknown legacy identity stays blocked.

## Changed files

- `prisma/schema.prisma` and the new absence-policy migration.
- `apps/api/src/app.module.ts`; new `apps/api/src/absences/` policy, occurrence,
  request services, controllers, DTOs and evaluation unit tests.
- `apps/api/test/absence-requests.e2e-spec.ts`.
- New web absence route/detail pages, `components/absence-management.tsx` and test,
  `lib/absence-api.ts`, `e2e/absence-management.spec.ts`.
- Existing Calendar component/test and globals.css for scoped entry points/styles.
- This report. No automatic commit or original migration was performed.

## Final Stage 7A acceptance — 2026-11-09

The original database deployment and historical checksum reconciliation have now
completed; the earlier implementation-only verification above is retained as
historical evidence. `activityos.public` is up to date with all 14 successful
migration checksums matching. No migration or schema change was made during this
final UI fix.

The last browser-discovered defect was the shared student selector sending
`status=ALL`, which the student DTO intentionally rejects. Student lookup with
omitted status already returns both active and inactive students in the selected
organization. Historical absence eligibility uses the exact enrollment interval,
so inactive students must remain searchable. `LookupSelect` now omits that sentinel
only for `/students/lookup`, on initial/search requests and Load More. Explicit
ACTIVE/INACTIVE filters remain unchanged. Instructor and class-group lookups still
receive ALL because their omitted-status default is ACTIVE. This also fixes the
historical-student selector in attendance reporting without expanding any API.

Final verification executed:

- Full API unit suite: **113 passed**, 14 suites.
- Stage 7A isolated PostgreSQL integration: **24 passed**, including new lookup
  pagination/search/status-validation/tenant-isolation coverage and existing
  historical inactive enrollment and no-side-effect absence coverage.
- Full web unit suite: **129 passed**, 14 files.
- Focused mocked Playwright absence tests: **2 passed**, desktop and mobile.
- Additional real-browser acceptance: passed against the original API for empty
  absence listing, Calendar context, selector loading, next page, search beyond the
  first 25 students, selection and understandable required-field validation. Only
  GET requests reached the original API.
- Real-browser write acceptance: passed against a separate API on port 4101 using
  `activityos_stage7a_test_20261109t224147z`. The running web UI's API requests were
  redirected to that real isolated API without mocked response bodies. Record,
  acknowledge, withdraw, policy display, immutable audit display and reload all
  passed. All 15 protected isolated datasets matched before/after these commands;
  no attendance, session materialization, enrollment, credit or booking side effects.
- API/web lint and TypeScript, API build, web production build and Prisma validation
  passed. `git diff --check` passed. The final successful checks follow correction
  of an unsupported exact-match option in a newly added Testing Library assertion;
  external browser assertions were corrected for native option visibility and the
  selector's existing debounced search. No production validation was weakened.

Original-database preservation: all 15 protected datasets, the three absence tables,
all migration-history rows and the captured schema inventory remained unchanged.
The absence tables remain empty, attendance audit triggers remain enabled and no
new migration was created. No original business-data write was submitted. All
backups/recovery databases remain intact. Synthetic test audit fixtures were
retained; only the temporary isolated API was stopped. The normal API remains on
port 4000 with its original connection.

Evidence, logs, canonical snapshots and exact dataset hashes:
`/Users/rrishiraj/ActivityOS-backups/absence-stage7a-final-acceptance-20261109T224147Z/`.
The isolated schema restore had one equivalent PostgreSQL CHECK deparse difference
(AND-parenthesis flattening in `absence_policy_notice_check`), explicitly reviewed;
all other inventoried schema definitions matched. This did not affect the original
schema comparison, which remained exact.

No remaining Stage 7A acceptance blocker was found. Known broader limitations remain:
local development has no authentication; unavailable original historical migration
SQL provenance, the occurrence-identity migration's empty-install replay limitation,
and the previously preserved enrollment discrepancy are not resolved by this work.
No Stage 7B feature was implemented. No commit was created.

Recommended checkpoints: first commit the incident record separately as
`docs(db): record migration history reconciliation and deployment verification`;
then commit the coherent Stage 7A migration/schema, API, UI, tests, selector correction
and this report as `feat(absences): add provider absence management and historical student lookup`.
Review exact paths before staging; backups, logs, screenshots, generated clients and
test caches remain outside the candidate commit. Changed/untracked files were
reviewed for credential patterns and generated artifacts; none is intended for inclusion.
