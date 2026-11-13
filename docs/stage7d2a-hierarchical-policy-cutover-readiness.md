# Stage 7D.2A — Hierarchical Policy Cutover Readiness and Ordered Runbook

**Rehearsed successfully. GO for separately authorized controlled local cutover; NO-GO for executing it under this task. Public production remains NO-GO.**

No original migration, policy/data write, API/web restart, watcher resume, client replacement, Git operation or public deployment was performed. Application source was not modified in this readiness stage. Only this report and its companion source manifest were added to the repository.

## 1. Reviewed basis and frozen source

Reviewed Stage 7D.1A architecture, Stage 7D.1B backend and Stage 7D.1C UI reports, Stage 7C.6G final cutover runbook, Stage 7C.7 deployment/recovery evidence and prior shared-snapshot restore procedures. Historical limitations and reported administrator-approval evidence were not rewritten.

Current branch `main`; HEAD `53ce38c142beffc99191a10cda0ff6fd0d3ee979`. Stage 7D.1B/1C code, tests, schema/migration and documentation remain uncommitted, as requested. HEAD alone does not identify this release.

Companion reviewed inventory: `docs/stage7d2a-source-manifest.json`.

- **322 existing source/review entries**, each exact path, size and SHA-256.
- Manifest SHA-256: `8ff049e0437b4cf22ba12d309469d616c1865cc2577a5cb67876bd6678c34343`.
- **319 runtime source files** exported to a new isolated release; all hashes matched again at final verification.
- Hash-only review exclusions: `.env.example`, `apps/api/.env.example`, `docker-compose.yml`, which contain development credential material. They were not copied into the release. No .env, node_modules, existing dist/.next, dump, trace or private connection helper was included in the source export.
- Workspace package manifests, lockfile, new backend controllers/services, historical policy readers, Settings/group/session UI, tests, Prisma schema and every migration are included.
- A targeted connection-URI scan found only the excluded API environment template; this is not an assertion of exhaustive secret certification.
- The old 294-file Stage 7C candidate remains historical. It is not silently treated as the current Stage 7D source freeze.
- This new manifest and runbook are supplemental approval artifacts, intentionally excluded from their own 322-entry pre-existing-source inventory. Compute the final runbook SHA externally to avoid recursive self-hashes. Any executable-source drift requires a new manifest and review.

No unrelated pre-existing work was discarded. `docs/stage7c7-controlled-local-cutover-report.md` and Stage 7D reports retain their bytes. No stage/commit/push occurred.

## 2. Original read-only preflight

| Property | Verified result |
| --- | --- |
| Database/schema | `activityos.public` |
| PostgreSQL | 17.11 |
| Container/cluster | `activityos-postgres`, system identifier `7703460644745400354` |
| Actual API connection | localhost:5432, activityos/public; independently queried using the running API's connection environment without printing it |
| Organization | Demo Dance Academy, `e0fbc43b-b467-4927-9b94-eaf4f8150195` |
| Applied history | 18 successful migrations plus two historical rolled-back rows; 20 rows total |
| Successful checksums | All 18 match repository files |
| Pending migration | Only `20261113070000_hierarchical_credit_policy` |
| Original protection triggers | 42 enabled; definitions/states and schema unchanged at final comparison |
| Original API | PID 92471, cwd `/Users/rrishiraj/activityos/apps/api`, loopback port 4000, HTTP 200 health |
| Original web | PID 92490, cwd `/Users/rrishiraj/ActivityOS-backups/stage7c7-cutover-20261112T081150Z/reviewed-release/apps/web`, loopback port 3000, HTTP 200 |
| Watcher | PID 12355 remains paused T; never resumed |
| Original Prisma client | 127 captured files, all SHA-256 values unchanged; no old pin detected in running process environment |
| Group write enablement | Not enabled in the original API environment |
| Existing archives | All 17 PostgreSQL dump/backup archives unchanged, including the 16 previously inventoried archives and the Stage 7C cutover archive |

