# Stage 7D.2B — Controlled Local Cutover Report

**Completed and verified — GO for controlled loopback-only local pilot use. Public production remains NO-GO.**

No Git staging, commit or push. No unrelated feature/source change. Original database records and all existing backups are preserved.

## 1. Authorization and exact scope

The repository owner's attached Stage 7D.2B instruction explicitly authorized fresh backup/restore, the approved Stage 7D migration, matching generated-client activation, necessary API/web restarts, preservation/read-only smoke and local write enablement as covered by the Stage 7D.2A runbook. Authorization text is retained privately as `authorization.txt` in the new cutover directory.

Execution followed `docs/stage7d2a-hierarchical-policy-cutover-readiness.md`, SHA-256 `cd541364c33be2e547e43be9b2bddbe6a8916d34239d626a6754958095ae42f4`, including initial writes-disabled startup and later local-only flag activation after successful read-only gates. No further confirmation was requested for already authorized operations.

Only the migration-history addition and approved schema expansion were original-database writes. **No original business policy writes were needed or performed.** No public deployment, destructive operation, history repair, compatibility provisioning, synthetic original business record or audit bypass occurred.

## 2. Preflight and drift results

- Repository `/Users/rrishiraj/activityos`, branch `main`, HEAD `53ce38c142beffc99191a10cda0ff6fd0d3ee979`.
- All 322 Stage 7D.2A source/review inventory entries match; runtime source export included the approved 319 files. Credential-bearing environment templates and docker-compose material remained hash-only exclusions.
- Source manifest SHA-256 `8ff049e0437b4cf22ba12d309469d616c1865cc2577a5cb67876bd6678c34343`.
- All required architecture/backend/UI/cutover/recovery documentation was present and reviewed. Migration SQL was read in full; its approved scoped constraints/trigger extensions contain no existing-row backfill, UPDATE, DELETE, seed or destructive schema removal.
- Original identity: PostgreSQL17.11, `activityos.public`, localhost/127.0.0.1:5432, container `activityos-postgres`, cluster `7703460644745400354`, Demo Dance Academy `e0fbc43b-b467-4927-9b94-eaf4f8150195`.
- Actual original API connection was independently verified in Stage 7D.2A and remained unchanged at this task's preflight. The new runtime environment was checked again against the same database target without exposing credentials.
- All 26 datasets matched Stage 7D.2A IDs/counts/canonical values/hashes. No unexplained source/data/schema drift.
- Pre-migration: 18 successful matching checksums, two unchanged historical rolled-back rows, 20 migration rows total; exactly one pending migration.
- All 42 original protection triggers enabled with expected definitions; original policy versions and all historical associations unchanged.
- Old listeners: API92471 under pnpm92461, web92490 under pnpm92480; cwd/commands/ancestry verified before signalling. Both healthy and loopback bound. Watcher12355 paused T.
- All 17 previously captured PostgreSQL dump/backup archives and 127 retained original-client files matched their hashes. Existing uncommitted Stage7C/7D work was preserved.

## 3. Write-free maintenance and fresh backup

Maintenance boundary: `2026-11-13T07:44:12.530541+00:00` UTC. Only the verified original pnpm supervisors/API/web children received SIGTERM as needed. Ports4000/3000 were confirmed unserved before database migration. PostgreSQL and unrelated services were not stopped; watcher12355 was never resumed or signalled.

Database activity checks confirmed no active writer/open transaction interfering with cutover. The unchanged idle psql connection with no transaction was retained, not terminated. No broad process-group or database-session cleanup was used.

Fresh archive:

`/Users/rrishiraj/ActivityOS-backups/stage7d2b-cutover-20261113T074057Z/activityos-public-20261113T074412Z.dump`

- SHA-256: `348f11e71b5bbc3180dbcd7d25b831eec807264b8fc3ec6a3d898125dec65142`.
- Size: **237149 bytes**.
- New timestamped private directory, mode0700; exclusively created filename, no overwrite.
- Shared REPEATABLE READ READ ONLY snapshot `00000028-0000111B-1` supplied full row/schema baselines and custom-format public-schema pg_dump. The exporting transaction stayed open until dump completion, then rolled back/closed.
- Backup exit0 and pg_restore listing succeeded; new archive hash was rechecked through final preservation.

Validation restore: `activityos_7d2b_restore_20261113t074057z`.

