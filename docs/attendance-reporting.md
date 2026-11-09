# Attendance History & Reporting — Stage 6C

## Git checkpoint and scope

Reviewed the verified Stage 6B changes and committed only those 21 files as
`7da3c0a feat(attendance): add provider attendance workspace`. Stage 6C remains
uncommitted. No schema, migration, attendance-write, enrollment or scheduling change
is part of this implementation.

## Endpoints and contracts

All four GET endpoints return `{ data: ... }`. Required queries are `fromDate` and
`toDate` (YYYY-MM-DD, at most 366 inclusive days); optional `classGroupId` is scoped
to the selected organization. Organization context uses the existing development
slug selection, never a client-supplied organization ID.

- `/api/v1/attendance/reports/summary`: context and provider metrics.
- `/api/v1/attendance/reports/class-groups`: context, `items` containing group IDs,
  current names and metrics, and `pagination`.
- `/api/v1/students/:id/attendance/history`: context, current student identity/status,
  `summary`, `summaryScope: SAVED_ROSTER_HISTORY`, paginated `entries` with exact
  enrollment IDs and persisted session/sheet/status/provenance fields. Cross-tenant
  or missing students return 404. Uninitialized rosters are never inferred.
- `/api/v1/attendance/reports/trends`: context, `grouping=week|month` (default week),
  zero-filled `buckets` and metrics. Each bucket includes its complete calendar
  `bucketStart/bucketEnd` and clipped inclusive `rangeStart/rangeEnd`.

Comparison and history accept `page` (1) and `pageSize` (25; 10/25/50 supported).
Pagination metadata is `{page,pageSize,totalRecords,totalPages}` inside the data
object. Out-of-range pages clamp to the final valid page. Comparison ordering is
current name then group UUID; history ordering is UTC start descending, session ID,
record ID. Summaries cover the entire filtered dataset, independently of pagination.

Context includes organization, optional selected-group label, `reportingTimezone`,
`range` with UTC `startsAt/endsBefore`, fixed `asOf`, and
`metricPolicy: ENDED_SUBMITTED_NONCANCELLED_V1`. All dates use the organization's
current reporting timezone; effective session timezone/local dates remain distinct.

## Metric policy

- Session window: persisted `startsAt` in `[local fromDate midnight, local midnight
  after toDate)`. PostgreSQL resolves DST boundaries.
- Due: noncancelled persisted sessions with `endsAt <= asOf`.
- Official records: due sessions with SUBMITTED sheets; use their saved roster rows.
- Attendance numerator: PRESENT + LATE; denominator: PRESENT + LATE + ABSENT.
  EXCUSED contributes to its own count, not the denominator. `rate` is a 0–1 ratio.
- Submission completion: submitted due sessions / due sessions.
- Zero denominator: null, displayed N/A. Submitted empty rosters complete a session
  but add no attendance denominator.
- `submittedSessions` counts all submitted sheets in the window. Cancelled submitted
  and early/ongoing submitted counts are separately exposed; both are excluded from
  official attendance/completion. `sessionsRequiringAttendance` is due minus submitted due.
- A submitted sheet with null marks emits `SUBMITTED_UNMARKED_RECORDS`. Known status
  counts remain visible, nulls never become ABSENT, and affected official aggregate
  rates return null with `attendance.valid=false`. Unaffected official aggregates
  can remain valid even if a diagnostic concerns a cancelled/early sheet.
- Provider rates aggregate raw counts, never averages of group percentages.

Current submitted snapshots are authoritative. Draft corrections/events are not
counted as additional attendance. Names are current labels, not historical name
snapshots. Inactive students/groups remain included. Cancelled sources and replacement
sessions remain distinct; moved sessions use actual persisted instants. Legacy
provenance and nullable recurring identity are returned as stored, never guessed.

## Read path and performance

Each response uses one REPEATABLE READ, READ ONLY transaction with fixed `asOf`.
A shared parameterized SQL cohort selects scoped sessions by indexed UTC boundaries,
aggregates saved records by sheet once (`AS MATERIALIZED`), and joins those grouped
counts to sessions. This avoids multiplying session totals by roster size or fetching
attendance separately per session. Comparison counting avoids roster aggregation;
list pagination is database-side. Trend buckets use the same cohort and timezone.