PID, command, cwd, start time and binding were captured before and checked after; neither runtime restarted. Database and schema inventories came from SELECT-only read-only transactions. No mirror-synchronizing business GET was used on the original.

### Original baseline counts and hashes

A single REPEATABLE READ READ ONLY transaction exported a snapshot shared by row/schema capture and pg_dump. UTC, ISO DateStyle and extra_float_digits=3 were set locally. Rows use SQL to_jsonb, ordered by primary key; JSON NULL is explicit. Per-dataset SHA-256 uses sorted object keys, compact UTF-8 JSON with ensure_ascii=False and a trailing newline. All pre-existing columns are included.

| Dataset | Preserved count | SHA-256 |
| --- | ---: | --- |
| `absence_make_up_events` | 6 | `7105062dfc988c4bed0ade1b4be15d7ac6ce9c6bd17ce578879cc9d0d982591b` |
| `absence_requests` | 3 | `24c7ce06660538397700d07de0579a6d87c9edb76f1e9a0ee34571bd81c0c325` |
| `attendance_events` | 50 | `88a68c44d9b605b876221ed1f53a2a0b43cd684ea74009bab00b9fa3c446a6e5` |
| `attendance_records` | 31 | `ddc232c44b5234a8b21e7b165069bd333b0d8c9b911134fc02d80bf729ff951a` |
| `attendance_sheets` | 10 | `a3b6c3df72f0e9235e672aff1c7b4750d42938ffae99d970523845524d6a3862` |
| `class_group_instructor_assignments` | 7 | `1ebfdb8175e401af97c206f8201c19eb006481155d21329fb0acfec179f04c9e` |
| `class_group_make_up_compatibilities` | 3 | `5da474b10f16b7b561d65395b667e70bed023eef34dfc078f19f51a21a11d9c5` |
| `class_groups` | 6 | `0849a160103f9e4581204884503dbbf834821c7161b24f3b1b86615c66236419` |
| `class_session_history` | 36 | `0d40ee9f605b0aa3d2907e05d8c34ce8cfebb562936d513fa0b9ac578c24a815` |
| `class_sessions` | 32 | `a3ce42f4bfd0c6dd78cecad34c820f9b39bbdd61b78e5ba569482f68c557b0ee` |
| `credit_transactions` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `enrollments` | 42 | `aa5e9794b903ec8afbf98e23cf70684b094db3f407525ec3d7bd2c7565965547` |
| `instructors` | 6 | `3604bc77c77cc1c527aedfb63bf0689909001a41101a1dc3d07a93d242490ba1` |
| `legacy_credit_policy_approvals` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_events` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_records` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_booking_events` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_bookings` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_credits` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `organization_make_up_policy_versions` | 1 | `1e014ccaabf3956481b9c83540c5ac2e27f2c524988944ddcd42a52a0c863cff` |
| `organization_timezone_versions` | 1 | `77b510f84fb6bddf89a33807396dac8f27e14a6d600e3f90302855e25748f467` |
| `organizations` | 1 | `adb252335d187fa2a2c76a146fa818d6b9e964e5cb5b4fdd724789364d0280e3` |
| `recurring_schedule_pauses` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `recurring_schedule_versions` | 6 | `7c1f0c0513f99454fa80e04b9544314a7dedf8262c1577c782bba338eef849d9` |
| `recurring_schedules` | 6 | `7cd90b8f7c7a29426031d3214d976bc24a64bc2ab6fef2293c1e1ef946db4ec6` |
| `students` | 27 | `a85c5c9b9acb96b0e37d2b1f39a62d56f3e1803f592cb550d1a4ba2dad595210` |

All 26 application dataset inventories and values matched at final original verification. All migration-history IDs/values matched as well. Historical absences, disabled policies, enrollment history and the unresolved enrollment-origin discrepancy were preserved, not repaired or reclassified.

Original and clone integrity queries returned zero duplicate ACTIVE enrollment pairs, invalid period metadata, invalid/cross-student/cross-tenant transfer references, attendance scope mismatches and unvalidated constraints. Full snapshots/schema inventory and exact queries are retained privately in the evidence directory below.

## 3. Fresh backup and isolated migration rehearsal actually executed

Evidence root: `/tmp/activityos-7d2a-20261113T072127Z` (private directory mode 0700, outside Git).

This task's new original read-only consistent rehearsal archive:

- `/tmp/activityos-7d2a-20261113T072127Z/source-public.dump`.
- SHA-256 `6c77b45358327a7d05fb95c009be4a961c8f2f416283b9bb69b6448d610611c6`; `237149` bytes.
- Shared exported snapshot recorded in `snapshot.json`; exporting transaction stayed open through pg_dump and then rolled back/closed. No database settings were changed globally.
- pg_dump and archive listing completed successfully. This is a rehearsal point-in-time copy, **not a substitute for a new backup in the eventual write-free cutover window**.

Fresh restore database: `activityos_7d2a_rehearsal_20261113t072127z`.

Restore procedure: create a uniquely named database owned by activityos; retain its empty public schema, preinstall btree_gist, omit only the duplicate `SCHEMA - public` TOC entry, then restore all other entries with `--exit-on-error --verbose --no-owner --no-acl`. Restore exited 0. No existing recovery database or archive was overwritten/deleted. Every restored table matched before migration.

Only pending migration deployed through `pnpm exec prisma migrate deploy`:

| Order | Migration | SHA-256 |
| --- | --- | --- |
| 1 | `20261113070000_hierarchical_credit_policy` | `34d0c27e4cc2b93ccb89ae2e18c85aedca4667c44a8fbeffeb58cad300109977` |

Prisma status then reported up to date. Exactly one new successful history row was added; all 20 previous history rows remained identical. Clone successful total: 19. Every original row ID and original column value in all 26 datasets matched. Only new nullable group-policy reference columns were omitted for old-column comparisons; they were NULL on existing rows. Both new policy tables started empty, so original Class Groups inherit without invented versions.

Post-migration schema matched the separately reviewed clean Stage 7D.1B rehearsal exactly. Trigger count became **47 enabled**, retaining the old 42 definitions/states; approved new/updated functions and constraints were present. The prior documented associative-AND CHECK deparser normalization on restore is not a new schema change.

Expected migration effects: new mode enum, group version/event tables, indexes, tenant/group FKs and non-overlap/configuration/immutability checks; nullable organization-policy references with complementary group references and XOR checks on absences/credits; scoped credit-to-absence FK; extended organization closure guard and issuance validation. No session, enrollment, historical policy payload, ledger, booking or attendance backfill/update/delete.

The SQL uses explicit BEGIN/COMMIT and five-second lock acquisition timeout. Existing-table ALTERs and candidate-index/constraint validation take locks; the five-second timeout does not cap total statement execution. A write-free maintenance window is required. No trigger disabling, migration-history rewrite or destructive retry is permitted.

## 4. Fresh release build and focused tests

A new release export at `/tmp/activityos-7d2a-20261113T072127Z/release` was installed with the frozen pnpm lockfile, offline and with install scripts disabled. Prisma 6.19.3 validation/generation ran there using the isolated database environment. The API and web production builds passed. No original node_modules/client or dist/.next was changed.

| Newly executed check | Result |
| --- | --- |
| Prisma validation/generation/deploy/status | Passed; clone only |
| API unit tests | 21 suites, 172 tests passed |
| Web unit tests | 18 files, 196 tests passed |
| Focused policy SQL/API integration | 21 tests passed on a separately created, positively identified isolated PostgreSQL 17.11 clone |
| API lint/type checks and build | Passed |
| Web lint/type checks and production build | Passed |
| Full end-to-end real-API Chromium workflow | 1 scenario covering all ten requested steps passed, 36.4 seconds |
| Source verification and diff whitespace checks | Passed |

The prior Stage 7D.1C 191-test PostgreSQL regression run was reviewed, not represented as newly rerun here. The new focused suite includes cross-tenant policy/absence references, overlapping ranges, historical preservation, concurrency/idempotency/rollback and rejection of invalid issuance including disabled overrides and nonqualifying attendance. Existing guards were not weakened.

A lint failure was confined to two explicit-any annotations in the external rehearsal harness, which were replaced with types; the final lint/type checks passed. Application source did not require remediation.

## 5. Full isolated browser workflow and controls

Isolated API: loopback 4527; isolated production web: loopback 3427. The API loaded the new generated client and current backend in a separate process with local development guards and group writes enabled **only there**. Original 3000/4000 requests were forbidden by the browser harness. Startup verified the unique clone's database/version and the expected isolated process before testing.

All interaction responses were real Nest/PostgreSQL responses, not API mocks. The harness is retained under the evidence release as a supplemental test artifact, not added to application source or the deployment manifest.

Fixture organization: `318e8ac9-87bd-4610-aee3-a1ed09af6bd4`, synthetic UTC-timezone dance school. Controlled instants came from the isolated database minute clock; policy transitions used explicit future UTC instants and polling of real backend effective state. No production clock or database clock function was changed.

Important eligibility controls:

- The persisted source class had already ended; its exact historical enrollment covered source start and ended before the future destination class.
- Therefore the fixture does not manufacture a duplicate regular seat at the destination. This exercises the existing regular-roster exclusion honestly.
- Since recording occurred after the source class, acknowledgement used the existing **explicit reasoned late-notice override**. It did not backdate recordedAt, claim on-time notice or bypass source/enrollment/attendance checks. Ordinary advance-notice flow is not falsely claimed by this scenario.
- Exactly one synthetic same-group compatibility was prepared in the fixture; the original three mappings and all other original data were untouched.

| Requested step | Observed outcome |
| --- | --- |
| 1. Organization Settings | Reviewed and created a future version, notice 48 hours, credits disabled; keeping this default disabled proves the later group override is authoritative |
| 2. Group inherits | Effective source Organization Default before group transition |
| 3. Create override | Reviewed full future group override, credits enabled, notice zero; waited for real effective boundary |
| 4. Session display | Existing popup showed Class Group Override, policy details and no policy editing controls |
| 5. Record absence | Calendar entry point created a new notice with NULL organization policy FK, exact group version FK and CLASS_GROUP scope; reasoned late acknowledgement succeeded |
| 6. Attendance | Explicit initialization, ABSENT autosave and submission succeeded; exact historical Enrollment ID retained and sheet SUBMITTED |
| 7. Issue credit | Eligibility enabled the existing Issue Credit action; issuance used the recorded group override; balance became one |
| 8. Book class | Eligible persisted same-group destination selected; confirmation returned success |
| 9. Ledger/history | Credit CONSUMED, ledger exactly ISSUE then CONSUME, balance zero, immutable booking receipt persisted after reload |
| 10. Historical preservation | Scheduled return to inheritance became live; current default credits disabled/48h, recorded absence stayed on enabled group version, consumed credit/balance unchanged; prior historical notice retained association/rules |

Exact isolated result IDs:

- Source session `24e290b2-da0d-48f9-993a-34c3747019a2`.
- Destination session `a2791150-a3ad-4e05-acd4-11aa4dfb265d`.
- Group override `1781a082-0f9f-443c-9c7a-15b9872c13cf`.
- New absence `c0ee6bb9-33ba-4357-a594-67456fc4ad18`.
- Submitted attendance sheet `45f9932e-78c1-47a0-829a-376d2c8e2b1d`.
- Credit `251e7cd9-7399-4376-b23e-c4863bfe1961`.
- Booking `8fd56279-2b87-414e-8c97-d0b944e1de06`.

Actual default boundary `2026-11-13T07:27:07.375Z`, override boundary `2026-11-13T07:27:12.375Z`, return boundary `2026-11-13T07:27:27.973Z`. These are isolated test timestamps, not historical original business changes.

Artifacts: `workflow-result.json`, `workflow-database-evidence.json`, `browser-workflow.log`, `workflow-final.png`, fixture/bootstrap scripts, and failed-test trace policy. No browser page exceptions occurred. Raw database ledger/evidence confirmed the browser outcomes. All copied original IDs/old-column values remained unchanged after these synthetic writes. Related policy effectiveTo closure is the approved lifecycle and is distinguished from changing the absence row or rule payload.

## 6. Eventual cutover — ordered operator checkpoints (NOT EXECUTED)

Every checkpoint requires recorded PASS. A failed or uncertain check stops execution. Supply a new private evidence directory and new release/restore names; never reuse existing backups or databases. Do not infer execution approval from this runbook or administrator compatibility approval.

### Checkpoint 0 — exact authorization and write-free window

Obtain the statement in section 9 with operator/timezone/window, this runbook's external SHA and the manifest/migration hashes. Coordinate all users and direct API clients. Keep group writes disabled until the new API/client and web have passed read-only smoke. No business policy/absence/credit creation is authorized as an original smoke test.

### Checkpoint 1 — revalidate identity, source and current state

Recheck actual running connection, cluster, PostgreSQL17.11, activityos/public and organization ID; 18 successful matching checksums and exactly the one pending migration/hash above. Revalidate all 322 inventory hashes and review any new supplemental artifacts. Reject missing/changed source, additional migrations or an unexpected failed migration row. Capture fresh data/schema/history/trigger/client/process/archive inventories. Do not simply reuse today's counts if legitimate business data has changed.

Use SELECT-only migration verification:

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT current_database(),current_schema(),current_setting('server_version');
SELECT system_identifier FROM pg_control_system();
SELECT id,name,timezone FROM organizations
 WHERE id='e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid;
SELECT migration_name,checksum,started_at,finished_at,rolled_back_at
 FROM _prisma_migrations ORDER BY started_at,id;
SELECT c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname;
ROLLBACK;
```

