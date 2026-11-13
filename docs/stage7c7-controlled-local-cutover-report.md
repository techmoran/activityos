# Stage 7C.7 — Controlled local pilot cutover report

**Completed and verified — GO for controlled loopback-only local pilot use.**
**Public production remains NO-GO.** No Git commit/push or public deployment.

Report date: 2026-11-12, America/Los_Angeles.
All human-readable timeline times below use that timezone; evidence filenames/logs
retain UTC timestamps. Only this new repository report was added; no application
source or historical migration was edited.

## 1. Authorization and reviewed package

The project owner's attached Stage 7C.7 instruction explicitly authorized, conditional
on safety gates: exactly three original migrations, exactly three same-group mappings,
original Prisma client replacement, local API/web restart, fresh backup/isolated
restore and necessary verification. Authorization text is retained privately as
`authorization.txt` in this stage's evidence directory. It did not authorize seeds,
resets, broad data changes, destructive recovery, public deployment or Git operations.

- Reviewed runbook SHA-256:
  `4a129255c9350a82d2c8eb48b172cb237f2aa963d5ee2e24a9dc93b5e021c835`.
- Exact provisioning SQL SHA-256:
  `b3293ca1cbc8bebf1cd878a2e3d2de8d15739924657027fe12b2cb1c971a7014`.
- All **294** frozen candidate entries matched. Candidate SHA:
  `031c80cc6e2ed16bb5f4b056f00c60c6841c634ae9a72561b5cb232d935a9788`.
- Subsequent E/F approval/delta artifacts were checked against the reviewed G source
  inventory, with the documented F approval-record update preserved. H rehearsal
  report SHA `48aa11d8317b7939308bfc4619d2b20d9f1642b30a5121b28cbadb458516c45b`
  and its actual rollback/insert/retry evidence passed. No unreviewed executable drift.
- Actual preflight/current branch main, HEAD `53ce38c142beffc99191a10cda0ff6fd0d3ee979`; index unchanged.
  The owner's existing commit `53ce38c` (before cut over) was already present with a
  clean working tree at preflight. It supersedes the older e2f6f28 planning revision
  without changing the verified294file/supplemental bytes. This cutover created no commit.
- Administrator policy is confirmed **as reported through ChatGPT**, including no
  additional age/skill restrictions beyond existing enrollment eligibility and
  authority to approve. Name/time and independent identity verification remain
  pending; no independent signature/identity assertion was fabricated.

## 2. Preflight identity, safety and maintenance

Original target independently checked through the working Prisma TCP connection and
container SQL against the same cluster: **localhost / 127.0.0.1:5432, activityos.public,
PostgreSQL 17.11**, container activityos-postgres, cluster 7703460644745400354.
Organization: Demo Dance Academy, `e0fbc43b-b467-4927-9b94-eaf4f8150195`.
No connection credentials are recorded in repository documentation.

Preflight verified 15 successful applied checksums, two historical rollback rows,
exactly three pending migrations, old 21 datasets/schema baseline, source/runbook/SQL
hashes, original 18 client files, all 16 known existing archive hashes, loopback bindings,
process cwd/parent ownership, PostgreSQL health and adequate host/container free space.
No open transaction on the original or unrelated process termination was required.

| Event | Recorded local time / state |
|---|---|
| Old API child | PID 34259, verified apps/api/dist/main under paused watcher 12355 |
| Old web supervisor/child | PID 44804 /44812, verified root apps/web Next development runtime |
| Shutdown | SIGTERM only verified web supervisor 44804 and API child 34259; no group-wide/unrelated kill |
| Write-free window verified | 2026-11-12T00:14:20.959428-08:00 |
| Watcher | PID12355 remained paused T throughout, never signalled/resumed |
| Fresh backup started | 2026-11-12T00:14:21.146750-08:00 |
| New API launched | 2026-11-12T00:19:03.029721-08:00 |
| New web launched | 2026-11-12T00:19:04.230330-08:00 |

The old API child remains defunct/nonexecuting under its paused parent; it is not a
second live API/listener. Do not resume that old watcher: queued rebuilds could
conflict with the controlled runtime. PostgreSQL remained running.

### Maintenance harness correction, disclosed

