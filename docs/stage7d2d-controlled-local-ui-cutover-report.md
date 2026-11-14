# Stage 7D.2D — Controlled local UI cutover and resumed verification

Date: November 13, 2026, America/Los_Angeles. **Final status: completed and verified — GO for the controlled loopback local pilot.**

The owner separately authorized resumption after the initial test-environment failure. The initial stopped-gate record below is retained as incident history; the resumed execution and final status follow it. Public production remains NO-GO.

## Authorization and scope

The attached owner instruction authorized the Stage 7D.2C local API/web release, fresh backup and isolated restore, necessary process restarts and read-only original smoke. It explicitly required stopping on a failed test/build gate. No migration, original business write, public deployment, watcher resume, Git staging/commit/push, backup overwrite or unrelated code change was authorized.

Private evidence: `/Users/rrishiraj/ActivityOS-backups/stage7d2d-cutover-20261113T205351Z`. This is a new evidence/release directory, **not a completed recovery backup**. The original authorization, manifests and logs are retained there.

## Source verification

- Repository `/Users/rrishiraj/activityos`, branch `main`, HEAD `f6ef68488b6787077119a6127d5f1b77035e4ae8`.
- Working tree clean at preflight. HEAD advanced from the Stage 7D.2C starting revision through the owner's existing commit; this task did not commit anything.
- All **19 Stage 7D.2C source/report hashes** match the verification artifact exactly, including this feature's API DTO/controller/service, Settings hub/page/modal, tests and styles.
- Compared the earlier approved release inventory: ten changed prior entries are exactly the verified Stage 7D.2C overlay, not unexplained drift. Compared applicable current source/config files against the verified isolated workspace.
- Captured **287 code/config/schema/test entries** with exact SHA-256 and sizes in `source-manifest.json`. Required workspace packages/build configuration are included. Credential templates, environment files and Docker configuration were not copied to the new release.
- Dependencies and lockfile are unchanged from the active release. The Prisma schema matches the active release byte-for-byte.
- Scope requires **both API and web restart**: the new policy page needs the added read-only instant resolver and paginated organization policy response. **No migration or Prisma regeneration is required.**

A separate release was prepared at `release/` inside the evidence directory. Dependencies installed offline with frozen lockfile and scripts disabled. The active release's generated Prisma client was copied into the new, inactive release and compared byte-for-byte; existing client files were not modified and no client generation occurred. The new release has not been activated.

## Original environment preflight and final preservation

Confirmed before preparation and again after the test failure:

- PostgreSQL **17.11**, `activityos.public`, loopback port 5432, container `activityos-postgres`, cluster `7703460644745400354`.
- Demo Dance Academy `e0fbc43b-b467-4927-9b94-eaf4f8150195`, `America/Los_Angeles`.
- Actual running API environment targets the original loopback `activityos` connection. Credentials were inspected only in memory and not printed or persisted.
- All **28 original application datasets** match the Stage 7D.2C complete row-value baseline exactly. Fresh preflight and final IDs, complete values and hashes also match.
- **19 successful migrations**, **two historical rolled-back rows**, **21 migration rows** total, all unchanged. All 19 successful file checksums match; no pending migration and no new migration applied.
- Complete schema inventory unchanged; all **47 protection triggers** remain enabled.
- The organization policy remains its sole existing v1 with credits disabled. Historical absence-policy references and notice evidence unchanged; no group overrides, credits, ledger transactions or bookings were created.
- 32 sessions, 36 session-history records, 42 enrollments, 3 absences, 10 attendance sheets, 31 attendance records and 50 attendance events unchanged.
- All **254 captured existing client files**, across repository and active release, unchanged.
- All **18 captured backup archives** unchanged.
- Original API listener **27824**, supervisor **27814**, loopback 4000, health **200**.
- Original web listener **27577**, supervisor **27567**, loopback 3000, `/settings` **200**.
- Both still run from the retained Stage 7D.2B release. No shutdown, restart, client activation or runtime rollback occurred. Watcher **12355 remains paused (T)**.

Full fresh preflight rows and schema are retained in `preflight-rows.json` and `schema-before.json`; final per-table counts and hashes in `preservation.json`. Queries use repeatable-read READ ONLY transactions with UTC/ISO serialization. Rows are ordered by primary key, serialized with sorted object keys, compact JSON, explicit nulls, UTF-8 and trailing newline, then SHA-256. Complete values are compared in addition to hashes/counts.

