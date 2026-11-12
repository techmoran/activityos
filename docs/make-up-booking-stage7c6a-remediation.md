# Stage 7C.6A-R — Deployment-readiness remediation

Verified November 11, 2026, America/Los_Angeles (evidence timestamps November 12 UTC).
Source audit: [Stage 7C.6A](make-up-booking-stage7c6a-readiness.md).

## Decisions

| Gate | Decision |
|---|---|
| Controlled local single-operator pilot | **CONDITIONAL GO for deployment preparation**, not permission to deploy. The technical fixes and existing-database upgrade rehearsal pass. Operational booking acceptance still requires administrator-approved directional compatibility mappings. |
| Network-accessible production | **NO-GO**: no production authentication/RBAC, runtime database role is superuser, and development administration must not be exposed publicly. |
| Stage 7C.6B execution now | **NO-GO** until the reviewed source checkpoint, pilot mapping decisions, fresh backup/restore and cutover scope receive explicit authorization. No original deployment or restart occurred here. |
| New installation by replaying all historical migrations into an empty database | **NO-GO**: a pre-existing data-specific occurrence-identity migration prevents empty replay. It needs a separately designed, truthful initialization/baselining procedure; historical SQL was not edited. |

The original-database upgrade path is verified separately from empty initialization.
The pending three-migration chain passes on a fresh original-data restore. Compilation
alone is not the basis of these decisions.