The first maintenance helper asserted zero database **connections**, stricter than
the runbook's no-active-writer/no-open-transaction condition. It stopped on a pre-existing
idle psql connection (backend 1451, idle since November 2, no transaction) already present
in preflight. Read-only reassessment proved it was the same unchanged idle session;
application ports were offline and no active writer/transaction remained. It was left
untouched, and the actual required maintenance gate passed before backup/migration.
No failed migration/provisioning checkpoint was retried or bypassed. Exact initial
signal-delivery timestamps were not durably captured after that helper assertion;
verified process/port states and the reliable write-free boundary above are retained.

## 3. Fresh backup and isolated restore

Archive:
`/Users/rrishiraj/ActivityOS-backups/stage7c7-cutover-20261112T081150Z/activityos-public-20261112T081421Z.dump`.

- Unique custom-format public-schema archive; **169,180 bytes**.
- SHA-256 **`7d3c54668a8a4537213c044d66c6e88f0b0e895fe7b1e382962e09e16e1c5b87`**.
- Backup exit0; archive list exit0; archive hash reverified through final closure.
- Shared REPEATABLE READ READ ONLY exported snapshot supplied both canonical row/schema
  baseline and pg_dump. Source transaction remained open until dump completion, then
  rolled back/closed. No source application/schema/history write or trigger disabling.
- Snapshot/commands/times/logs are retained in backup-details/shared-snapshot JSON.
  New directory0700 and private evidence; no existing archive overwritten/deleted.

Restored only to new database **`activityos_c7_restore_20261112t081150z`**, PostgreSQL 17.11/public.
Restore exit0, --exit-on-error --verbose --no-owner --no-acl. Preinstalled btree_gist
only there, omitted only duplicate public-schema creation TOC entry, retained all
other objects. Complete21 datasets/IDs/old-column values/hashes, all 17 migration rows,
15 successful checksums, schema/ACL/owner/extension inventories and21 enabled triggers
match. The known absence-policy three-AND CHECK parenthesis deparser normalization
was explicitly proved equivalent; no material schema mismatch was ignored.

Read-only restored/original enrollment, transfer, tenant, attendance/audit/roster and
credit-ledger checks all returned zero violations. Restore DB/logs are retained and
were not migrated or reused for write smoke. This backup predates the three migrations
and mapping writes; restoring it now would erase that approved post-backup state.

## 4. Original migration deployment and postflight

After fresh backup/restore and a final identity/source/hash/no-writer checkpoint,
`pnpm db:deploy` ran once against the verified original, with 5s lock /120s statement
limits. Exit0; no retry, forced resolve, db push/reset, seed or manual history change.

| Execution order | Migration | SHA-256 |
|---|---|---|
| 1 | `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| 2 | `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| 3 | `20261111200000_make_up_attendance_history_protection` | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

Final state: **18 successful applied migrations, same two historical rollback rows,
20 total rows; no pending migration**. All 18 successful checksums match. All 17 old
migration IDs/values unchanged; exactly3 new successful rows. Expected enum/ledger
columns/functions, candidate/composite keys, indexes/constraints and five new tables
were verified against the retained migrated clone schema. No unrelated schema change.

Original 21 trigger definitions/enabled states survive. Total **42 enabled protection
triggers: 40 O + two ALWAYS A**. Both make-up attendance CASCADE TRUNCATE guards were
probed only on a new isolated verification DB: both rejected with SQLSTATE55000 and
all rows/schema unchanged. No original TRUNCATE/destructive probe or audit disable.

## 5. Exact original compatibility provisioning

The exact reviewed SQL ran against activityos with the explicit original target
parameter only after migration/data/trigger postflight passed. It locked organization
first, sorted group advisory/row locks then mapping rows; validated all six exact
ACTIVE tenant groups, migration hashes/trigger gates and expected empty prior state.

First execution exit0/COMMIT: **3 inserts /0 NOOPs**. Second execution of the same
SQL exit0/COMMIT: **0 inserts /3 NOOPs**, every ID/value/timestamp unchanged.
No partial commit, UPDATE/DELETE, destructive upsert or other-tenant change.

