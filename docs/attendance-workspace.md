# Attendance workspace (Stage 6B)

`/attendance` combines saved sessions and virtual recurring dates. It never initializes
attendance or persists projections on load. The existing attendance editor remains the
only roster/draft/submission workflow. Projected dates use the shared Stage 6A confirmation
and materialization coordinator, then navigate using the returned session ID. Stale
projection conflicts require refresh and renewed confirmation.

## Read contract

`GET /api/v1/attendance/workspace` returns `{ data: { organization, selectedClassGroup,
timeZone, range, asOf, entries, summary, pagination, diagnostics } }`.

Queries: `fromDate`, `toDate` (YYYY-MM-DD; defaults to organization-local today),
`classGroupId`, `attendanceState=ALL|NOT_STARTED|DRAFT|SUBMITTED`,
`entryType=ALL|PERSISTED|PROJECTED`, `scheduleStatus=ALL|SCHEDULED|COMPLETED|CANCELLED`,
`attention=ALL|NEEDS_ATTENTION`, `page` (1), `pageSize` (25; 10/25/50 allowed).
At most 31 inclusive calendar days and 1,000 merged candidates are allowed. Exceeding
bounds returns field-specific HTTP 400, never a silently truncated success. Large source
identity or group sets also require a narrower range/group filter.

One REPEATABLE READ, READ ONLY transaction reads organization metadata, UTC bounds,
resolver configuration, saved source identities, attendance sheets and batched roster
counts. The resolver uses that transaction, not its independent public snapshot API.
Organization-local midnight bounds are resolved by PostgreSQL's timezone database.
A two-day local candidate buffer accommodates effective timezones differing from the
reporting zone; UTC start instants select the final reporting range. Each row retains
its effective local date/time, timezone and UTC instants.

Saved `(schedule, sourceOccurrenceDate)` identities suppress virtual dates before
workflow/source filtering, including cancelled and moved sources outside the reporting
window. For legacy unknown source dates, the existing Calendar's conservative
schedule/sessionDate suppression remains; no legacy provenance is inferred or repaired.
Saved sessions are never classified, updated or reconciled by this endpoint.

Sheet reads and record aggregation are batched, not per-row attendance detail calls.
Uninitialized/projected counts are null; an initialized empty roster is 0/0 and remains
DRAFT. Historical roster records determine counts, not current enrollment counts.

All summaries cover the complete filtered set **before pagination**. Stable ordering is
UTC start instant then unique entry ID. Out-of-range pages clamp to the last valid page.
Scheduling status, attendance status, source and timing are separate fields. Projects
have null attendance state and are not included in persisted NOT_STARTED filtering.
Additive buckets use precedence: CANCELLED, PROJECTED, SUBMITTED, DRAFT,
NEEDS_ATTENDANCE, UPCOMING, IN_PROGRESS_NOT_STARTED. `needsAttentionCount` is a separate,
non-additive count of ended, persisted, noncancelled, nonsubmitted sessions. Overdue drafts
therefore appear in both Draft and Needs attention indicators. Completed sessions need
attendance if not submitted; submitted sheets retain their attendance state even if cancelled.

## Navigation and concurrency

Filters/pagination are URL-backed and preserve unrelated parameters. The client aborts
superseded requests and ignores late responses; focus and manual Refresh reread the
snapshot. Existing attendance pages recheck authoritative state on arrival. Calendar
session details are opened via `/class-sessions?sessionId=<UUID>`, not an invented detail route.
Permanent assignments, recurrence, generation and attendance write semantics are unchanged.

## Testing and limits

The isolated PostgreSQL suite requires `ATTENDANCE_WORKSPACE_TEST_DATABASE` matching
DATABASE_URL and starting with `activityos_stage6b_test_`; PostgreSQL 17 is checked before
fixtures. Synthetic tenants/audit fixtures are retained; no audit triggers are disabled.
Browser coverage uses intercepted synthetic API responses, while the integration suite
executes actual PostgreSQL queries. This is not a real-API browser end-to-end claim.

Existing organization/start, group/start and attendance sheet/record indexes are reused.
The current small development dataset legitimately produces sequential scans in EXPLAIN;
large multi-tenant workloads still need representative performance measurements. The
shared resolver loads version/assignment/pause snapshots for bounded groups, so very
large schedule histories may need further server-side preflight limits in a future stage.
No schema changes or migrations are part of Stage 6B. Authentication, corrections,
reopening submitted attendance and Stage 6C are outside this implementation.

## Implementation files

- API: `apps/api/src/attendance/attendance-workspace.controller.ts`,
  `attendance-workspace.service.ts`, `attendance-workspace.service.spec.ts`,
  `dto/list-attendance-workspace.dto.ts`; registration in `apps/api/src/app.module.ts`;
  isolated suite `apps/api/test/attendance-workspace.e2e-spec.ts`.
- Web route: `apps/web/src/app/attendance/page.tsx`; component
  `apps/web/src/components/attendance-workspace.tsx` and its test;
  `apps/web/src/lib/attendance-workspace-api.ts`, `attendance-workspace-query.ts`.
- Shared Stage 6A action: `apps/web/src/components/occurrence-attendance-action.tsx`;
  Calendar integration and deep-link regression in `class-sessions-calendar.tsx` / test.
- Navigation: `management-shell.tsx` / test, Overview `apps/web/src/app/page.tsx`,
  active navigation in `class-session-attendance.tsx`; workspace styles in `globals.css`.
- Browser coverage: `apps/web/e2e/attendance-workspace.spec.ts`.

## Verification evidence

API unit suite: 105 passing tests. Dedicated PostgreSQL workspace suite: 12 passing
integration tests, including snapshot consistency during concurrent roster initialization,
biweekly/monthly rules, source suppression, DST reporting bounds, tenant isolation,
record aggregation, candidate limits and unchanged scoped snapshots.
Web suite: 111 tests; focused workspace, Calendar creation, recurring materialization
and attendance browser scenarios: 11. Browser scenarios use synthetic mocked API responses.
API/web lint, TypeScript checks and production builds passed; Prisma validation passed,
13 migrations are applied, and `git diff --check` passed. No migrations were applied here.

The dedicated test database is `activityos_stage6b_test_20261108t011447z` on PostgreSQL 17.
Synthetic fixtures are intentionally retained without disabling append-only triggers.
The development database is PostgreSQL 17.11, `activityos.public`, organization
`e0fbc43b-b467-4927-9b94-eaf4f8150195`. All 15 protected datasets matched by columns,
IDs, row values and canonical SHA-256 digests before and after verification:
31 sessions, 35 history rows, 42 enrollments, 6 schedules, 6 versions, 7 instructor
assignments, 1 timezone version, 0 pauses, 6 groups, 6 instructors, 27 students,
1 organization, 7 attendance sheets, 23 attendance records and 37 audit events.
These are the live baseline counts; earlier milestone counts are not substituted.
The unresolved enrollment provenance discrepancy is preserved, not reconciled.

Snapshots, canonicalization script, manifest comparisons, migration status and query
plans are retained outside the repository at
`/Users/rrishiraj/ActivityOS-backups/attendance-stage6b-20261108T011447Z`.
No development/recovery records, schema or migrations were modified. No commit was made.