Compare every successful migration checksum to exact local file bytes, not only Prisma status. Capture all public application table rows and canonical hashes with the algorithm in section 2, plus schema/functions/enums/indexes/constraints. Known read-only evidence queries are retained as `datasets-query.sql`, `schema-query.sql` and the integrity script; inspect and copy them into the new evidence directory rather than writing into today's artifacts.

### Checkpoint 2 — prepare a separate verified release

Set `ACTIVITYOS_RELEASE_DIR` to a new absolute directory, not `/Users/rrishiraj/activityos` or the existing Stage7C release. Export only manifest entries with runtimeIncluded=true, verifying path/hash/size before and after copy. Do not copy environment templates, docker-compose credentials, old node_modules or old build/client artifacts. Supply the original connection through the established private environment mechanism; do not print it or create redundant environment files. Preserve legitimate NODE_OPTIONS but reject old client preloads/NODE_PATH overrides.

From the verified new release root:

```sh
pnpm install --offline --ignore-scripts --frozen-lockfile
pnpm exec prisma validate
pnpm db:generate
pnpm --filter @activityos/api build
NEXT_PUBLIC_API_URL=http://127.0.0.1:4000/api/v1 pnpm --filter @activityos/web build
```

Generation/build affects only the new release. Require Prisma6.19.3, scoped policy models and both complete builds. The rehearsal's port4527 web bundle must **not** be reused at original cutover; rebuild the approved source with the normal API URL as shown. Verify the working cwd before every command. Build failure is STOP, while original runtimes remain unchanged.