| Direction | Exact source=destination UUID | Original compatibility ID |
|---|---|---|
| Bharatanatyam · Intermediate → itself | `1c77a299-967f-4173-9876-4e2248135840` | `a567ac73-c31c-4b18-aca8-fcccb052edc3` |
| Contemporary Dance → itself | `78e76b7d-5f84-41f6-9f87-a1404eb577a3` | `4667ac81-1f73-4f2b-8550-d0841690e7ee` |
| Bharatanatyam · Beginners → itself | `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` | `fcb86300-bf89-40c5-b175-1ec8491e82f3` |

Read-only enumeration of all36directed pairs confirms exactly3enabled and33absent/
DENY. Same-group permission does not override regular-seat, duplicate participation,
credit, active-student, capacity, session or historical attendance-roster eligibility.
No additional age/skill rule was invented. Before/after rows, UUIDs/timestamps, SQL hash,
commands, notices, exit/COMMIT evidence and authorization are retained privately.

## 6. Prisma client/build cutover and live runtimes

Root original `pnpm db:generate` passed using Prisma **6.19.3** and the reviewed schema.
Generated client exposes CONSUME/RESTORE/FORFEIT and booking/compatibility/make-up
attendance models. Of18original generated files, **7 changed as authorized**; original
Stage 7B client bytes and old API bundle are retained in this new evidence directory.
No old client pin is active. Source/package/lockfile and all pre-existing working
files remain unchanged; API ignored dist outputs were rebuilt as authorized.

API build passed in the original repository. The web production build/install/client
generation passed in a separate exact-byte export of the reviewed source, excluding
three credential-bearing development templates and generated artifacts. This avoids
Next build-generated type/cache changes in the user's working tree. No dependency
or code changes were introduced to make deployment pass.

| Runtime | Listener PID | Port/binding | Startup / working location |
|---|---:|---|---|
| api | 92471 | 127.0.0.1:4000 | `/Users/rrishiraj/activityos`; `pnpm --filter @activityos/api start` |
| web | 92490 | 127.0.0.1:3000 | `/Users/rrishiraj/ActivityOS-backups/stage7c7-cutover-20261112T081150Z/reviewed-release`; `pnpm --filter @activityos/web start` |

API supervisor PID92461;
web supervisor PID92480.
API startup followed current client generation/API compilation. API runs development
mode with explicit MAKE_UP_BOOKING_ADMIN_ENABLED=true for the authorized local
administrative boundary. Web runs its production build/start. This is intentionally
**not public production authorization**. Only one intended live listener owns each
port; database remains127.0.0.1:5432. No proxy/tunnel/public binding was introduced.

**Keep the reviewed-release directory while this web runtime is in use.** It is the
live frontend build, not a disposable test cache. IDE source edits are not automatically
served by this production runtime; the old Nest watcher stays paused intentionally.
Health HTTP200 and current original database target were verified. All temporary
verification API 4405/4406/web 3305 processes were stopped after testing; original pilot
ports 4000/3000 remain healthy and running.

## 7. Actual acceptance results

| Check executed in this cutover | Exact result / scope |
|---|---|
| Original HTTP read smoke | 29 successful expected-status checks (20 API +9 web-route responses), all rows/schema unchanged |
| Original production browser | 9 page navigations,17successful API reads, zero mutation attempts/page errors/HTTP failures |
| Current isolated attendance integration | 27/27 |
| Current isolated cancellation/refund integration | 34/34 |
| Current isolated booking API integration | 36/36 |
| API unit | 168/168,20suites |
| Web unit | 179/179,17files |
| Real isolated Playwright | 3/3 in21.5s |
| API TypeScript/lint; web lint | Passed |
| Prisma validation, current client generation, API/web production builds | Passed |
| Original Prisma migration status / final checksum inventory | Up to date,18matching successful checksums |
| Git diff --check and new report whitespace | Passed |

**Current test-case total: 447** =97focused PostgreSQL +168API unit +179web unit +3
isolated Playwright. The29HTTP checks and9production page navigations are separate
acceptance checks, not added again as unit/integration cases. Earlier678/328 totals
are retained earlier-stage evidence; that full PostgreSQL set was not rerun here.

