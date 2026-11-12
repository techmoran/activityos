# Stage 7C.6H — Final isolated provisioning rehearsal

**Rehearsal result: PASS — GO to request controlled local cutover authorization.**
**Original deployment/provisioning execution remains NOT AUTHORIZED.** Public
production remains NO-GO. No unexpected/material discrepancy was found; nothing was
repaired or patched to obtain this result.

Report captured UTC: `2026-11-12T08:05:56.483742+00:00`.
Evidence timestamps are UTC; operator timezone America/Los_Angeles. These are technical
rehearsal timestamps, not administrator approval timestamps.

## 1. Reviewed artifact identity

Runbook: [`docs/stage7c6g-final-cutover-runbook.md`](stage7c6g-final-cutover-runbook.md).
Exact supplied SHA-256 verified before and after rehearsal:
`4a129255c9350a82d2c8eb48b172cb237f2aa963d5ee2e24a9dc93b5e021c835`.

Provisioning SQL was extracted between the runbook's PROVISION_SQL markers without
editing a byte. Exact SQL SHA-256:
`b3293ca1cbc8bebf1cd878a2e3d2de8d15739924657027fe12b2cb1c971a7014`.
The same SQL bytes were executed for first success, idempotent retry and wrong-target
parameter rejection; only the explicit target database variable/connection named the
new isolated clone. The runbook itself and all existing source files remain unchanged.

## 2. Fresh clone identity and source snapshot

Original identity independently queried READ ONLY: PostgreSQL **17.11**,
`activityos.public`, cluster `7703460644745400354`, Demo Dance Academy,
organization `e0fbc43b-b467-4927-9b94-eaf4f8150195`.

**New isolated database:** `activityos_c6g_provision_20261112t075934z`.
It matches the reviewed SQL's permitted isolated target prefix, is shorter than
63 bytes, was newly created with template0 and positively verified empty before restore.
It is not activityos, activityos_backup_restore_test or any existing recovery DB.

Original source used one **REPEATABLE READ READ ONLY exported snapshot**,
`00000001-0000143B-1`, captured `2026-11-12T08:00:31.087594+00:00`. Complete canonical row/schema
baseline and pg_dump used this same snapshot while the export transaction remained
open. Dump stream: 169,180 bytes, SHA-256 `3fd41c3da9d826173439531c7345322db38b48e33e4883f5c27d4980a226d0aa`.
The dump was held in memory for restoration; no existing archive was written,
overwritten or deleted, and no fresh archive file was required.

Restore exit **0**, using --exit-on-error --verbose --no-owner --no-acl. Preinstalled
btree_gist only in the new clone and omitted exactly the duplicate public-schema
creation TOC entry. No original schema/object or trigger was disabled/modified.

All **21 source application datasets** plus all **17 migration-history rows** matched
the source snapshot by ID, every column and canonical SHA-256 before migration.
The source had 15 successful migrations plus two historical rolled-back rows; all
15 successful checksums matched repository bytes. Clone old-schema triggers: 21.

One expected restore rendering exception was explicitly proved: PostgreSQL flattened
parentheses in absence_policy_notice_check while preserving the identical three AND
predicates. The raw definitions and equivalence proof are retained in
`schema-deparser-exception.json`. No unexplained schema difference was ignored.

## 3. Isolated migration rehearsal

Command: `pnpm db:deploy`, **DATABASE_URL overridden only in that subprocess to the
new isolated clone**, never the normal API connection. Exit **0**. Exactly these
pending migrations applied in required order:

| Order | Migration | Exact SHA-256 |
|---|---|---|
| 1 | `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| 2 | `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| 3 | `20261111200000_make_up_attendance_history_protection` | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

Prisma migration status exit **0**, up to date on clone. Clone now has **18 successful
migrations plus the same two historical rolled-back rows (20 total history rows)**.
Every original 17-row history value is unchanged; exactly three new successful rows.

All 21 old datasets preserved through migration. C1's three new nullable ledger fields
are the only excluded columns in original-column hash comparison; ledger is empty and
no original values were populated or rewritten. Migrated schema matches the retained
successful C6AR migrated-schema inventory exactly. All 21 original trigger definitions
survive; clone has **42 enabled protection triggers: 40 O and two ALWAYS A**.
No historical migration SQL, checksum or metadata was rewritten.

