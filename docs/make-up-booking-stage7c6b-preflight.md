# Stage 7C.6B — Pre-deployment approvals and final preflight

Planning and read-only verification, November 11, 2026 America/Los_Angeles.
**This document is a proposed runbook, not an execution record or authorization.**
No original migration, provisioning, runtime restart, client replacement or Git
checkpoint was performed. No tests that write to the original were run.

## Executive decisions

| Decision | Result |
|---|---|
| Source package approval | **GO for application-source review**, using the exact hashed inventory below and excluding credential-bearing development templates from the runtime payload. Final release freeze/checkpoint still needs human approval. |
| Compatibility provisioning | **NO-GO**: 36 directional choices need administrator review; zero pairs are authorized. No provisioning executor has been approved. |
| Controlled loopback-only local pilot deployment | **NO-GO for execution now**; technically rehearsed, but requires source freeze, mapping decision (or explicit booking-disabled scope), fresh backup/restore during maintenance and separate migration/cutover authorization. |
| Public/network-accessible production | **NO-GO**: authentication/RBAC absent, development administration, runtime superuser and default development credentials remain unacceptable for public use. |

Empty-install replay remains blocked. The original-database upgrade is a different,
rehearsed path; that distinction must be acknowledged in deployment approval.

## Current verified original identity and preservation

- PostgreSQL **17.11**, database **activityos**, schema **public**; container
  `activityos-postgres`.
- Demo Dance Academy: `e0fbc43b-b467-4927-9b94-eaf4f8150195`,
  `America/Los_Angeles`.
- Branch **main**, HEAD **e2f6f28** (full HEAD in manifest/evidence).
- 15 successful applied migrations; two historical rolled-back rows unchanged.
  All 15 successful checksums match exact repository bytes. Exactly three pending.
- All **21 application datasets**, complete ID/value hashes, all migration rows,
  schema/function/index/constraint inventories and 21 enabled original triggers match
  the remediation's `original-final` snapshot exactly.
- Counts: 32 sessions, 36 session history, 42 enrollments, 27 students, 6 groups,
  6 instructors, 6 recurring schedules, 6 versions, 0 pauses, 7 assignments,
  1 timezone version, 1 organization, 9 attendance sheets, 27 regular records,
  42 attendance events; six policy/absence/credit/approval datasets remain empty.
- Original Stage 7B installed client: all 18 file hashes unchanged. All 15 existing
  backup archive hashes unchanged; archives were not recreated or overwritten.
- API PID **34259**, cwd `apps/api`, port **127.0.0.1:4000**, health 200.
  Parent Nest watcher **12355** remains paused (`T`). Web listener **44812** is
  `127.0.0.1:3000`, cwd `apps/web`. Docker publishes PostgreSQL only on
  `127.0.0.1:5432`. PIDs are observations, not safe future kill targets.
- No tunnel/reverse proxy is introduced or authorized. Loopback guards are not user
  authentication and do not protect against other local processes.

Current evidence:
`/Users/rrishiraj/ActivityOS-backups/stage7c6b-preflight-20261112T064614Z`.
Retained execution evidence independently checked:
`/Users/rrishiraj/ActivityOS-backups/stage7c6ar-20261112T054344Z`.

This task re-read original data using repeatable-read READ ONLY transactions and
rehashed source/export/logs/client/archive files. It did **not** rerun the 678 tests;
it verified their retained logs, counts, targets and source hashes. The current
application source still matches the tested source. New changes here are documents
and the supplemental manifest only.

## Source approval package

[Exact approval manifest](stage7c6b-deployment-source-manifest.json) contains every
tracked/modified/untracked source path, SHA-256, size, category, imports, workspace
package dependencies, lockfile identity and runtime-inclusion decision. It includes
the previous manifest by hash and excludes only itself to avoid circular hashing.
Its own SHA-256 is retained outside the repository in the evidence directory.