### Checkpoint 3 — enter write-free maintenance

Record actual current listener PIDs/cwd/start commands, not assumed stale PIDs from this report. Gracefully stop only the identified original API and web supervisors/children after approval; do not stop PostgreSQL or unrelated processes. Keep the old watcher paused; never run turbo dev or resume its queued rebuilds.

Require no remaining original API/web listener or active writer/open writing transaction. Inspect pg_stat_activity/pg_locks and coordinate manual clients. An unchanged idle psql connection with no transaction is not evidence of a writer and is not permission to kill it. Record the write-free boundary; maintain it through backup, restore verification, migration and read-only smoke.

### Checkpoint 4 — fresh durable backup and restore gate

Create a new mode0700 directory under `/Users/rrishiraj/ActivityOS-backups/` with a unique UTC timestamp and an exclusively created custom-format filename. Never overwrite today's rehearsal or any earlier archive.

Use a keeper psql connection in `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`, set local UTC/ISO/extra_float_digits, call `pg_export_snapshot()`, and capture all datasets/schema/history in that snapshot. Keep it open until the dump finishes. With the verified container and schema:

```sh
"$activityos_docker" exec activityos-postgres pg_dump   -U activityos -d activityos -n public -Fc --no-owner --no-acl   --snapshot="$activityos_snapshot_id" > "$activityos_new_archive"
```