Original browser verified Overview, Students, Class Groups, Instructors, Calendar /
Class Sessions, Attendance, Absences, Credits and Make-up Bookings on the production
web/runtime. The browser blocked non-GET/HEAD methods; no mutation was attempted.
Mirror-changing GET risk was checked before visiting group/instructor pages: every
current compatibility mirror already matched the effective assignment, and complete
before/after snapshots confirmed zero row changes.

Isolated writes used new databases and synthetic organizations/students/credits/sessions
explicitly designated in evidence. No original student credit/booking/attendance was
created for testing. Covered actual eligibility, confirmation/idempotency, capacity /
tenant/default-deny conflicts, student cancellation/restoration/forfeit, provider
cancellation/refund batching, expiration/rollback/concurrency, regular plus make-up
attendance initialization/draft/autosave/submission, submitted history protection,
historical roster conflicts, mobile navigation and real production mutation403.
Committed synthetic audit history is retained; no destructive fixture cleanup.

The make-up booking browser fixture used a synthetic organization and test-only
compatibility on isolated ports. Its policy is not the original pilot's policy and
cannot change the original three/33matrix. Original real credits/bookings remain empty.

### Read-smoke harness correction

The first attendance-history GET omitted required fromDate/toDate and correctly
received400 validation errors. The corrected query with organization-local week dates
returned200; valid-query run and production browser had no 4xx/5xx error. The original
400 response is retained as an initial harness mistake, not concealed as an app fix.
No source/API validation was weakened. No actual migration/provisioning error occurred.

## 8. Complete original preservation

All 21 pre-existing datasets match original IDs and complete old-column values. Their
before/after canonical SHA-256 values match as shown below. The only old-column
projection exclusion is C1's newly added nullable ledger references; zero original
ledger rows existed. All historical sessions/origins, histories, enrollment periods /
transfer links and attendance identities/events remain exact. No legacy classification
or historical enrollment-provenance discrepancy was reconciled.

| Dataset | Before / after rows | SHA-256 of preserved old-column rows |
|---|---:|---|
| absence_make_up_events | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| absence_requests | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| attendance_events | 42 / 42 | `fca0004452d4547bca3a85c495890bbd79ab462a3bfba81ffd78dfc8c66a06dc` |
| attendance_records | 27 / 27 | `ac0cbb754b2facf46209975d590721f5a38f4f63f49589476703c5029dc9f64a` |
| attendance_sheets | 9 / 9 | `2148afbcb51debf00bb0751a258f9957f9a30559bd384afd0edbc1a9d2c30f7c` |
| class_group_instructor_assignments | 7 / 7 | `1ebfdb8175e401af97c206f8201c19eb006481155d21329fb0acfec179f04c9e` |
| class_groups | 6 / 6 | `0849a160103f9e4581204884503dbbf834821c7161b24f3b1b86615c66236419` |
| class_session_history | 36 / 36 | `0d40ee9f605b0aa3d2907e05d8c34ce8cfebb562936d513fa0b9ac578c24a815` |
| class_sessions | 32 / 32 | `a3ce42f4bfd0c6dd78cecad34c820f9b39bbdd61b78e5ba569482f68c557b0ee` |
| credit_transactions | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| enrollments | 42 / 42 | `aa5e9794b903ec8afbf98e23cf70684b094db3f407525ec3d7bd2c7565965547` |
| instructors | 6 / 6 | `3604bc77c77cc1c527aedfb63bf0689909001a41101a1dc3d07a93d242490ba1` |
| legacy_credit_policy_approvals | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| make_up_credits | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| organization_make_up_policy_versions | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| organization_timezone_versions | 1 / 1 | `77b510f84fb6bddf89a33807396dac8f27e14a6d600e3f90302855e25748f467` |
| organizations | 1 / 1 | `adb252335d187fa2a2c76a146fa818d6b9e964e5cb5b4fdd724789364d0280e3` |
| recurring_schedule_pauses | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| recurring_schedule_versions | 6 / 6 | `7c1f0c0513f99454fa80e04b9544314a7dedf8262c1577c782bba338eef849d9` |
| recurring_schedules | 6 / 6 | `7cd90b8f7c7a29426031d3214d976bc24a64bc2ab6fef2293c1e1ef946db4ec6` |
| students | 27 / 27 | `a85c5c9b9acb96b0e37d2b1f39a62d56f3e1803f592cb550d1a4ba2dad595210` |