The previous manifest contains **285 files** and has SHA-256
`26ab18fce5c6e4d8110c38ef7ec312b06b10581fa81d0bec330932cb73ed136d`.
Every one matches both this working tree and `source-clean-v2/` in the remediation
evidence. Clean install, isolated client generation, API/web build and tests are
therefore supported by exact-byte evidence, not HEAD alone. HEAD alone lacks the
untracked C5 UI and remediation files.

Verified coverage includes:

- API booking domain/service/controller/DTO/guards, cancellation, credit readers,
  cross-writer locks, attendance participant/roster/reporting/workspace integration,
  AppModule registration and shared organization/error handling.
- Web booking routes/API/types/form/confirmation/management, shell/student entry
  points, attendance UI and shared URL/lookup dependencies.
- Prisma schema, all historical migrations and the three pending SQL files.
- Root/API/web/workspace manifests, `pnpm-lock.yaml`, TypeScript/Nest/Next configuration,
  student-validation workspace package and test fixtures/configuration.
- Current generated client is a deployment **output**, not committed source. Generate
  Prisma **6.19.3** from the frozen schema in a separate release workspace. Do not copy
  the old Stage 7B client or external test pins into the release.
- Node 26.13.0 and pnpm 12.16.1 were used in retained clean-export evidence; package
  manager pin is `pnpm@12.16.1`. No new package/lockfile change is required.

### Secrets/configuration review

No .env, dump, log, private-key, token or generated artifact is proposed as new
source. The scan found existing credential-bearing development examples in
`.env.example:1`, `apps/api/.env.example:1`, and `docker-compose.yml:8`. Their values
are intentionally not reproduced. These defaults are checked-in local-development
configuration, not a secret-management solution; the actual local DB reuses them.
**They are excluded from the proposed runtime release payload** in the supplemental
manifest, while remaining hashed in the complete repository review inventory.
Do not distribute this as a secret-free full-repository archive or claim production
credentials are safe. Source GO is scoped to the application payload with these
exclusions. Existing examples were not edited. Supply approved runtime connection
configuration separately, in memory or a protected existing mechanism, never in logs.

Ignored inventory: node_modules, .next, dist, .turbo, browser results. They are build
outputs/development caches, not deployment dependencies to commit. The tested
export regenerated them. No ignored secret or local pin is required to build.
Static-import inventory plus successful compiler/build resolution establishes source
completeness; the manifest does not claim to be a whole-program dependency analyzer.

### Files requiring Git review

All manifest entries with `state != tracked`, plus the manifest itself, require review.
The exact per-file hashes are in that manifest. Existing modified paths are:

- `apps/web/src/app/globals.css`
- `apps/web/src/components/class-session-attendance.test.tsx`
- `apps/web/src/components/management-shell.tsx`
- `apps/web/src/components/student-credit-balance.tsx`
- `apps/web/src/components/student-details.tsx`
- `apps/web/src/lib/directory-query-state.ts`
- `apps/web/src/lib/management-api.ts`
- `docs/make-up-booking-stage7c.md`

Existing untracked required paths:

- `apps/api/test/attendance-history-protection.e2e-spec.ts`
- `apps/api/test/compatibility-plan.e2e-spec.ts`
- `apps/api/test/helpers/make-up-attendance-fixture.ts`
- `apps/web/e2e/make-up-bookings-isolated.spec.ts`
- `apps/web/src/app/make-up-bookings/page.tsx`
- `apps/web/src/app/make-up-bookings/[id]/page.tsx`
- `apps/web/src/components/booking-confirm-dialog.tsx`
- `apps/web/src/components/make-up-booking-form.tsx`
- `apps/web/src/components/make-up-booking-management.tsx`
- `apps/web/src/components/make-up-bookings.test.tsx`
- `apps/web/src/lib/booking-api.ts`
- `docs/make-up-booking-stage7c6a-readiness.md`
- `docs/make-up-booking-stage7c6a-remediation.md`
- `docs/stage7c-deployment-source-manifest.json`
- `docs/stage7c-pilot-compatibility-dry-run.json`
- `docs/stage7c-pilot-compatibility-input.json`
- `prisma/migrations/20261111200000_make_up_attendance_history_protection/migration.sql`
- `scripts/stage7c-compatibility-plan.mjs`
- `scripts/stage7c-source-manifest.mjs`