Only use a filename that was verified absent/exclusively reserved; shell redirection alone does not guarantee no overwrite. Record commands, exit status, time, file size and SHA-256. Roll back/close the keeper only after successful dump. Run pg_restore --list and hash the archive again.

Create a new positively identified validation database. Do not use original, retained recovery or existing rehearsal databases:

```sh
"$activityos_docker" exec activityos-postgres createdb -U activityos "$activityos_new_validation_db"
"$activityos_docker" exec activityos-postgres psql -X -v ON_ERROR_STOP=1   -U activityos -d "$activityos_new_validation_db" -c 'CREATE EXTENSION btree_gist'
"$activityos_docker" exec -i activityos-postgres pg_restore --list   < "$activityos_new_archive" > "$activityos_evidence_dir/archive.list"
```

Review/filter exactly the `SCHEMA - public` creation TOC entry into a new restore.list; retain every other entry and record both list hashes. Copy that list to a uniquely named container temporary file. Restore only to the validated new database:

```sh
"$activityos_docker" exec -i activityos-postgres pg_restore -U activityos   -d "$activityos_new_validation_db" --exit-on-error --verbose --no-owner --no-acl   -L "$activityos_container_toc" < "$activityos_new_archive"   > "$activityos_evidence_dir/restore.stdout" 2> "$activityos_evidence_dir/restore.stderr"
```