Restore exit0 using --exit-on-error --verbose --no-owner --no-acl, retained empty public schema, preinstalled btree_gist, and omitted only the duplicate public-schema creation TOC entry. All other archive entries were retained. All26 datasets and original migration rows matched exactly; schema and42 enabled triggers matched. The known associative-AND parenthesis deparser difference in `absence_policy_notice_check` was verified explicitly; no material schema mismatch was ignored.

The validation database remains untouched after restore verification. A new derived clone was used for migration/write testing, retaining the original recovery copy. Existing recovery databases and archives were not reused, overwritten or deleted.

## 4. Final fresh isolated rehearsal

Rehearsal database: `activityos_7d1b_clone_7d2b_20261113t074057z`, created from the just-validated fresh restore.

The exact one pending migration deployed through `pnpm db:deploy`; schema validation and migration status passed. The focused policy suite passed **21/21 PostgreSQL/API tests**, including inheritance, independent overrides, return boundaries, historical references, tenant isolation, concurrent/idempotent commands, rollback, and database rejection of invalid/disabled/attendance-conflicting issuance.

Every copied original ID and original column value in all26 datasets survived these synthetic tests. Post-migration schema matched Stage7D.2A's expected schema exactly, including47 enabled protection triggers. The original database was rechecked unchanged before original deployment.

The full browser absence→attendance→credit→booking workflow had passed in Stage7D.2A and was reviewed; it was not misrepresented as newly rerun against original students. This fresh gate reran the21 focused isolated safeguards, not the complete historical test matrix. No write test targeted the original or retained recovery database.

## 5. Original migration applied

| Order | Migration | SHA-256 |
| --- | --- | --- |
| 1 | `20261113070000_hierarchical_credit_policy` | `34d0c27e4cc2b93ccb89ae2e18c85aedca4667c44a8fbeffeb58cad300109977` |

The original target was revalidated immediately before deployment: correct cluster/database/schema, one pending migration, matching source/release hashes, no listeners/writers and verified backup. `pnpm db:deploy` ran once from the new release; exit0. No automatic retry, reset, db push, migrate resolve or historical checksum rewrite.

Execution: `2026-11-13T07:46:07.963362+00:00` to `2026-11-13T07:46:08.546931+00:00` UTC.

New migration row ID: `929276fe-1529-43d1-b29d-5f08744e2f60`.

Final history: **19 successful applied migrations, two historical rolled-back rows,21 total; no pending migration**. All19 successful checksums match. All20 old migration row IDs/values remain identical; exactly one new successful row was added.

Expected changes: ClassGroupPolicyMode enum; group policy version/event tables; scoped FK/candidate keys; range exclusion/configuration/immutability checks; complementary nullable group policy references and XOR constraints; approved organization closure/credit issuance validation extensions. No session/enrollment/attendance/ledger/booking backfill or policy reclassification occurred.

Both new original group policy tables are empty. Every original group therefore inherits the unchanged organization default. Existing absence organization-policy references are unchanged; new group references are NULL on those rows.

## 6. Prisma client, builds and active runtimes

New release:

`/Users/rrishiraj/ActivityOS-backups/stage7d2b-cutover-20261113T074057Z/release`

The approved source was exported to this separate location, installed from the frozen lockfile offline, validated and prebuilt before maintenance. After original migration success, Prisma6.19.3 was generated again in the new release, schema validation/API type checks/API build/web production build and migration status all passed.

The active API resolves its matching generated client from the new release; model metadata includes ClassGroupMakeUpPolicyVersion and ClassGroupMakeUpPolicyEvent. Client generation preceded startup. No stale client preload is active. The original repository's old client/build files remain retained and inactive rather than being overwritten.

| Runtime | Active listener / supervisor | State |
| --- | --- | --- |
| API | 27824 / 27814 | loopback4000, NODE_ENV=development, healthy200 |
| Web | 27577 / 27567 | loopback3000, NODE_ENV=production, healthy200 |
| Watcher | 12355 | remains paused T; never resumed |

Startup used existing `pnpm --filter @activityos/api start` and `pnpm --filter @activityos/web start` from the verified new release. No dev watcher or unrelated service was started. The web bundle targets `http://127.0.0.1:4000/api/v1`.

API first started with GROUP_CREDIT_POLICY_WRITES_ENABLED=false. After read-only smoke and preservation passed, only that new API was restarted with the approved true flag. The web did not restart for flag activation. Current cwd is the new release's apps/api or apps/web as appropriate; only one intended listener owns each port.