New in this preflight (all documentation/approval artifacts):

- `docs/make-up-booking-stage7c6b-preflight.md`
- `docs/stage7c6b-deployment-source-manifest.json`
- `docs/stage7c6b-pilot-compatibility-approval.md`
- `docs/stage7c6b-pilot-compatibility-approval.json`
- `docs/stage7c6b-historical-replay-proposal.md`

Eight modified tracked files and 24 untracked files are expected after this task;
nothing is staged. Preserve all existing changes and review paths explicitly.
No historical SQL differs from HEAD. C1/C4 are already tracked; the new guard is not.

## Compatibility approval matrix

[Human-readable approval sheet](stage7c6b-pilot-compatibility-approval.md) and
[exact pair register](stage7c6b-pilot-compatibility-approval.json) list all 36
source→destination choices, with IDs/names, same-group semantics, existing state,
reason, proposed action and approval status.

All six groups are ACTIVE, but no age range, structured teaching-level equivalence
or provider-approved substitution criteria establish any pair. Descriptions,
instructor IDs and future assignment intervals were inspected; neither matching
instructor nor similar name authorizes interchangeability. Test-like names are not
proof of disposable data. **No ALLOW recommendation is made** and no mapping removal
is proposed. Every proposed action is NONE pending administrator decision.

Same-group permission also needs explicit A→A approval. It never bypasses existing
regular enrollment/duplicate participation, historical roster, capacity, credit or
session checks. Directional permission is not a booking guarantee.

Provisioning remains dry-run only. After an administrator approves exact pairs,
review a fresh `stage7c-compatibility-plan.mjs` result. A separately approved executor
must use organization-first locks, sorted tenant group locks, expected prior-state
assertions and the unique directional key; repeated desired state is NOOP. Disable
or restore a prior enabled state for reversal, never delete mapping/booking history.
There is no provisioning API/executor in the current implementation. Do not hide
this open execution requirement behind an assumed automatic upsert.

## Historical replay assessment

The separate [historical replay proposal](stage7c6b-historical-replay-proposal.md)
records the exact failed migration/assertion and a safe new-install design.
A later forward migration cannot run before an earlier failed historical assertion.
A separate schema-only initialization/baseline track needs approval, complete SQL
objects (not Prisma models alone), fresh-database and future-upgrade tests. No
migrate resolve, checksum rewrite or fake legacy records are proposed here.

The failure affects any replay lacking the exact 24 original candidates, not only
an empty DB. Original upgrade is independently rehearsed and does not rerun this
already-applied migration. Deferral is acceptable only for the original local-upgrade
scope with explicit acknowledgement; new-install support remains NO-GO.

## Retained migration/functional evidence verified