## Evidence and preservation

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7c6ar-20261112T054344Z`.

Original identity: PostgreSQL **17.11**, `activityos.public`, Docker
`activityos-postgres`; Demo Dance Academy
`e0fbc43b-b467-4927-9b94-eaf4f8150195`, `America/Los_Angeles`.
Branch `main`, HEAD `e2f6f28`; no Git index changes, commit or push.

`original-before/` and `original-after/` contain complete canonical rows, manifests
and schema inventories. Canonicalization uses a repeatable-read READ ONLY transaction,
UTC, ISO DateStyle and extra_float_digits=3; PostgreSQL `to_jsonb` for every column,
rows ordered by primary-key `id`; Python JSON serialization uses sorted keys,
UTF-8, ensure_ascii=False, compact separators and one final newline; SHA-256 over
those exact bytes. NULL is JSON null; timestamps/numerics are serialized by PostgreSQL.
The retained `helpers.py` reproduces this algorithm.

All **21 application datasets**, every original migration-history row, schema,
constraints, function definitions and 21 original enabled triggers match exactly.
The original 15 successful migration checksums match the repository; two historical
rolled-back rows remain intact. Three migrations remain pending on the original.

| Dataset | Count | Dataset | Count |
|---|---:|---|---:|
| organizations | 1 | students | 27 |
| instructors | 6 | class_groups | 6 |
| enrollments | 42 | recurring_schedules | 6 |
| recurring_schedule_versions | 6 | recurring_schedule_pauses | 0 |
| organization_timezone_versions | 1 | class_group_instructor_assignments | 7 |
| class_sessions | 32 | class_session_history | 36 |
| attendance_sheets | 9 | attendance_records | 27 |
| attendance_events | 42 | absence_requests | 0 |
| absence_make_up_events | 0 | organization_make_up_policy_versions | 0 |
| make_up_credits | 0 | credit_transactions | 0 |
| legacy_credit_policy_approvals | 0 | | |

All 276 pre-existing source-file byte hashes remain unchanged. All 18 installed
original Stage 7B client files and all 15 existing backup archive hashes remain
unchanged. API PID 34259 still serves port 4000 with health 200; watcher 12355
remains paused (`T`). Neither was restarted, replaced, resumed or reconfigured.
The historical enrollment provenance exception remains unresolved and untouched.

## A. History protection

Added only `20261111200000_make_up_attendance_history_protection`:

- Transactional forward migration; lock_timeout 5s, statement_timeout 120s.
- Adds function `reject_make_up_attendance_truncate()` (SQLSTATE 55000).
- Adds BEFORE TRUNCATE, FOR EACH STATEMENT guards to
  `make_up_attendance_records` and `make_up_attendance_events`.
- Enables both new triggers ALWAYS, including replication-role execution.
- No row changes, backfill, model changes, old-trigger alterations or historical
  migration edits. Legitimate inserts and draft marks remain supported.
- Both direct and CASCADE routes are blocked. PostgreSQL first rejects a direct
  truncate of a referenced records table without its dependent event table with
  SQLSTATE 0A000; including dependents or CASCADE reaches the new 55000 guard.
- Existing event UPDATE/DELETE protections and submitted-record protections are
  retained. Make-up record identity changes/deletion remain rejected.

Three role cases use the real runtime superuser, a granted non-owner non-superuser
runtime role, and a non-superuser table owner. Temporary role grants, ownership
changes, test edits and failure probes roll back. Even granted TRUNCATE permission
cannot bypass an installed guard. A separate replication-role test proves ALWAYS.

**Threat boundary:** owners/superusers can disable/drop triggers or change schema;
ALWAYS is not immunity from a hostile administrator. The current local runtime role
is superuser. Public deployment needs a non-owner, non-superuser role without DDL or
TRUNCATE privileges, separately controlled migration ownership, authentication/RBAC
and deployment/network hardening. No roles or privileges on the original changed.

## B. Deployment source completeness

[Source manifest](stage7c-deployment-source-manifest.json) records the exact HEAD,
all source paths, SHA-256, byte lengths, tracked/modified/untracked state, source/test/
documentation categories, static imports, workspace dependencies and lockfile paths.
Static imports are an inventory; TypeScript and builds prove actual resolution.
The manifest excludes itself to avoid circular hashing.

Reproduce from repository root:

```sh
node scripts/stage7c-source-manifest.mjs create /absolute/new/nonexistent/export
node scripts/stage7c-source-manifest.mjs verify
```

The export starts with `git archive HEAD`, overlays the exact manifest bytes and
contains no Git directory, credentials, node_modules or build output. This task used
`source-clean-v2/` inside the evidence directory. It installed with
`pnpm install --frozen-lockfile --offline --package-import-method=copy`, validated
Prisma, generated the client **only in the export**, and built/tested API and web.
No external generated-client pin was needed for these builds/tests. Copy import
mode avoids altering the original client's package files through shared hard links.
No package/dependency/lockfile change was required.

Ignored inventory consists of node_modules, dist, .next, .turbo and browser test
results. These are generated/development artifacts, not missing deployment source.
Connection environment is supplied in memory; no .env was created or exported.
No backup, log, private key, environment secret or generated client belongs in a commit.

Future reviewed checkpoint must include **all** manifest entries whose state is
`modified-required` or `untracked-required`, plus the manifest itself. This includes
pre-existing C5 routes/components/tests and the C6A audit report; HEAD alone still
omits them. The exact path list is in the final manifest rather than an abbreviated
list that could conceal a dependency.

## C. Controlled pilot compatibility procedure (dry run only)

Added `scripts/stage7c-compatibility-plan.mjs`, input template
`docs/stage7c-pilot-compatibility-input.json` and reviewed output
`docs/stage7c-pilot-compatibility-dry-run.json`.

The planner has **no write/apply mode**. Its transaction is RepeatableRead READ ONLY.
It checks database/schema/version, explicit organization UUID and both group IDs in
that organization, with bounded queries (100 mappings, at most 500 groups). It emits
INSERT_DIRECTION, ENABLE_EXISTING, DISABLE_EXISTING or NOOP plus prior ID/state/
updated_at and reversal instructions. Reverse direction is never inferred.

The actual pilot has six groups and zero compatibility rows; the original has not
received C1. The dry run reports `migrationRequired=true`, zero proposed changes
and `mappingDecisionsRequired=true`. No authoritative permitted class pairs were
available. **Administrator selection/approval of exact source and destination IDs is
required**; names, activity similarity and a broad allow-all are not authority.
There is no existing organization administration endpoint to provision these pairs.

Proposed separately authorized execution procedure:

1. Administrator supplies explicit directional UUID pairs and ENABLE/DISABLE intent,
   expected database/organization and reason; review the dry-run output and hash.
2. After approved schema deployment, rerun the planner and approve its exact diff.
   Any missing pair, inactive destination or changed prior state is reviewed.
3. A reviewed executor must begin one transaction, lock the organization first
   (matching booking writers), then organization-scoped groups sorted by UUID,
   then compatibility rows in sorted source/destination order. Re-read group scope
   and compare expected ID/enabled/updated_at; fail the whole transaction on drift.
4. Preserve `(organization, source, destination)` natural-key uniqueness. Insert only
   missing enabled pairs; existing desired state is NOOP, otherwise update enabled
   only. Do not delete/replace rows. A repeated identical approved plan is idempotent;
   unexpected concurrent state requires a new preview, not an unreviewed upsert.
5. Retain approved input, pre/post rows, affected IDs, expected count and transaction
   outcome. This is an administrative procedure, not a new public API.
6. Reverse only the approved changes: disable newly inserted directions, or restore
   a prior enabled value after checking no intervening edits. Preserve mapping IDs
   and booking references. Existing bookings are not retroactively cancelled.

No executor was implemented and no original mapping was inserted or enabled.
Seven isolated planning tests prove successful reads, search-independent full bounded
group scope, unchanged rows, one-way proposals, idempotent previews and invalid /
cross-tenant/database rejection.

## D. Migration and restore evidence

| Migration | SHA-256 |
|---|---|
| 20261111010000_make_up_booking_foundation | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| 20261111120000_make_up_attendance_participation | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| 20261111200000_make_up_attendance_history_protection | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

Fresh isolated clone: `activityos_c6r_rehearsal_20261112t054344z_v2`.
A read-only original pg_dump stream was held in memory; no existing archive was
written/overwritten. Restore omitted only duplicate public-schema creation and
preinstalled btree_gist; --exit-on-error --no-owner --no-acl succeeded. All source
application rows matched before migration. One known PostgreSQL CHECK deparser
parenthesis normalization of three AND terms was explicitly compared as equivalent;
it is recorded in `schema-deparser-normalization.json`, not silently ignored.

Normal `pnpm db:deploy` applied exactly C1, C4 and the new guard, exit 0. Prisma status
is up to date on that clone: 18 successful migrations, two historical rollback rows.
All 17 old migration-history rows remain exact. Existing data, historical enrollment
references and original trigger definitions are preserved; new tables empty there,
ledger new columns null on old rows. There are **42 protection triggers**, 40 ordinary
and two ALWAYS. Only approved schema additions occurred.

A second restore after positive API/guard tests:
`activityos_stage7c6r_test_restore_v2_111112`. All **26 application datasets**, complete
rows, migration history and schema inventory match its source test database exactly.
It contains three make-up records and nine make-up audit events (including submitted
history); both ALWAYS guards survive restore, and both CASCADE probes are rejected.
Regular attendance guards remain installed. No audit trigger was disabled for restore
or tests. All test databases/failed attempts were retained; no recovery DB was reused.

**Empty replay limitation:** `activityos_c6r_empty_replay_20261112`, normal deploy
exit 1 at unchanged `20261104100000_class_session_occurrence_identity`.
PostgreSQL logs show: `Occurrence identity backfill candidate session, organization,
schedule, date or origin mismatch` (2026-11-12 05:56:17.011 UTC). That migration
requires the 24 individually approved original sessions and creation histories.
No synthetic original rows, checksum rewrites or historical SQL edits were used to
hide this. The failed isolated migration row and logs are retained. This does not
invalidate replay of the pending chain on the verified original-schema restore;
it blocks claiming a universal clean-from-empty installation.

## E. Executed tests and checks

| Suite | Current result |
|---|---:|
| Make-up attendance retained PostgreSQL | 27 passed |
| Credit foundation / issuance / lifecycle / booking foundation | 107 passed |
| Cancellation / enrollment / session API | 58 passed |
| Cross-writer concurrency | 20 passed |
| Booking API / tenant and production guards | 36 passed |
| Absence requests | 24 passed |
| Attendance foundation / workspace | 28 passed |
| Attendance reporting | 15 passed |
| New history protection (roles, API, ALWAYS) | 6 passed |
| New compatibility planner | 7 passed |
| **PostgreSQL total** | **328 passed** |
| API unit | 168 passed, 20 suites |
| Web unit | 179 passed, 17 files |
| Real isolated Playwright | 3 passed |
| **Total current cases** | **678 passed** |

The retained baseline remains 315, not the earlier incorrect 415. The new 13 cases
increase it to 328. Total: 328 + 168 + 179 + 3 = 678; no duplicated rerun counts.

Prisma validation, API TypeScript/lint, web lint, web TypeScript, API production build,
web production build, script syntax and git diff --check pass. New files were also
checked for trailing whitespace. Logs and exact suite summaries are retained.

All PostgreSQL writes used fresh isolated databases with explicit target guards.
Regression fixture DBs cloned a prior isolated C1/C4 fixture database and received the
new guard; they are **not** claimed as normal full-history deploy proof. The separate
fresh original restore above provides that proof. Immutable synthetic audit rows are
retained in isolated databases rather than deleting audit history for cleanup.

Browser tests use the clean exported source, actual API responses, isolated DB,
localhost web 3305/API 4405 and production-mode API 4406. They reject requests to
original ports 3000/4000. Coverage: booking/retry/ledger, mixed attendance/submission,
cancellation outcomes/seat release, historical roster conflict, mobile filtering /
refresh / keyboard behavior and real production mutation denial. Three passed in
20.8 seconds; screenshots and traces are retained. Only these isolated processes
were stopped after verification.

Harness corrections are not hidden test passes: initial new tests exposed PostgreSQL
0A000 ordering and a test script path/import error, corrected before all 13 passed.
The first external restore attempt omitted Docker stdin forwarding and failed before
restore; a new database and corrected command succeeded. Initial isolated browser
startup found a truncated PostgreSQL database name and a Node module-resolution
collision outside the export; using the actual database name and explicit clean
module resolution fixed the harness. No application/client/original runtime fix was
made for these. Full empty replay remains the substantive unresolved result above.

## Exact files added by this remediation

- `prisma/migrations/20261111200000_make_up_attendance_history_protection/migration.sql`
- `apps/api/test/attendance-history-protection.e2e-spec.ts`
- `apps/api/test/compatibility-plan.e2e-spec.ts`
- `apps/api/test/helpers/make-up-attendance-fixture.ts`
- `scripts/stage7c-compatibility-plan.mjs`
- `scripts/stage7c-source-manifest.mjs`
- `docs/stage7c-pilot-compatibility-input.json`
- `docs/stage7c-pilot-compatibility-dry-run.json`
- `docs/stage7c-deployment-source-manifest.json`
- `docs/make-up-booking-stage7c6a-remediation.md`

No pre-existing source or documentation file was edited. Prisma models did not
change because trigger-only DDL has no Prisma model representation.

## Proposed Stage 7C.6B runbook changes and remaining gates

1. Review/checkpoint all required modified/untracked source, compare the manifest,
   preserve the incident record and obtain separate controlled-deployment approval.
2. Approve pilot directional mappings or explicitly accept that booking remains
   unavailable until they are provisioned. Never treat an empty compatibility list
   as a broad eligibility grant.
3. Reconfirm original identity/checksums and **three** pending migrations, not two.
   Obtain fresh timestamped backup + restore validation and all 21 dataset baselines.
4. Controlled API write quiescence; bounded DDL locks. Apply the normal pending chain
   once. Stop on lock timeout, checksum, migration or preservation discrepancy; no
   automatic repair, destructive rollback or migration-history manipulation.
5. Expect 18 successful migrations, 42 triggers including two ALWAYS guards; compare
   original records/schema additions. Revalidate attendance audit protections.
6. Cut over generated Prisma client and API build atomically after explicit approval;
   Stage 7B client cannot interpret CONSUME. Never resume an old watcher during cutover.
7. Read-only original smoke checks; writes/booking/attendance tests remain isolated
   unless separately authorized real pilot business operations. Provision approved
   mappings in a separately reviewed transaction, with pre/post evidence.
8. On failure preserve evidence and stop. Restoring data from backup requires a new
   decision; do not drop tables or delete ledger/audit rows as an automatic rollback.
9. Track clean-from-empty initialization as a separate historical-migration design
   issue. Do not rewrite applied SQL or fabricate historical business records.
10. Public release requires auth/RBAC, least-privilege runtime/database/network/secret
    hardening; production guard denial alone does not supply these controls.

No Stage 7C.6B deployment, original migration, client cutover, restart, compatibility
provisioning, commit or push was performed by this remediation.