Require exit0, all table IDs/old-column values/hashes, migration rows/checksums, schema/indexes/FKs/functions, enabled audit triggers and integrity checks match. Explicitly review only the previously proved AND-parenthesis deparser normalization if present; any other difference is STOP. Do not migrate this retained restore-validation database. If rehearsing again, create a separate new clone. Do not alter existing original schemas, owners, audit guards or database settings to make a restore pass.

### Checkpoint 5 — final single-migration gate and deploy

Immediately repeat target/source/pending/checksum/no-writer checks. Require ONLY the reviewed pending migration. In the new release, with the verified original private DATABASE_URL:

```sh
pnpm db:deploy
pnpm exec prisma migrate status
```

The deployment command applies all pending migrations, so the one-pending gate is mandatory. No migrate dev/reset/resolve, db push, seed or historical checksum update. Capture complete stdout/stderr and status. Failure or uncertain connection loss is STOP: inspect actual history/schema read-only; do not rerun or repair automatically.

### Checkpoint 6 — original post-migration preservation

Require exactly one new successful history row, 19 successful matching checksums, unchanged prior20 migration rows, no pending migrations and no rolled-back/failed new row. Compare the fresh pre-cutover 26-dataset inventories and every pre-existing column. New nullable group references must be NULL on old rows; both new group policy tables must be empty. No original policy payload, absence binding, enrollment, session, attendance, ledger or compatibility mapping may change.

Require expected schema matching the reviewed migration, 47 enabled protection triggers with prior42 definitions/states intact, tenant/XOR/non-overlap/configuration checks and both scoped issuance references. Confirm no unvalidated constraints and all recorded integrity checks remain zero. Do not test constraint failures by writing to original data; use isolated tests.