| Pending migration, in required order | Exact SHA-256 |
|---|---|
| `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| `20261111200000_make_up_attendance_history_protection` | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

Fresh original restore `activityos_c6r_rehearsal_20261112t054344z_v2`:
restore exit 0, normal deploy exit 0, all old rows/17 migration rows preserved,
18 successful migrations plus two rollback rows, 42 protection triggers (40 ordinary,
2 ALWAYS), status up to date. Restore with positive make-up records/events also
preserved all 26 application datasets/schema and both new CASCADE guards.

Current retained tests: 27 + 107 + 58 + 20 + 36 + 24 + 28 + 15 = 315 old PostgreSQL
cases, plus 6 role/attendance protection + 7 planner = **328**; API **168**, web **179**,
real browser **3**, total **678**. Browser tested real isolated APIs/web/DB, including
booking, mixed attendance, cancellation/refund/seat release, historical roster
conflict, mobile navigation and production mutation rejection. Lint, types, builds
and Prisma validation passed on the clean export. Initial harness failures and
empty replay failure remain documented; reruns are not counted twice.

## Proposed controlled deployment runbook — DO NOT EXECUTE YET

### 1. Preconditions, approvals and release preparation

Obtain dated approval of: frozen source manifest/hash and included/excluded paths;
loopback single-operator scope and security limitations; exact three migration hashes;
write-free maintenance/downtime and targeted runtime shutdown; compatibility pairs
or explicit booking-disabled launch; historical clean-install exception; recovery
operator/decision authority and business-write acceptance boundaries.

Prepare a separate new release directory from the reviewed source. Do not overwrite
working files, old build or installed Stage 7B client. Verify each included source
hash with SHA-256 against the supplemental manifest; retain its own hash externally.
Reject missing, altered or unexpected files; exclude the three development credential
templates and all ignored/generated/configuration secrets. Restore runtime environment
from the verified existing mechanism without printing it. Preserve unrelated NODE_OPTIONS;
reject old Stage 7A/7B client preloads or stale NODE_PATH. Pin installed Prisma 6.19.3.

Install from lockfile and rehearse client generation/build in that release using only
a verified isolated DB configuration; no seeds or lifecycle command with database
writes against the original. Confirm these established commands/scripts:

```sh
pnpm install --frozen-lockfile --offline --package-import-method=copy
pnpm exec prisma validate
pnpm db:generate
pnpm --filter @activityos/api build
NEXT_PUBLIC_API_URL=http://127.0.0.1:4000/api/v1 pnpm --filter @activityos/web build
```

These are future commands in the **release directory**, not this working tree.
A cache miss is a stop/review condition, not permission to change dependencies.
Inspect source/lockfile changes and protected baseline again immediately before work.

### 2. Write-free maintenance and last pre-migration backup

Notify the single operator, close business tabs and stop local integrations. Re-resolve
ports 3000/4000, process cwd, commands and parent tree—never trust old PIDs. After
explicit authorization, gracefully SIGTERM only the verified API child and verified
web supervisor/child. The Nest watcher is paused: do **not SIGCONT it**. After its
child exits, stop only the re-verified paused watcher with SIGKILL if necessary; a
stopped process cannot handle graceful termination without resuming. Capture the
process tree and exact signals. Do not stop PostgreSQL or kill a shared process group.
Confirm ports 3000/4000 have no listeners and no writer sessions/transactions remain.
Keep all other clients offline throughout backup, comparison, migration and acceptance.

The authoritative backup and snapshots must be taken **after quiescence**. An earlier
backup can be rehearsed, but cannot substitute for this final consistent boundary.
Use a fresh non-overwriting path; secure files and never print credentials. Future
example commands, not executed:

```sh
activityos_docker=/Applications/Docker.app/Contents/Resources/bin/docker
activityos_backup_dir="$(mktemp -d /Users/rrishiraj/ActivityOS-backups/stage7c6b-deploy-XXXXXXXX)"
umask 077
"$activityos_docker" exec activityos-postgres pg_dump -U activityos -d activityos --schema=public --format=custom > "$activityos_backup_dir/activityos-public.dump"
shasum -a 256 "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/archive.sha256"
stat -f '%z' "$activityos_backup_dir/activityos-public.dump"
"$activityos_docker" exec -i activityos-postgres pg_restore --list < "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/archive.list"
```

Require every exit code 0; record bytes, UTC timestamp, database identity and all
15 applied/three pending checksums. Retain stderr/stdout in durable separate logs.
Capture all 21 complete application datasets plus migration history and complete
schema/trigger inventory using the retained canonicalization algorithm (READ ONLY,
UTC/ISO, to_jsonb all columns, primary-key order, sorted-key compact UTF-8 JSON with
explicit null and final newline, SHA-256). Record exact old column sets for later
comparison; capture every new-schema table too if anything exists unexpectedly.
Stop on any drift from the approved baseline; do not label it expected automatically.

### 3. Backup restore rehearsal during maintenance

Recheck the archive checksum. Create a **new uniquely named empty** validation DB,
shorter than 63 bytes, with `createdb -T template0`; verify current_database and PG17.11.
Never reuse or delete a recovery DB. Preinstall btree_gist only there. Retain public
schema and omit **only** the exact duplicate `SCHEMA - public` TOC creation entry;
review that one-line TOC difference. Do not broadly filter objects or ignore errors.
Copy the reviewed TOC to a unique container /tmp path, then use:

```sh
# $activityos_validation_db and $activityos_restore_toc are independently verified isolated names.
"$activityos_docker" exec -i activityos-postgres pg_restore -U activityos -d "$activityos_validation_db" --exit-on-error --verbose --no-owner --no-acl --use-list="$activityos_restore_toc" < "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/restore.stdout" 2> "$activityos_backup_dir/restore.stderr"
```

Require exit 0; all 21 row ID/value/hash datasets and original migration rows must
match. Compare schema objects and trigger definitions/enabled states, plus enrollment
and attendance integrity. The known absence-policy CHECK parenthesis deparser change
must be individually proven equivalent; no blanket schema-normalization exception.
Optionally repeat the pending migration chain on this isolated DB with the exact
release; record its post-schema expected additions. Stop if any restore comparison fails.
Do not execute original migration merely because pg_restore --list succeeds.

### 4. Final original identity, migration and transaction checks

Reconfirm activityos.public/17.11/org ID, all applied checksums, exactly three pending,
no unfinished migration or unexpected client transaction, source manifest and baseline.
Prisma status alone does not establish checksum or drift equivalence. Retain independent
SQL/history/schema checks. Never print the DATABASE_URL. No migration SQL is regenerated.

Only after separate execution authorization, in the verified release directory with
the approved original connection environment:

```sh
pnpm exec prisma validate
pnpm exec prisma migrate status
pnpm db:deploy
```

Expected pre-status lists precisely the three pending names above. Normal deploy
executes them lexically in that order; immediately before deploy reject any additional
pending migration. C1 and the guard migration use lock_timeout 5s / statement_timeout
120s; C4 has no local timeout, so supply approved connection-wide PGOPTIONS with those
limits for **every** migration connection as well. DDL requires table locks; the new
TRUNCATE trigger uses strong table locks. Maintenance avoids writer contention but
no fixed downtime is guaranteed. Enum labels are added using reviewed transactional
SQL; legacy ledger validators/readers are replaced intentionally, not data backfilled.
Do not run dev/reset/db push, resolve, manual checksum updates or disable triggers.

Each migration commits separately. On failure, stop and capture migration rows,
PostgreSQL/Prisma logs and actual schema; do not assume the whole chain rolled back,
rerun automatically, or attempt destructive rollback. An unfinished Prisma row may
require a separately reviewed recovery decision even if its SQL transaction rolled back.

### 5. Schema/data postflight before any application use

Require 18 successful migrations, the same two historical rolled-back rows and all
18 successful checksums matching. Preserve all 17 prior migration-history rows by
ID/value; exactly three successful new rows. No other migration may have applied.
Verify all expected C1/C4 tables, enums, ledger columns, indexes, tenant foreign keys,
functions/deferred validators and 42 triggers: 40 O, two A. Original 21 trigger
objects remain enabled unchanged; both new table guards reject TRUNCATE and CASCADE
in the isolated rehearsal, never destructive probes on original.

Compare all original 21 datasets by ID and all pre-existing columns; exclude only
C1's three intentionally added ledger columns, whose old rows must contain NULL.
No original session/history/enrollment/attendance row may change. Confirm new booking,
compatibility and make-up attendance tables are empty before authorized provisioning.
Compare old schema against approved explicit additions/replacements, not an assumed
all-schema equality. Recheck duplicate active enrollment pairs, period metadata,
transfer/student/tenant links, regular attendance enrollment scope, submitted marks,
ledger consistency and current roster conflicts. Stop on any nonzero discrepancy.
Retain old and new manifests with independent hashes.

### 6. Client/build cutover and startup

Regenerate and build **in the release workspace**, leaving the old installation
retained for evidence; generation does not apply migrations. Validate CreditTransactionType
includes CONSUME/RESTORE/FORFEIT and the new booking/make-up attendance models. Ensure
build output and process start timestamps follow generation. Do not allow the old
Stage 7B client to read new ledger values or reuse the old paused watcher.

```sh
pnpm db:generate
pnpm --filter @activityos/api build
NEXT_PUBLIC_API_URL=http://127.0.0.1:4000/api/v1 pnpm --filter @activityos/web build
```

Preserve the approved original database environment without logging it. Local pilot
API uses `NODE_ENV=development`, `MAKE_UP_BOOKING_ADMIN_ENABLED=true` only with explicit
operator approval, because production mode correctly blocks booking mutations. This
is a local development authorization boundary, **not** a production deployment mode.
For the web use its normal production build/start; API and web environments are separate.

```sh
# In separate supervised terminals, cwd = approved release root; no global kill or turbo watcher.
NODE_ENV=development MAKE_UP_BOOKING_ADMIN_ENABLED=true pnpm --filter @activityos/api start
NODE_ENV=production pnpm --filter @activityos/web start
```

API main binds 127.0.0.1:4000; web start script binds 127.0.0.1:3000. Confirm exactly
one intended listener per port, both cwd/commands are the release, no old preload,
no duplicate watcher and no connection/environment drift. Keep PostgreSQL loopback
5432, no reverse proxy, port forward or tunnel. Capture sanitized startup/health logs.
A process-start success alone is not acceptance.

### 7. Read-only smoke checks and original preservation

Use actual read-only endpoint paths, not guessed routes:

- GET `/api/v1/health` → 200.
- GET `/api/v1/make-up-bookings?page=1&pageSize=25` → valid empty paginated response,
  no BOOKING_FOUNDATION_PENDING, no 500.
- GET `/api/v1/make-up-credits?page=1&pageSize=25` and
  `/api/v1/organization/credit-policy-versions` → valid current/empty responses.
- GET `/api/v1/students/{verified-existing-id}/make-up-credit-balance` → valid balance.
- GET `/api/v1/make-up-bookings/{new-random-uuid}` → tenant-safe 404.
- GET `/api/v1/class-sessions/{verified-existing-id}/attendance` → existing sheet
  unchanged; do not initialize/save/submit original records for a smoke test.
- Existing absence/policy read routes and `/api/v1/class-sessions/calendar` with
  valid bounded dates → valid responses; no session materialization.

Do not exercise eligible-sessions with a fabricated credit and expect 200 when
original credits are empty. Do not create credits/policies to manufacture acceptance.
Do not open class-group/instructor list/detail workflows during the preservation
window: their GET paths may synchronize compatibility mirrors. Read-only lookups
skip this synchronization; dashboard/calendar reads have explicit read-only paths.
UI smoke must be traced for its actual requests before claiming no side effects.
Compare all snapshots again after these calls. No original business writes are
approved merely by approving schema/client cutover.

### 8. Isolated functional smoke and compatibility provisioning gate

Run actual booking/credit, idempotency, cancellation/restoration/expiry/forfeit,
capacity/concurrency and attendance initialization→mark→submit→409-repeat workflows
on separately isolated fixtures using the release runtime, never original students.
Recheck immutable history/TRUNCATE, historical roster conflicts, tenant isolation
and production-mode mutation denial. Use guarded separate ports and browser config;
never default Playwright reuse of the original API. Retain committed isolated audit
history; do not delete it to clean fixtures. Compare original again after testing.

Only after separate exact-pair approval and a reviewed executor: run fresh dry-run,
check org/group IDs and expected state, organization-first transaction and sorted
locks, persist approved directional changes idempotently, retain evidence. This is
an authorized **business write**, not part of a read-only smoke check. No current
script has an apply mode. If executor approval is absent, leave compatibility empty
and keep booking operational acceptance blocked. No broad default eligibility.

### 9. Rollback, last safe point and monitoring

**Last straightforward process-only rollback point:** before original schema
migration/client cutover, while old runtime/client/schema are unchanged and writers
remain quiescent. A release build failure before that point leaves the original
untouched; restarting the old API still requires the operator's maintenance approval.

**Last data-loss-free restore boundary:** the verified quiescent backup, only while
no later business/audit/compatibility writes have committed. After migration, the
schema has changed; restarting an old Stage 7B runtime is not assumed safe even if
tables are empty. Prefer keeping service offline and diagnosing/rolling forward.
An old client demonstrably cannot interpret CONSUME. Do not drop new tables, remove
enum labels or rewrite history as an automatic rollback.

The first post-backup write ends guaranteed lossless backup restoration. That includes
compatibility provisioning, policy/credit/booking/attendance writes, lazy GET mirror
synchronization or any external writer—not just a provider clicking Save. Restoring
then would lose new committed records and immutable audit history. Stop writers,
preserve a new incident snapshot, compare IDs/ledger/history and seek explicit
recovery/data-reconciliation approval. Never overwrite an existing recovery database
or disable audit protections. Restore first into a new DB, prove comparisons and
plan a separately approved connection cutover; preserve both old and recovered states.

Monitor startup/HTTP 500s, Prisma enum errors, 400/409/503 rates, lock timeouts,
deadlocks, ledger/booking idempotency, roster conflicts and trigger states. Capture
sanitized logs, operator actions, after-baselines and new committed IDs. Recheck
listener bindings and no accidental watcher/tunnel. No automated destructive repair.

Final acceptance requires all migration/data/schema/trigger checks, correct current
client, read-only original smoke, isolated writes/browser pass, approved compatibility
scope or explicit booking-disabled launch, preserved archives and operator sign-off.
A new backup becomes due once legitimate pilot writes begin. Public deployment
remains a separate blocked milestone.

## Open blockers and exact approvals required

1. Approve the complete source hash package and credential-template exclusions;
   separately authorize a logical Git checkpoint if desired. No commit is authorized here.
2. Complete the 36-pair administrator register (ALLOW/DENY/DEFER), or explicitly approve
   launching with bookings disabled by absent mappings. Approve a controlled executor
   before any original compatibility write; none exists or runs in this task.
3. Acknowledge the clean-install limitation and separate fresh-install remediation;
   approve only the already-rehearsed original-database upgrade scope.
4. Authorize a dated maintenance window, fresh backup/restore verification, exact
   three migrations, targeted API/web shutdown and release/client cutover. That
   authorization is not present in this planning request.
5. Approve local-only development administration/superuser risk temporarily for the
   single-operator pilot; do not interpret that as public production approval.
6. Require fresh pre-execution checks and stop on drift; this report is not a frozen
   backup or proof that a future database state is unchanged.

## Files inspected / changes in this task

Read the Stage 7C implementation, readiness and remediation reports; both source
manifests/export evidence; schema and all three pending SQL files; historical
occurrence SQL; root/API/web package and workspace/build configuration; API bootstrap,
organization context, booking guard/controller/service, credit guard/controller,
calendar/attendance routes, list/lookup mirror behavior; planner/source-manifest
scripts; focused API/web/browser test definitions and retained logs/fixtures; original
read-only snapshots/migration/schema/role/network/runtime/archive evidence. The new
manifest provides the exact path-level reviewed source inventory.

Created only the five documents/manifests listed above. Every pre-existing source,
manifest, migration and report byte is preserved; Git index, branch and HEAD unchanged.
No original writes, backups overwritten, migration applied, runtime restarted, watcher
resumed, generated client replaced, compatibility provisioned, commit or push.
