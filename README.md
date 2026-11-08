# activityos.ai — Provider Dashboard v0.4

A local development application for a fictional dance school. It includes a Next.js provider dashboard, a NestJS REST API, and PostgreSQL accessed through Prisma. Student, instructor, class group, recurring schedule, capacity, and enrollment management are supported. Authentication is not implemented; do not expose this development app to the public internet or use real student information.

## Prerequisites

- Node.js 26 LTS (Node.js 20.9 or later is required by Next.js)
- pnpm 12
- Docker Desktop with Docker Compose

On this Mac, Docker Desktop’s CLI is installed inside the app but is not currently on `PATH`. In a terminal where `docker` reports “command not found,” run:

```sh
export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
```

## Start locally

1. Copy the environment examples:

   ```sh
   cp .env.example .env
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env.local
   ```

2. Start PostgreSQL: `docker compose up -d postgres`.
3. Install dependencies: `pnpm install`.
4. Apply the initial migration and generate Prisma Client: `pnpm db:migrate`.
5. Seed the fictional demo organization: `pnpm db:seed`.
6. Start the dashboard and API: `pnpm dev`.
7. Open [http://localhost:3000](http://localhost:3000). The API runs at [http://localhost:4000/api/v1](http://localhost:4000/api/v1).

The API is the only application component that connects to PostgreSQL. For this local-only milestone it scopes requests to the seeded organization selected by `DEMO_ORGANIZATION_SLUG` (default: `demo-dance-academy`). The browser never supplies organization ownership IDs.

The instructor/class schedule migration adds an organization timezone (default `America/Los_Angeles`) and an empty `recurring_schedules` table. Apply additive migrations to an existing database with `pnpm db:deploy`; this does not reseed or reset existing records. Class and schedule times are weekly local wall-clock times in that organization's IANA timezone.

The v0.5 E1.1 class-session schema stores a session's local date and wall-clock times, timezone snapshot, and UTC instants. A nullable recurring-schedule reference distinguishes one-time sessions, while a unique schedule/date key makes recurring generation idempotent. Session history stores before/after JSON snapshots; `actor_id` remains nullable and is not tied to an account table because authentication is not implemented. The E1.2 API uses Node.js 26's built-in Temporal API (`PlainDateTime.toZonedDateTime` with `earlier` and `later`, then round-trips to the requested local time) to distinguish normal times, nonexistent spring-forward times, and ambiguous fall-back times without a fixed offset or added timezone package. It generates from recurring schedules for a validated range of up to 56 local calendar dates, starting today in the organization's timezone. It creates scheduled occurrences only, skips and reports nonexistent local times, and requires an explicit `EARLIER` or `LATER` choice for ambiguous times. Generation checks conflicts with other active weekly templates and scheduled sessions for the same instructor; adjacent sessions are allowed. Repeated and concurrent generation requests safely reuse the unique schedule/date key. Generated session snapshots remain unchanged when their recurring template is later edited.

Deleting an unreferenced recurring schedule removes the template. Deleting a schedule referenced by generated sessions archives it, preserves those sessions, and keeps the template visible in the archived-schedules list. Archived schedules cannot generate more sessions. Generation and schedule/timezone mutations take an organization row lock, followed by class-group and instructor locks in the documented order, so supported API operations serialize within an organization. Direct database writes that bypass this protocol are outside the application-level conflict guarantee. The endpoint is `POST /api/v1/class-groups/:id/schedules/:scheduleId/generate` with `fromDate`, `toDate`, and optional `ambiguousTimeResolution` (`EARLIER` or `LATER`). Schedule edits do not reconcile already-generated sessions; future-session reconciliation requires an explicit workflow. E1.2 did not include one-time session creation or a session calendar UI; E1.3 adds the one-time session API only.

Timezone changes are validated as IANA identifiers. An organization with any recurring schedules cannot change its timezone; delete its weekly rules first. Schedule strings remain local wall-clock values and are never converted when the timezone changes. Timezone updates and schedule mutations lock the organization row in the same PostgreSQL transaction. Schedule conflict operations then acquire locks in this order: organization row, class-group advisory lock, instructor advisory lock. Instructor reassignment also takes a class-group row lock between the class-group and instructor locks. This serializes supported API writes. Direct database writes that bypass these locks are outside the application-level conflict guarantee.

Class-group capacity updates and enrollment writes run in organization-scoped PostgreSQL transactions. Enrollment create and transfer lock the student row first; operations that also need groups then lock class-group rows, with transfer groups acquired in sorted UUID order. Student status updates use the same student-row lock. Class-group capacity and status updates lock the matching `class_groups` row with `SELECT ... FOR UPDATE` before changing capacity/status. Enrollment writes take that same group lock before counting or changing active enrollment state. **Locking invariant:** future operations must preserve student-then-sorted-groups order whenever they lock both resource types, and all operations that change a group's active enrollment count must lock its row. Application-level locking does not protect against direct database writes or other writers that bypass this protocol.

Enrollment history uses `ACTIVE` and `INACTIVE` periods. Re-enrollment creates a new row; deactivation stores `ended_at` and `end_reason`. Transfers also store the destination enrollment ID. PostgreSQL enforces at most one active enrollment per student/class-group pair with a partial unique index (`status = 'ACTIVE'`). Prisma's schema language does not represent this partial predicate, so the index is maintained in the additive SQL migration and the Prisma model intentionally has no pair-wide `@@unique`. Do not replace it with `prisma migrate dev` output that recreates the old pair-wide uniqueness rule. The initial migration preflight found 32 active rows and no duplicate active pairs.

The local enrollment count was previously reported as 32 and later inspected as 37. The latest five rows were created between 2026-11-02 09:38:33Z and 09:40:31Z; one previously active period was also ended through a transfer, explaining the later active/inactive split. No rows were changed to reconcile the count. The database does not record which user or operation created those rows.

New enrollments and re-enrollment periods require both the student and class group to be active. Deactivation retains the enrollment row. Transfers end the source period with `TRANSFERRED` and link it to the newly created destination period. Students may be actively enrolled in multiple class groups.

### Class session management API (E1.3)

These endpoints are organization-scoped through the local `DEMO_ORGANIZATION_SLUG` setting. Authentication is not implemented, so keep them in local development. Dates and times are local wall-clock values in the organization's IANA timezone; clients do not set `organizationId` or `timeZone`.

- `GET /api/v1/class-sessions` lists sessions with optional `fromDate`, `toDate`, `classGroupId`, `instructorId`, and `status` filters. Dates compare against the stored organization-local calendar date. Results are ordered by date, local start time, then ID. Pagination uses `page` (default 1) and `pageSize` (default 25, maximum 100); response includes `meta.total` and `meta.pageCount`.
- `GET /api/v1/class-sessions/:id` returns the session, group, instructor, source schedule (including archived sources), reschedule links, and ordered history.
- `POST /api/v1/class-sessions` creates one standalone session. The server uses the organization's current timezone and leaves `recurringScheduleId` null.

```json
{
  "classGroupId": "<class-group-uuid>",
  "instructorId": "<instructor-uuid>",
  "sessionDate": "2030-03-04",
  "startTime": "17:00",
  "endTime": "18:00"
}
```

- `PATCH /api/v1/class-sessions/:id` edits only `SCHEDULED` session dates, local times, and instructor. It preserves the ID and recurring-schedule source; omitted fields remain unchanged. Changing an ambiguous fall-back local time requires `ambiguousTimeResolution: "EARLIER"` or `"LATER"`.
- `POST /api/v1/class-sessions/:id/cancel` requires a non-empty `reason`, changes status to `CANCELLED`, and retains the row.
- `POST /api/v1/class-sessions/:id/reschedule` requires replacement `sessionDate`, `startTime`, and `endTime`, with optional `instructorId` (defaults to the existing instructor) and optional DST resolution. It atomically cancels the original, creates a new one-time session ID linked through `rescheduledFromSessionId`, and writes history for both records. It does not change the recurring template or other occurrences.

```http
PATCH /api/v1/class-sessions/<session-uuid>
Content-Type: application/json
{"sessionDate":"2030-03-05","startTime":"17:30","endTime":"18:30"}

POST /api/v1/class-sessions/<session-uuid>/cancel
Content-Type: application/json
{"reason":"Instructor unavailable"}

POST /api/v1/class-sessions/<session-uuid>/reschedule
Content-Type: application/json
{"sessionDate":"2030-03-06","startTime":"18:00","endTime":"19:00","instructorId":"<instructor-uuid>"}
```

Creation, editing, cancellation, and rescheduling append `ClassSessionHistory` entries with before/after snapshots and a null actor until authentication exists. Nonexistent spring-forward local times are rejected for these individual-session operations; ambiguous fall-back times require an explicit resolution. Instructor conflicts are checked against scheduled sessions and unarchived recurring templates; adjacent times are accepted, while cancelled and completed sessions do not block availability. Session writes use organization, class-group, and instructor locks and are serialized with supported schedule/timezone API writes. Direct database writes can bypass application-level conflict checks. Ordinary edits and rescheduling do not reconcile other generated occurrences.

## Useful commands

- `pnpm dev` — run web and API in development mode.
- `pnpm build` — build all workspace applications.
- `pnpm lint` — lint all workspace applications.
- `pnpm test` — run unit tests.
- `pnpm test:integration` — run API integration tests (requires Docker and a migrated, seeded database).
- `pnpm test:e2e` — run the Playwright enrollment, instructor, class-group, and schedule browser flows (requires a migrated, seeded database and the Playwright Chromium runtime).
- `pnpm --filter @activityos/web exec playwright install chromium` — install the Playwright browser runtime once.
- `pnpm db:studio` — open Prisma Studio.
- `pnpm db:reset` — reset the local database and re-seed it (destructive to local database contents).

## Local-only security note

This milestone intentionally has no authentication. It is for local development with synthetic data only. Do not deploy it or place real student information in it until authentication, authorization, privacy, and security controls are implemented and reviewed.

### Recurring occurrence attendance (Stage 6A)

Calendar projections offer **Take Attendance**, followed by explicit confirmation to save or resolve that dated occurrence. Opening details and navigating remain read-only. The existing Attendance page still requires explicit roster initialization; autosave and submission are unchanged.

`POST /api/v1/class-groups/:classGroupId/schedules/:scheduleId/materialize` accepts:

```json
{
  "sourceOccurrenceDate": "2030-01-07",
  "expectedScheduleVersionId": "<UUID>",
  "expectedTimezoneVersionId": "<UUID>",
  "expectedInstructorAssignmentId": "<UUID>"
}
```

The response contains the existing session detail shape, for example (abbreviated) `{ "data": { "session": { "id": "<UUID>", "status": "SCHEDULED" }, "created": true } }`: HTTP 201 for creation, 200 for an existing stable identity. Malformed input returns 400, inaccessible resources 404, and invalid/stale/conflicting occurrences 409 with field errors and a stable `reasonCode`.

The identity is organization + schedule + `sourceOccurrenceDate`, independent of a session's displayed date or schedule version. Existing sessions of every status are returned without mutation. Cancelled/rescheduled sources are never recreated; the UI exposes the linked replacement where available. Unknown legacy identities and collisions with another source identity require review rather than inferred backfill.

Materialization uses one READ COMMITTED transaction: organization row → class-group advisory lock → group row → schedule row → existing session or effective instructor locks. Resolution uses that same transaction, effective metadata and UTC conflict checks; it never synchronizes compatibility mirrors. Session creation and CREATED history (including the resolved timezone-version ID) commit together. Unique/serialization races retry the whole transaction. Direct database writes that bypass the locking protocol are not protected by application locks; existing database constraints remain the final uniqueness/tenant boundary.

Past dates require uniquely resolvable effective history; current mirrors never supply missing history. Calendar suppression recognizes source dates even after a session moves outside the displayed range. The legacy generator only gains identity-aware duplicate protection; its recurrence calculator and existing compatibility behavior remain unchanged.

Write-based verification requires a dedicated PostgreSQL database named `activityos_stage6a_test_*`, with the existing schema installed. Set `DATABASE_URL` securely to that isolated database and set `MATERIALIZATION_TEST_DATABASE` to its exact name, then run:

```sh
pnpm --filter @activityos/api exec jest --config ./test/jest-integration.json --runInBand --runTestsByPath test/occurrence-materialization.e2e-spec.ts
```

The suite checks database identity before creating fixtures. It retains synthetic tenants and append-only audit records and does not disable audit triggers. Never point it at `activityos` or `activityos_backup_restore_test`.