No resolver, materialization, attendance initialization/submission, current enrollment
reconstruction, or compatibility-mirror synchronization is called. No new index was
needed. On the retained isolated fixture (60 groups, 600 sessions, 12,000 records),
final EXPLAIN ANALYZE evidence shows a single grouped roster pass and approximately
5 ms database execution for the shared-cohort aggregation; measured full summary HTTP
requests were approximately 127–148 ms. These are local measurements, not production
capacity guarantees. Fresh isolated-table statistics were collected only on test databases.

## UI

`/attendance/reports` adds Workspace/Reports navigation to the existing attendance
area. It provides Last 30 days/This month/This year/custom dates, searchable group
and student lookups including inactive entities, official rates, completion, status
breakdowns, group comparison, accessible weekly/monthly trend tables, and saved student
history with attendance drill-down. Dates, grouping, selections, page size and separate
group/history pages are URL-backed and preserve unrelated parameters.

Fetches abort on filter changes and ignore late responses. Loading, empty, error,
retry and manual refresh states are provided. Longer-period operational links narrow
the workspace to the last 31 days, respecting Stage 6B's range limit. Existing attendance
initialization/autosave/submission and Stage 6A confirmation semantics are unchanged.

## Verification

- API unit tests: 109 passing.
- Stage 6C isolated PostgreSQL tests: 15 passing.
- Existing Stage 6A materialization integration: 28 passing.
- Existing Stage 6B workspace integration: 12 passing.
- Full web unit suite: 119 passing.
- Focused mocked Playwright: 13 scenarios (reports, workspace, attendance, recurring
  materialization and click-to-create), including desktop/mobile.
- API/web lint, TypeScript and production builds pass. Prisma validates; 13 migrations
  are applied/up to date. No migration was run. `git diff --check` passes.

Integration tests guard database names and PostgreSQL 17 before creating synthetic
fixtures. They retain fixtures/audit events and never disable audit triggers. Tests
cover weighted counts, malformed marks, empty/early rosters, transfers at exact
boundary instants, re-enrollment, current names, inactive entities, cancellation,
rescheduling, moved sessions, DST, differing zones, leap days, partial buckets, ranges,
pagination, tenant isolation, read-only preservation and concurrent count/list snapshots.
The destructive attendance-foundation teardown was not run.

Evidence is outside the repository:
`/Users/rrishiraj/ActivityOS-backups/attendance-stage6c-20261109T062723Z`.
The dedicated reporting test database is `activityos_stage6c_test_20261109t062723z`.
Regression suites use their explicitly guarded retained Stage 6A/6B test databases.
Browser tests use mocked synthetic responses; PostgreSQL integration tests use actual
queries. The normal API summary was also exercised read-only and returned HTTP 200.

Original `activityos.public`, PostgreSQL 17.11, matched all 15 before/after canonical
ID/value/SHA-256 datasets: 1 organization, 27 students, 6 instructors, 6 groups,
42 enrollments, 6 schedules, 6 versions, 7 assignments, 1 timezone version, 0 pauses,
31 sessions, 35 session-history rows, 7 attendance sheets, 23 records, 37 audit events.
No original data, recovery database, backup or audit trigger was changed. The unresolved
enrollment provenance discrepancy remains untouched and is not reconciled here.

## Files

API additions: `attendance-reporting.controller.ts`, `attendance-reporting.service.ts`,
`attendance-reporting.service.spec.ts`, `dto/attendance-report-query.dto.ts` under
`apps/api/src/attendance`, and `apps/api/test/attendance-reporting.e2e-spec.ts`.
Registration: `apps/api/src/app.module.ts`.

Web additions: `app/attendance/reports/page.tsx`, `components/attendance-reports.tsx`,
`components/attendance-reports.test.tsx`, `components/attendance-navigation.tsx`,
`lib/attendance-reports-api.ts`, `lib/attendance-reports-query.ts` under `apps/web/src`;
`apps/web/e2e/attendance-reports.spec.ts` and synthetic fixture
`apps/web/test-fixtures/attendance-reports.ts`.
Existing web changes: workspace navigation and `app/globals.css` styling.

## Remaining limitations

Each endpoint is snapshot-consistent; separate HTTP panels do not share one cross-request
transaction. Refresh rereads the panels. Large multi-year exports, correction/reopening,
point-in-time reconstruction, immutable name/teacher labels, actor attribution and new
authentication are outside Stage 6C. Existing instructor-only session edits remain
possible. No attendance reports generate classes, infer absences from missing rosters,
reconcile legacy identities or repair enrollment history.