## Test gate failure

| Check | Result |
|---|---|
| Offline frozen dependency install | Passed |
| API lint / TypeScript | Passed |
| API unit tests | 21 suites, 172 tests passed |
| Web unit tests | 195 passed, **4 failed**; stopped |
| Web lint / TypeScript in this release | Not reached |
| API/web production builds in this release | Not reached |
| Fresh backup and isolated restore | Not started |
| Original browser acceptance | Not started |
| Runtime activation | Not started |

Cause of the four failures: the preparation script mistakenly set the **production-build** environment value `NEXT_PUBLIC_API_URL=http://127.0.0.1:4000/api/v1` for the unit-test command as well. Existing tests explicitly expect the default `http://localhost:4000/api/v1` URL. The exact received/expected differences are retained in `web-unit.log`.

Affected assertions:

- `apps/web/src/components/student-modal.test.tsx:79`: Edit Student mocked PATCH URL.
- `apps/web/src/components/class-sessions-calendar.test.tsx:132`: persisted attendance details mocked GET URL.
- Same calendar test at line 337: materialization mocked POST URL, parameterized for `created=true` and `created=false`.

The requests in these tests were mocked, not original API mutations. Complete original-data preservation was independently verified afterward. This is an execution-environment error in this task's private preparation launcher, not evidence of a new application regression. No source files/tests were edited to hide it. The earlier Stage 7D.2C results remain historical evidence, not a substitute for this failed current gate.

The attached instruction says to stop if tests fail, so no automatic test retry or continued deployment was performed. Correct resumption should separate unit-test and build environments, preserving the failed log:

```sh
# Run from the new verified release, not the original repository or old release.
env -u NEXT_PUBLIC_API_URL pnpm --filter @activityos/web test
# If that passes, finish the remaining required lint/type/build gates.
# Set NEXT_PUBLIC_API_URL=http://127.0.0.1:4000/api/v1 only for the web build.
```

No new application code or additional deployment scope is needed to correct that private launcher. All original boundaries still apply on resumption; revalidate drift before continuing.

## Recovery baseline and rollback status

Existing recovery archives remain intact, but **no fresh backup or restore rehearsal was completed by this task**, so the new release must not be activated yet.

After passing the corrected test/build gate, the authorized remaining sequence is: revalidate source/data/processes; establish the write-free maintenance window with only the verified API/web process trees stopped; create a new exclusively named custom-format dump from an exported READ ONLY snapshot; restore into a new isolated database using the reviewed btree_gist/public-schema TOC procedure; compare all 28 datasets, migration rows, schema and 47 triggers; only then start the new compatible API/web release and perform mutation-blocked original browser smoke and final preservation.

For runtime rollback, retain the old Stage 7D.2B release, generated client, process commands, legitimate NODE_OPTIONS and existing local flags. This update has no schema migration. If activation fails, stop only new release processes and restart the retained old release with its verified original environment; first confirm no new business writes occurred. Do not restore, overwrite or switch the database automatically. No rollback was needed or executed here.

## Security and final recommendation

Existing local guards remain unchanged: API NODE_ENV=development, MAKE_UP_BOOKING_ADMIN_ENABLED=true, GROUP_CREDIT_POLICY_WRITES_ENABLED=true, loopback binding and existing tenant checks. No new original mutation was tested or submitted. Production mutation blocking and authentication limitations are unchanged; no public-production readiness is claimed.

**NO-GO for activation until the test gate is rerun with the correct unit-test environment, remaining builds pass, and fresh backup/restore verification completes.** Original pilot availability is unaffected. All requested new UI/browser checks remain pending against the original runtime because cutover did not occur.

No public deployment, destructive database operation, original business write, migration, runtime restart, watcher resume, unrelated source change, backup alteration, Git staging, commit or push occurred. Only this incident/cutover report was added to the repository. Stop after reporting the failed gate.

---

## Authorized resumption — completed November 13, 2026

The owner explicitly authorized correcting the test invocation, rerunning verification, completing the recovery gate and restarting only the necessary API/web runtimes. This supersedes the earlier stopped-gate execution status, without broadening its database or security boundaries. No application source or valid test expectation was changed.

### Confirmed root cause and correction