### Checkpoint 7 — current runtime/client cutover, initially guarded

Retain the old runtime/client/build artifacts and exact environment recovery instructions; never overwrite them to create a rollback illusion. Start exactly one API and web from the new release, without a watcher:

```sh
NODE_ENV=development MAKE_UP_BOOKING_ADMIN_ENABLED=true   GROUP_CREDIT_POLICY_WRITES_ENABLED=false pnpm --filter @activityos/api start
NODE_ENV=production pnpm --filter @activityos/web start
```

Use separate controlled supervisors/terminals. Verify only intended loopback4000/3000 listeners, release cwd, matching current generated client, no old pin, original activityos/public and correct startup ordering. API health must be200. Do not fall back to the old schema/client or resume the original watcher on an error.

### Checkpoint 8 — original READ-ONLY smoke

Capture fresh snapshots around reads. Require Settings/current/history, group effective/history API, session preview, recorded historical absence, credit list/balance, booking list/detail-not-found and existing attendance GET responses to be healthy and semantically correct, with no unexpected500/foundation gate. Historical policies remain bound and disabled if they were disabled.

Avoid mirror-synchronizing original Class Group/Instructor business detail services during preservation smoke. Test the pure policy endpoints directly and Settings/session UI; the full group UI and all write workflows were verified in isolation. Do not initialize attendance, submit, create absences/policies/credits/bookings or materialize sessions against original students as smoke. Recompare all dataset values afterward.

### Checkpoint 9 — separately authorized enablement and pilot acceptance

Only after both compatible API and UI pass smoke and the operator explicitly approves the flag change, restart **only the new API** with `GROUP_CREDIT_POLICY_WRITES_ENABLED=true`, preserving the same private environment, local guard, cwd and client. Keep the watcher paused. Verify health/read-only responses and unchanged datasets again before releasing maintenance.

Flag enablement is permission to expose the authorized local feature, not a command to create policies. Do not automatically enable original organization credits or provision a group override. Normal administrator business decisions happen later through reviewed UI and retain history. Record the first post-cutover write; it changes recovery assumptions. Release the write-free window only after final operator sign-off.

## 7. Abort criteria and recovery limitations

STOP on target/source/migration/checksum mismatch, missing approval, unsafe export, failed backup restore, missing/changed protected rows, unexpected schema/trigger delta, scope/integrity violation, stale client, duplicate/foreign listener, failed build, unexplained500, lock/serialization failure or uncertain commit. Preserve logs and failure-state snapshot; keep writers stopped. No automatic restoration, SQL repair, checksum reconciliation or destructive retry.

Before original migration, old schema/runtime/client are unchanged. If no migration was applied, operator-reviewed process restoration can use the retained old runtime without touching data.

After migration but **before any group timeline or scoped business data exists**, old binary compatibility must still be explicitly verified before any temporary process downgrade. Do not assume an old client is safe merely because the new tables are empty at migration time.

After an override/INHERIT version is scheduled, or a group-scoped absence/credit exists, old Stage7C code can ignore the new hierarchy or crash on nullable organization references. A future scheduled version matters even before its first absence. Do not downgrade blindly. Prefer keeping compatible dual-scope readers, disabling new policy mutation commands, and a separately reviewed forward correction. Disabling commands does not erase already-effective override rules.

No destructive schema down-migration, group history deletion, reference reassignment or migration-history rewrite is authorized. A backup restore erases every post-snapshot write, including policy versions/events, notices, attendance submissions, ISSUE/CONSUME ledger entries and bookings. Immutable history cannot be reconstructed by pretending those writes never occurred.

Bounded recovery may stop the new release, preserve failed state and restore the fresh archive into **another new isolated recovery database** for validation. Replacing activityos, renaming/dropping it, switching the original connection or accepting post-backup loss requires separate explicit approval after an exact ID/value impact report. Do not delete original/recovery databases or backups. Retained older Stage7C archives are not current rollback points.