## 7. Preservation and protection verification

All26 protected datasets retain every original ID and original column value. Only intentionally added nullable columns are excluded for old-column hash comparisons. Existing organization policy values, historical absence bindings/notice evidence, credits/ledger, bookings/cancellations and attendance submissions remain unchanged.

| Dataset | Before/after count | Matching original-column SHA-256 |
| --- | ---: | --- |
| `absence_make_up_events` | 6 / 6 | `7105062dfc988c4bed0ade1b4be15d7ac6ce9c6bd17ce578879cc9d0d982591b` |
| `absence_requests` | 3 / 3 | `24c7ce06660538397700d07de0579a6d87c9edb76f1e9a0ee34571bd81c0c325` |
| `attendance_events` | 50 / 50 | `88a68c44d9b605b876221ed1f53a2a0b43cd684ea74009bab00b9fa3c446a6e5` |
| `attendance_records` | 31 / 31 | `ddc232c44b5234a8b21e7b165069bd333b0d8c9b911134fc02d80bf729ff951a` |
| `attendance_sheets` | 10 / 10 | `a3b6c3df72f0e9235e672aff1c7b4750d42938ffae99d970523845524d6a3862` |
| `class_group_instructor_assignments` | 7 / 7 | `1ebfdb8175e401af97c206f8201c19eb006481155d21329fb0acfec179f04c9e` |
| `class_group_make_up_compatibilities` | 3 / 3 | `5da474b10f16b7b561d65395b667e70bed023eef34dfc078f19f51a21a11d9c5` |
| `class_groups` | 6 / 6 | `0849a160103f9e4581204884503dbbf834821c7161b24f3b1b86615c66236419` |
| `class_session_history` | 36 / 36 | `0d40ee9f605b0aa3d2907e05d8c34ce8cfebb562936d513fa0b9ac578c24a815` |
| `class_sessions` | 32 / 32 | `a3ce42f4bfd0c6dd78cecad34c820f9b39bbdd61b78e5ba569482f68c557b0ee` |
| `credit_transactions` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `enrollments` | 42 / 42 | `aa5e9794b903ec8afbf98e23cf70684b094db3f407525ec3d7bd2c7565965547` |
| `instructors` | 6 / 6 | `3604bc77c77cc1c527aedfb63bf0689909001a41101a1dc3d07a93d242490ba1` |
| `legacy_credit_policy_approvals` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_events` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_records` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_booking_events` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_bookings` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_credits` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `organization_make_up_policy_versions` | 1 / 1 | `1e014ccaabf3956481b9c83540c5ac2e27f2c524988944ddcd42a52a0c863cff` |
| `organization_timezone_versions` | 1 / 1 | `77b510f84fb6bddf89a33807396dac8f27e14a6d600e3f90302855e25748f467` |
| `organizations` | 1 / 1 | `adb252335d187fa2a2c76a146fa818d6b9e964e5cb5b4fdd724789364d0280e3` |
| `recurring_schedule_pauses` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `recurring_schedule_versions` | 6 / 6 | `7c1f0c0513f99454fa80e04b9544314a7dedf8262c1577c782bba338eef849d9` |
| `recurring_schedules` | 6 / 6 | `7cd90b8f7c7a29426031d3214d976bc24a64bc2ab6fef2293c1e1ef946db4ec6` |
| `students` | 27 / 27 | `a85c5c9b9acb96b0e37d2b1f39a62d56f3e1803f592cb550d1a4ba2dad595210` |

All47 expected protection triggers are enabled: **45 ordinary O and two ALWAYS A**. The old42 definitions/states survive, with only the approved associated function extensions; all new constraints and post-migration schema match the fresh rehearsal, apart from the explicitly recorded equivalent CHECK deparser formatting.

All17 old archives retain their hashes, the fresh archive retains its recorded hash, and old retained-client files are unchanged. No original business test records or policy versions/events were added. Original credit ledger and booking tables remain empty, consistent with the baseline. No attempt was made to resolve the historical enrollment-origin discrepancy.

Canonicalization is unchanged from Stage7D.2A: UTC/ISO read-only repeatable-read row JSON ordered by primary key, all pre-existing columns, explicit nulls, sorted object keys, compact UTF-8 serialization with trailing newline, SHA-256. Full manifests, snapshots, migration/schema comparisons and queries are retained in the private cutover directory.

## 8. Application smoke results

**37 original read-only API checks passed**, both before and after local flag activation:

- Health and organization identity/current policy/history, including existing absence-policy alias.
- Effective policy and empty override history for all six original groups: source ORGANIZATION, same existing default ID.
- All three historical absence details and eligibility reads: same original policy IDs and notice evidence, no re-resolution to current rules.
- Session list/detail/calendar, persisted session policy and attendance GET, attendance workspace.
- Bounded group/instructor lookup and students page; no unbounded selector query.
- Credit list/balance and booking list valid empty states; random booking UUID returned tenant-safe404.

Real Chromium original-environment smoke passed in guarded and enabled-runtime phases. It verified Settings discovery/current/history, understandable invalid-date validation, review-before-save without confirming a write, read-only session policy, Calendar/Attendance, historical absence policy, operational Absences/Credits/Bookings and Settings navigation. The harness blocked every original API method except GET/HEAD/OPTIONS and verified zero mutation requests/page exceptions.

Original Class Group workspace GETs can synchronize compatibility mirrors. As required by the runbook, those were not invoked for original preservation smoke; pure scoped policy APIs for all six groups were checked instead. Full Class Group policy UI/write/return flows were already verified on isolated databases. No original synthetic policy, student, absence, credit, booking or attendance write was used to manufacture a smoke pass. There are no original booking receipts to open; empty history and not-found behavior were verified honestly.

No unexpected HTTP500/Prisma/enum errors appeared in API/web runtime logs. Preservation comparisons passed after each smoke phase and after flag activation.

## 9. Local policy-write activation

**Enabled for the intended local development capability**, per Stage7D.2A checkpoint9 and this explicit Stage7D.2B authorization:

- NODE_ENV=development.
- MAKE_UP_BOOKING_ADMIN_ENABLED=true.
- GROUP_CREDIT_POLICY_WRITES_ENABLED=true.
- API bound only to127.0.0.1; local request/tenant/DTO/idempotency/database guards unchanged.
- Production-mode mutation rejection was verified by the fresh isolated safeguard suite; no production guard was weakened.

Flag activation exposes the reviewed feature; it did not create a policy or enable existing organization credits. **The original default remains credits disabled.** Historical disabled policies and Maya's previous absence are not rebound or repaired. Administrators can now make explicit future-effective business decisions through Settings/Class Group Policies; those decisions are separate from deployment smoke.

There is still no production authentication/RBAC. This is controlled loopback local administration, not unrestricted production policy writing or public-production readiness.

## 10. Failures, recovery and operating limitations

No backup, restore, migration, preservation, build or runtime recovery failure occurred. The first browser harness used an unscoped alert selector that also matched Next.js's route announcer. It was corrected in the private test harness to target the policy panel; the application was unchanged. Original data preservation passed even on that attempt. Subsequent guarded/enabled browser checks passed. No original restore or destructive rollback was attempted.

Retain the fresh archive, untouched restore-validation database, rehearsal database, prior runtimes/client artifacts and all audit history. After policy timelines/scoped absences or credits are created, do not restart the old Stage7C runtime or assume an old-client downgrade is safe. A database restore would discard post-backup business/audit writes and requires separate impact assessment and authorization. Do not resume watcher12355 or start a conflicting root dev process; the active approved API/web run from the new release.

Historical empty-install replay limitations remain disclosed and unresolved; this deployment was the validated original-database upgrade path. Existing administrator identity evidence/public RBAC/database-role hardening limitations are unchanged. No additional feature milestone was started.

## 11. Evidence and final status

Private evidence directory:

`/Users/rrishiraj/ActivityOS-backups/stage7d2b-cutover-20261113T074057Z`

Key artifacts: authorization, source manifest, maintenance timestamps/signals, baseline/hash/schema inventories, backup/restore details/logs, isolated regression output, original deployment record, added migration row, post-migration and final preservation, active-client metadata, guarded/active runtime PID records, read-only API results and browser logs/screenshot.

**Stage7D controlled local cutover completed and verified. GO for controlled local pilot use.** No remaining cutover blocker. Public production remains NO-GO.

Only this new repository report was added by the cutover task; existing uncommitted source/schema/migration/UI/test/docs work remains intact. No public deployment, unrelated application changes, Git staging, commit or push occurred.
