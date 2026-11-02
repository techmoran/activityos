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

The instructor/class schedule migration adds an organization timezone (default `America/Los_Angeles`) and an empty `recurring_schedules` table. Apply additive migrations to an existing database with `pnpm db:deploy`; this does not reseed or reset existing records. Class and schedule times are weekly local wall-clock times in that organization's IANA timezone. Individual class sessions are not generated.

Timezone changes are validated as IANA identifiers. An organization with any recurring schedules cannot change its timezone; delete its weekly rules first. Schedule strings remain local wall-clock values and are never converted when the timezone changes. Timezone updates and schedule mutations lock the organization row in the same PostgreSQL transaction. Schedule conflict operations then acquire locks in this order: organization row, class-group advisory lock, instructor advisory lock. Instructor reassignment also takes a class-group row lock between the class-group and instructor locks. This serializes supported API writes. Direct database writes that bypass these locks are outside the application-level conflict guarantee.

Class-group capacity updates and enrollment writes run in organization-scoped PostgreSQL transactions. Enrollment create and transfer lock the student row first; operations that also need groups then lock class-group rows, with transfer groups acquired in sorted UUID order. Student status updates use the same student-row lock. Class-group capacity and status updates lock the matching `class_groups` row with `SELECT ... FOR UPDATE` before changing capacity/status. Enrollment writes take that same group lock before counting or changing active enrollment state. **Locking invariant:** future operations must preserve student-then-sorted-groups order whenever they lock both resource types, and all operations that change a group's active enrollment count must lock its row. Application-level locking does not protect against direct database writes or other writers that bypass this protocol.

Enrollment history uses `ACTIVE` and `INACTIVE` periods. Re-enrollment creates a new row; deactivation stores `ended_at` and `end_reason`. Transfers also store the destination enrollment ID. PostgreSQL enforces at most one active enrollment per student/class-group pair with a partial unique index (`status = 'ACTIVE'`). Prisma's schema language does not represent this partial predicate, so the index is maintained in the additive SQL migration and the Prisma model intentionally has no pair-wide `@@unique`. Do not replace it with `prisma migrate dev` output that recreates the old pair-wide uniqueness rule. The initial migration preflight found 32 active rows and no duplicate active pairs.

The local enrollment count was previously reported as 32 and later inspected as 37. The latest five rows were created between 2026-11-02 09:38:33Z and 09:40:31Z; one previously active period was also ended through a transfer, explaining the later active/inactive split. No rows were changed to reconcile the count. The database does not record which user or operation created those rows.

New enrollments and re-enrollment periods require both the student and class group to be active. Deactivation retains the enrollment row. Transfers end the source period with `TRANSFERRED` and link it to the newly created destination period. Students may be actively enrolled in multiple class groups.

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