## 4. Executed provisioning tests

Tests deliberately ran in this order, as the reviewed runbook permits:

| Scenario | Actual result | Result |
|---|---|---|
| Induced failure after three inserts, before COMMIT | Division-by-zero error, psql exit 3; full transaction rolled back | PASS |
| Rollback preservation | All 27 post-migration table manifests (26 app + history), complete schema and zero compatibility rows match pre-test | PASS |
| Exact reviewed SQL, initial success | Exit 0 and logged COMMIT; notice reports 3 inserts / 0 NOOPs | PASS |
| Exact reviewed SQL, repeated success | Exit 0 and logged COMMIT; notice reports 0 inserts / 3 NOOPs | PASS |
| Idempotent values | Every row value including IDs/created_at/updated_at and schema unchanged across retry | PASS |
| All 36 directional pairs | Exactly 3 enabled intended same-group pairs; 33 absent/default-DENY pairs | PASS |
| Target guard | Exact SQL connected only to clone, deliberately passed target variable activityos; rejected with exit 3 before application writes | PASS |
| Target rejection preservation | All rows, migration history and schema identical afterward | PASS |
| Organization/class-group scope | Every mapping references the pilot organization and correct ACTIVE source/destination; zero invalid scope references | PASS |
| Old data/history/protection | Old21datasets preserved; non-compatibility tables and migrated schema/triggers unchanged by provisioning | PASS |

### Failure variant provenance

For the rollback test **only**, a separate labelled SQL test copy inserted
`SELECT 1/0;` immediately before COMMIT, after the exact insert/assertion/audit path.
Its SHA-256 was
`2ffc0e137718ba5f161854d80cb423d3975f8a6bb001d3f8736a19b34873a655`.

It is not misrepresented as the exact production SQL. Logs prove three inserts were
reached before the deliberate error. ON_ERROR_STOP closed the connection and rolled
back all three rows and temporary state; old rows/schema/history matched exactly.
No test error was automatically repaired. Initial success and retry used the unchanged
reviewed SQL hash above, not this failure variant.

## 5. Exact isolated mapping outcome

Only these rows were committed, all in organization
`e0fbc43b-b467-4927-9b94-eaf4f8150195`:

| Class group | Source UUID → destination UUID | New isolated compatibility row ID | Enabled |
|---|---|---|---|
| Bharatanatyam · Intermediate | `1c77a299-967f-4173-9876-4e2248135840` → `1c77a299-967f-4173-9876-4e2248135840` | `6602b79c-6d9f-48b8-8878-3a01c6c66a30` | true |
| Contemporary Dance | `78e76b7d-5f84-41f6-9f87-a1404eb577a3` → `78e76b7d-5f84-41f6-9f87-a1404eb577a3` | `7da20589-cc5a-4a28-8c99-630ca9598d57` | true |
| Bharatanatyam · Beginners | `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` → `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` | `afd3fc1b-8150-4438-9014-990aedff90f1` | true |

These compatibility UUIDs exist **only in the retained isolated clone**. They are not
original-database IDs or reusable original provisioning expectations. Original execution
would generate its own UUIDs and require a separate audit/authorization.

Read-only CROSS JOIN verification enumerated all six groups and 36 distinct directed
pairs, not merely an aggregate count. All six groups belong to the exact organization
and remain ACTIVE; 30 cross-group pairs and excluded Integration Batch Tested, Karate
Dance and Nadam Test 1 same-group pairs have no mapping and default to DENY. No reverse
or same-group default was inferred. Service and database trigger still require an
explicit enabled directional compatibility.

Isolation evidence consists of fixed-organization SQL predicates/locks, verified
composite foreign keys, zero wrong-tenant/group anti-join results and unchanged other
tables. Original data contains one organization; no extra synthetic tenant was added
and no new multi-tenant API attack suite is claimed by this rehearsal. The wrong-target
negative test remained connected to the clone throughout; it never connected for a
write to activityos.

## 6. Protected datasets and integrity