Expected additions only: three successful migration-history records and three
compatibility records. New bookings/events/make-up attendance tables are empty;
original credit/policy/ledger/absence data remain empty. All old17migration row values
unchanged; final schema matches the approved additions/ledger-function replacements.
All 42 triggers enabled,18 checksums match, zero pending/unresolved new migration.

Final integrity violations are zero for duplicate ACTIVE pairs, invalid enrollment
period/transfer/tenant relationships, attendance sheet/session/enrollment scope,
audit references, submitted unmarked records, sheet submission metadata, draft
historical roster conflicts, ledger scope/shape and unvalidated foreign keys.
No unexpected concurrent original writes or mirror timestamp changes observed.
All 16 prior archive hashes unchanged; the fresh cutover archive remains intact.

## 9. Deviations, deferred checks and recovery boundary

- Paused watcher was **kept paused**, not killed, following the latest explicit owner
  instruction. It was never resumed; the defunct old child is not a second live API.
- The unrelated pre-existing idle psql session was preserved; only no-active-writer /
  no-open-transaction conditions are required and were proven before migration.
- Original client was regenerated as explicitly authorized. Web build/start uses the
  reviewed source export to preserve uncommitted working files; its path is live.
- Two harness corrections (over-strict connection count and missing history dates)
  are disclosed above. No failed migration/provisioning gate was bypassed or retried.
- Broad old 315 PostgreSQL cases were not all rerun; current 97 critical cases plus units
  and real browsers are recorded exactly. No new real-student write acceptance was
  performed; those business actions remain the operator's deliberate pilot use.
- Name/approval timestamp and independent administrator identity evidence remain
  pending, while policy/no-additional-restriction confirmation is reported through
  ChatGPT and original execution had the owner's explicit authorization.
- Original credit/policy/booking data remain empty. A real issuance/booking requires
  legitimate policy/credit/business setup through authorized workflows; no fake data
  was inserted to make the dashboard look ready.
- Historical empty-install replay remains blocked at the unchanged 24-session
  occurrence-identity backfill. This was an existing-database upgrade, not proof of
  fresh-empty initialization. No historical SQL/history rewriting was performed.

No recovery was needed. The pre-cutover backup now predates new schema/history and
three committed mapping rows. Restoring it would erase that approved state and any
later business/audit/mirror writes. Do not automatically restore/downgrade, resume the
old watcher, preload the old client or drop new tables/enum labels. Capture failure
state, restore first to another new isolated DB, assess exact post-backup data loss,
and obtain explicit recovery/connection-cutover authorization before original replacement.
Old and new evidence/archives/databases are retained.

## 10. Final decision and evidence

**GO for the controlled loopback-only local pilot**, with current runtime/client,
exact 3 same-group permissions,33 denied directions, intact historical data, passing
functional acceptance and the acknowledged local-development security boundary.
This does not authorize public hosting, broad new data changes, unrelated features,
Git commits/pushes or destructive cleanup.

**Public production remains NO-GO:** no production authentication/RBAC, API local dev
administration, privileged runtime database role and known development credentials
require separate hardening. Current production-mode guard403 was verified in isolation;
it is not a substitute for authentication or public authorization.

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7c7-cutover-20261112T081150Z`.

Retained artifacts include authorization, identity/source/migration/process/disk/
session preflight, maintenance window, fresh backup/list/hash and shared snapshot,
restore logs/TOC/schema comparisons/integrity, final checkpoint GO, migration logs /
postflight, exact SQL and original initial/NOOP audit, all36directions, pre/post/final
canonical data/schema, old/new client hashes and old API bundle, release source/build,
runtime PIDs/logs, original HTTP/browser traces/screenshots, isolated fixture/DB/test /
Playwright evidence, stopped temporary runtime records and final postflight.

Git remains main at the same HEAD; no index change, staging, commit, push, reset or
work discarded. All pre-existing application/documentation/migration bytes preserved.
Only this new cutover report is added to repository source; generated client and
ignored build/runtime artifacts changed as authorized. STOP after this report.