The historical empty-install occurrence-identity migration still depends on 24 exact legacy candidates. Clean-clone upgrade passed; clean-empty replay remains separately unresolved. Do not rewrite applied migrations or invent legacy data to conceal it.

## 8. Final GO/NO-GO checklist

- PASS: correct original identity and connection, 18 matching applied checksums, one pending reviewed migration.
- PASS: all26 original datasets, schema/history,42 protection triggers,127 client files,17 archives and original process identities preserved.
- PASS: 322-entry source inventory,319-file export, isolated client generation and API/web builds.
- PASS: fresh consistent original snapshot/restore, clone-only migration, exact old-row preservation and expected47-trigger schema.
- PASS: full real-API browser workflow and 21 focused database safeguards;172 API and196 web unit tests.
- PENDING: owner/operator approval of this exact source/runbook and maintenance window.
- PENDING: fresh durable backup/restore gate in the actual approved write-free cutover window.
- PENDING: original migration/runtime/client cutover and guarded smoke; flag enablement only after explicit gate.
- Public production NO-GO: authenticated administrator identity/RBAC and constrained database privileges remain absent; loopback development guards are not production authorization.

**Technical recommendation: GO to request controlled local cutover authorization. Execution now: NO-GO.** No original compatibility provisioning is needed or authorized; existing three mappings remain intact.

## 9. Exact operator authorization statement (not yet supplied)

> I authorize the controlled loopback-only ActivityOS Stage 7D cutover using
> `docs/stage7d2a-hierarchical-policy-cutover-readiness.md`, SHA-256 **[externally computed reviewed runbook hash]**,
> and `docs/stage7d2a-source-manifest.json`, SHA-256 **8ff049e0437b4cf22ba12d309469d616c1865cc2577a5cb67876bd6678c34343**,
> on the verified PostgreSQL17.11 cluster7703460644745400354, activityos.public,
> Demo Dance Academy e0fbc43b-b467-4927-9b94-eaf4f8150195.
> I separately authorize: (1) a fresh consistent backup and new isolated restore validation;
> (2) applying ONLY `20261113070000_hierarchical_credit_policy`, SHA-256
> **34d0c27e4cc2b93ccb89ae2e18c85aedca4667c44a8fbeffeb58cad300109977**;
> (3) a write-free maintenance window, targeted original API/web shutdown, current-client
> generation in a new verified release and loopback API/web build/runtime cutover,
> keeping the old watcher paused; (4) read-only original smoke and, only after all
> compatible backend/UI/preservation gates pass, enabling GROUP_CREDIT_POLICY_WRITES_ENABLED
> through the reviewed new-API restart; and (5) bounded recovery that stops the new
> release, captures failure evidence and restores only into a new isolated recovery
> database for verification. I accept the documented local development authorization
> and privileged-role limitations for this local pilot only. This does NOT authorize
> original policy/absence/attendance/credit/booking test writes, compatibility provisioning,
> original overwrite/drop/rename/connection switching, destructive rollback, acceptance
> of post-backup data loss, seeds/resets, audit disabling, historical migration edits,
> watcher resume, public exposure, Git staging/commit/push or unrelated changes.
> Any discrepancy or uncertain commit must stop for review. Maintenance window:
> **[date/time/timezone]**. Operator: **[name]**. Recovery decision authority: **[name]**.
> Release of maintenance requires every checkpoint to pass and explicit final sign-off.

Do not interpret this proposed wording, earlier policy approval, or prior-stage deployment authorization as permission to execute Stage 7D cutover.

## 10. Evidence closure

Private evidence contains exact source/data/schema/archive/client/process manifests, command logs, archive/TOC, migrated-clone preservation, integrity results, fixture timestamps/IDs, database ledger evidence and screenshot. Both isolated runtimes created for this task are stopped after validation; isolated databases and committed synthetic audit records are retained. Existing backups and original runtimes remain untouched.

Only the two requested readiness/source documentation artifacts were added in this stage. No application, Prisma or migration file was modified. No original business write, deployment, stage/commit/push or public release occurred.