The following source and final-clone hashes match for every original column and ID:

| Protected dataset | Original / clone rows | Canonical SHA-256 |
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

Before/after full clone snapshots also prove that only class_group_make_up_compatibilities
changed during provisioning. Other 25 application datasets and the migration-history
dataset did not change relative to the post-migration baseline. No booking, ledger,
attendance event or fake enrollment was created. Four other new C1/C4 tables remain
empty. The initial, repeat and rejection paths preserve all 42 trigger definitions /
enable states and the complete migrated schema.

Executed original/clone read-only integrity checks both show zero violations for:
ACTIVE enrollment uniqueness; enrollment end metadata; transfer target/student/tenant
links; enrollment scope; attendance sheet/session/enrollment/student/group scope;
audit references; submitted unmarked records; sheet status/submission timestamps;
draft historical roster conflicts; credit ledger scope/legacy shape; unvalidated FKs.
Booking/make-up attendance tables correctly exist only on the clone.

Credit/ledger tables contain zero rows: their preservation and constraints were
verified, but this task does not claim a new issuance/consumption/cancellation or
browser workflow regression. Likewise, no TRUNCATE destructive probe was rerun;
installed guard definitions/ALWAYS states are exact and the earlier dedicated guard
rehearsal remains separate evidence. Historical enrollment provenance is untouched.

## 7. Original preservation and source safety

After the clone tests, the original still matches the shared source snapshot:

- All 21 application dataset ID/value hashes and schema unchanged; no concurrent row
  differences observed during this window.
- All 17 migration rows unchanged; 15 successful checksums match and the same three
  Stage 7C migrations remain pending.
- Original 21 protection triggers enabled unchanged; original booking/compatibility /
  make-up attendance schema still absent.
- All 18 original installed Stage 7B Prisma client files unchanged; no generation or
  client pin/cutover performed.
- All 16 existing backup archive hashes unchanged, including the C6D recovery archive.
- Original API 34259 healthy 200; watcher 12355 remains paused T. Neither restarted,
  resumed or reconfigured. PostgreSQL was never stopped.
- All 294 frozen candidate entries, the reviewed runbook and every pre-existing source
  byte unchanged. Branch main, HEAD e2f6f289f0ef8be34529bc1cce395a25adac1edf;
  Git index unchanged. Only this new repository report was created.

No original write/migration/provisioning, API restart, watcher resume, client replacement,
existing backup change, Git staging/commit/push or deployment occurred. Isolated DB,
rollback variant, exact SQL and evidence are retained; no recovery DB was reused/deleted.

## 8. Evidence, limitations and next decision

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7c6h-rehearsal-20261112T075934Z`.

Key artifacts: original-identity/source-shared-snapshot/source-dump-stream JSON;
source-snapshot and clone-before-migrations; restore logs/TOC; isolated-prisma-deploy /
status logs; clone-after-migrations; exact/induced-failure SQL; provision-executions;
rollback/initial/repeat/target-rejection stdout/stderr; clone snapshots after each
operation; all-36-direction-verification; all-21-protected-dataset-comparison;
original/clone integrity; preservation-verification and final scope closure.

No unexpected discrepancy remains. The fresh-original-clone upgrade/provision path
passed; **the historical empty-install replay limitation is unchanged**, because the
old 24-session backfill is already applied on this clone's source. No from-empty replay
was claimed or modified here. The retained broad 678 tests were not rerun; this report
lists only the actual focused operations/assertions above.

**GO:** request the exact separate original-cutover authorization in the reviewed G
runbook; its previously outstanding provisioning rehearsal is now evidenced.
**NO-GO:** original migration/provisioning/runtime cutover until that authorization,
source/supplement approval, maintenance window and fresh pre-cutover recovery gate.
Administrator name/time and independent identity evidence remain pending; reported
policy/authority/no-additional-age-skill confirmation is not independent verification.
Public production remains NO-GO under the existing security limitations.

This new report is supplemental to the frozen 294-file manifest; review/hash it explicitly
with the execution package rather than silently editing the old candidate/runbook.
No execution authorization is inferred from this rehearsal PASS. STOP after reporting.