Inspected `apps/web/vitest.config.ts`, the API URL constants in `management-api.ts` and `student-modal.tsx`, and all four failed assertions. Vitest did not normalize or override the inherited URL: `NEXT_PUBLIC_API_URL` wins over the default `http://localhost:4000/api/v1` at module initialization. The tests use mocked fetch and deliberately assert that default. All four failures were the same exact host-string discrepancy; none demonstrated a real API request or persistence failure.

The resumed launcher removed `NEXT_PUBLIC_API_URL` and `DATABASE_URL` from unit-test environments. The intended build value `http://127.0.0.1:4000/api/v1` was supplied **only** to the web production build. Production JavaScript was inspected for the intended URL and absence of the isolated port-4537 URL. The real browser subsequently requested the intended port-4000 API. No test setting leaked into the release.

### Complete resumed verification

| Check | Resumed result |
|---|---|
| Full web unit suite | **19 files, 199 tests passed** |
| API unit suite | **21 suites, 172 tests passed** |
| API lint / TypeScript | Passed |
| Web ESLint | Passed |
| Web TypeScript | Passed |
| API production build | Passed |
| Web production build | Passed; hub and dedicated policy route included |
| Prisma validation | Passed, existing 6.19.3 client |
| Prisma migration status on original | Up to date; no migration applied |
| Policy picker/state PostgreSQL contract suite | **9 tests passed** on a newly created isolated clone |
| Git whitespace checks | Passed |

The nine database tests ran against `activityos_7d2c_test_7d2d_1113210407`, cloned from the fresh restore-validation database, not the original database or retained restore itself. Tests cover conversion independent of browser timezone, spring gap/fall ambiguity, strict input validation, active/scheduled/history classification and read-only behavior, existing future-creation constraints, bounded pagination and tenant scope. Synthetic fixtures/audit history were retained. The earlier Stage 7D.2C 200-test PostgreSQL regression and isolated creation/browser results remain reviewed prior evidence; this task does not claim to have rerun all 200.

Revalidated all source hashes, original rows/schema, old archives and clients immediately before maintenance. No unexplained drift. Both original runtime processes were still the expected Stage 7D.2B release. No migration, regeneration or unexpected backend change became necessary.

### Fresh recovery baseline

Backup taken in a write-free maintenance window after stopping only the verified API/web supervisors and, where still necessary, their known listeners. PostgreSQL, unrelated processes and the paused watcher were retained. Database activity checks showed no active writer/open foreign transaction. An exported REPEATABLE READ READ ONLY snapshot was shared by the complete row/schema capture and pg_dump; keeper closed only after successful dump.

- Archive: `/Users/rrishiraj/ActivityOS-backups/stage7d2d-cutover-20261113T205351Z/activityos-public-20261113T210349Z.dump`
- Time: **November 13, 2026, 1:03:49 PM America/Los_Angeles** (`2026-11-13T21:03:49Z`).
- Size: **258022 bytes**.
- SHA-256: **`003f83918dd529285b0bc4f3a5981552331d9b202b1c8f0dd28ea2ea8888ff62`**.
- Shared snapshot: `0000003B-00001BBB-1`.
- Dump exit **0**; archive listing verified.
- Restore database: **`activityos_7d2d_restore_20261113t210349z`**, newly created, not reused.
- Restore exit **0**, `--exit-on-error --verbose --no-owner --no-acl`; preinstalled btree_gist, retained the empty public schema, omitted only duplicate `SCHEMA - public` TOC creation.
- All **28 datasets and 21 migration-history rows** matched complete IDs/values. Schema/functions/enums/constraints/indexes and **47 enabled triggers** matched. The previously documented equivalent AND-parenthesis deparser normalization in `absence_policy_notice_check` was explicitly checked; no other mismatch was accepted.
- Enrollment duplicate/metadata/transfer-scope checks, attendance enrollment/sheet scope and unvalidated-constraint checks all return **zero**, on original and restored databases.

The fresh archive and validation database remain intact. No migration was applied to either. Existing 18 archives remain byte-for-byte unchanged; no old backup/recovery database was deleted, overwritten or repurposed.

### Runtime activation

Activated release:

`/Users/rrishiraj/ActivityOS-backups/stage7d2d-cutover-20261113T205351Z/release`

| Runtime | Old listener / supervisor | New listener / supervisor | Health |
|---|---|---|---|
| API | 27824 / 27814 | **47046 / 47036** | Loopback4000, HTTP200 |
| Web | 27577 / 27567 | **47065 / 47055** | Loopback3000, HTTP200 |
| Watcher | 12355 | **12355, paused T** | Never resumed |

API started at **1:04:28 PM America/Los_Angeles**, web in the same second. Standard existing package commands were used from the new release:

```sh
pnpm --filter @activityos/api start
pnpm --filter @activityos/web start
```

Only one intended listener owns each port; verified release working directories, module/client resolution and loopback bindings. API uses development mode, original activityos/public connection, MAKE_UP_BOOKING_ADMIN_ENABLED=true and GROUP_CREDIT_POLICY_WRITES_ENABLED=true as before. Web runs its production build. Legitimate prior NODE_OPTIONS were preserved; no old client preload was introduced.

Prisma schema and dependencies are identical to the prior active release. Its generated client was copied and compared exactly in the new release; **no Prisma generation, schema change or migration** occurred. Both earlier client trees and old release artifacts remain unchanged and available for the documented runtime rollback. No fallback or recovery action was required.

### Original application smoke

**39 read-only API checks passed**, including new policy-state response and local-time validation endpoint, existing policy history aliases, all six group inheritance/history reads, all three historical absence policy/eligibility reads, lookup/student endpoints, Calendar/session/attendance reads, credit balance/list and booking empty/not-found responses.

Real Chromium smoke on `http://127.0.0.1:3000` passed:

- Settings opens six-card hub; policy card opens `/settings/absence-make-up-policy`; five placeholders display Coming Soon without links.
- Active Policy displays unchanged disabled v1; Scheduled and History are separate and correctly empty on current data.
- New Policy modal opens; native date/time, notice and credits controls work; Create action is present. Cancel closes it, reload retains unchanged v1. **Create was never submitted.** Existing versions have no edit/delete controls.
- Organization timezone displays America/Los_Angeles.
- Session popup policy remains read-only and states that recorded absences retain their policy.
- Historical absence page displays its recorded v1, source and operational links without editable policy controls.
- Dashboard, Students, Calendar, Attendance, Absences, Make-up Credits and Make-up Bookings render; no unexpected API failures or browser page exceptions.
- Harness rejected non-GET/HEAD/OPTIONS API requests. **Zero mutation requests occurred**, not merely zero successful writes.

**Explicit browser limitation:** full original Class Group/Instructor list/detail screens were not opened. Their unchanged GET handlers invoke instructor-mirror synchronization, including UPDATE statements. The reviewed earlier cutover runbook requires avoiding those paths during original read-only smoke. Instead, real original read-only lookup endpoints and pure policy endpoints were verified; all six groups inherit the exact unchanged organization policy. Class Group policy UI/override navigation and inheritance after changes had already passed real isolated browser verification in Stage 7D.2C, with source unchanged here. This report does not claim a fresh full original Class Group/Instructor UI pass.

Screenshots and browser/API logs are retained in the private evidence directory. No mock production data or simulated successful original policy write was used.

### Final preservation and security

Post-activation complete comparison passed:

- **28 datasets**, all IDs, every column, counts and canonical SHA-256 values match the pre-cutover baseline and Stage 7D.2C baseline.
- **19 successful checksums**, **21 history rows**, full schema and **47 enabled triggers** unchanged; no migration pending/applied.
- Existing organization policy, historical absence associations, attendance/enrollment/session records, credit ledger and bookings unchanged. No new policy or synthetic original business record.
- Existing **254 client files**, **18 previous archives**, and the new archive's recorded hash unchanged.
- Untouched restore-validation data still matches original baseline; isolated test writes were confined to its separate derived clone.
- No migration audit repair, trigger disabling, schema configuration change, destructive recovery, original data write, public listener or public deployment.
- Development-only mutation guards and tenant checks retain exact source hashes; no authentication/RBAC bypass. Public production readiness remains NO-GO.
- Git HEAD unchanged; no staging, commit or push. Only this report changed in the repository during the cutover task.

Final manifests: `final-preservation.json`, `final-summary.json`, `integrity.json`, `runtime-artifact-hashes.json`, `runtime-active.json`, `active-client.json`, `backup-details.json`, `browser-results.json` and the source/backup/client inventories. All retained in the evidence directory above.

**Final recommendation: GO for the authorized controlled local pilot. Stage 7D.2D cutover completed and verified.** No remaining activation blocker; the original full Group/Instructor browser limitation and existing public-security limitations remain explicit. No business-policy decision was made by deployment: credits remain disabled on the existing original policy until an administrator separately creates a future-effective policy through the reviewed workflow.
