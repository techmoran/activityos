# Enrollment migration-history reconciliation incident

## Authorization and outcome

The user authorized one guarded checksum-field update on the original development database, subject to successful preflight, fresh backup validation and preservation verification. The authorization explicitly acknowledged that the original applied SQL is unavailable and classified the operation as manual history reconciliation, not an ordinary migration.

**2026-11-09: stopped before the update because isolated backup restoration validation failed. No reconciliation transaction or UPDATE was executed. Stage 7A remains unapplied.**

## Target and provenance

- PostgreSQL 17.11, `activityos.public`, container `activityos-postgres`.
- Demo Dance Academy: `e0fbc43b-b467-4927-9b94-eaf4f8150195`.
- Migration: `20261102020000_enrollment_history`.
- Migration row: `a0710495-5864-425b-b2e0-df78d586472c`.
- Recorded checksum, unchanged: `530a06259f4e7d0bda288a0a10dc3f633f987ae3b1dd7f5e74cb9b2ec84dd5ed`.
- Authorized repository checksum: `e466e5b60b565bc4a6fa5fcbfd026deb6ad8ba6093799239b81dfb4325be3d95`.
- Started: `2026-11-02T09:26:13.302631+00:00`; finished: `2026-11-02T09:26:13.312735+00:00`; applied steps: 1; rollback timestamp and logs: NULL.

Targeted Git, VS Code history/editor backup, ActivityOS backup and repository-copy searches did not recover the original bytes. No Time Machine backup destination was configured. The first committed SQL matches the current file but postdates application. Historical executable SQL equivalence remains unknown; the current file is not claimed to be the original executed SQL.

Prior isolated rehearsal: `activityos_history_reconcile_20261109t082406z`; evidence in `/Users/rrishiraj/ActivityOS-backups/migration-history-reconciliation-20261109T082406Z/`. That rehearsal changed exactly one checksum on its clone, preserved all application data and schema, and demonstrated that `migrate resolve --applied` fails with P3008 for this successful migration. It did not authorize skipping this operation's fresh backup gate.

## Fresh backup and failed restore gate

Evidence directory: `/Users/rrishiraj/ActivityOS-backups/migration-history-authorized-20261109T214518Z/`.

- Archive: `activityos-public-fresh.dump`, custom format, public schema.
- Created: `2026-11-09T21:45:55.758132+00:00` (manifest timestamp).
- Size: 103316 bytes.
- SHA-256: `b2a60ad7fd75a7f2322c8ad8cac48a6f45e32d71c0b6b6c924dfb35e34b01dc5`.
- `pg_restore --list` succeeded; archive listing retained.
- Fresh validation database: `activityos_history_authorized_verify_20261109t214518z`, retained without reuse or deletion.
- `pg_restore --exit-on-error` returned exit 1. The command wrapper did not persist its captured stderr, so the exact server exception text is unavailable.
- Read-only examination found the archive begins schema creation with `CREATE SCHEMA public`, while the template0-created validation database already has public. The clone contains zero public tables and zero public enums. This supports an initial public-schema creation collision; restoration was not validated.

Per the explicit stop-on-backup-validation-failure instruction, no corrective restore, checksum update or further isolated write was attempted. The backup is retained but must not be represented as successfully restore-validated. A later approved continuation should use a new uniquely named validation database and an explicit restore plan accounting for existing public schema and required extensions, without modifying retained recovery databases.

## Preservation and checks

Read-only snapshots before preparation and after stopping matched all 15 application datasets by complete canonical row values, IDs, counts and SHA-256, as well as all migration-history rows and public schema inventory. Manifests and full snapshots are retained outside the repository.

Counts: organizations 1; students 27; instructors 6; class groups 6; enrollments 42; recurring schedules 6; schedule versions 6; pauses 0; instructor assignments 7; timezone versions 1; sessions 31; session history 35; attendance sheets 7; attendance records 23; attendance events 37. Migration history contains 15 rows, including 13 successfully applied migrations.

The other 12 successfully applied checksums matched repository files. The target mismatch remains unchanged. Both attendance audit triggers remained enabled; constraints, indexes and schema inventory were unchanged. Preflight enrollment integrity checks returned zero duplicate active pairs, invalid periods, invalid transfer relationships or missing transfer targets. Since every row and schema object remained unchanged, those checks remain valid.

Prisma migration status returned exit 1 identifying only `20261109080000_absence_policy_foundation` as pending. No Stage 7A tables were present. No migration was applied and no migration SQL or Prisma schema was edited.

Canonicalization reuses the reviewed rehearsal algorithm: REPEATABLE READ READ ONLY, UTC, ISO YMD and extra_float_digits 3; PostgreSQL to_jsonb rows ordered by id; UTF-8 Python JSON with sorted object keys, compact separators, ensure_ascii=False and one terminal LF; SHA-256 of saved bytes. NULL serializes as JSON null. Schema inventory includes columns/defaults, constraints, indexes, enum values, public functions and noninternal trigger definitions/enabled state.

## Authorized logical statement — NOT EXECUTED

```sql
UPDATE public._prisma_migrations
SET checksum = 'e466e5b60b565bc4a6fa5fcbfd026deb6ad8ba6093799239b81dfb4325be3d95'
WHERE id = 'a0710495-5864-425b-b2e0-df78d586472c'
  AND migration_name = '20261102020000_enrollment_history'
  AND checksum = '530a06259f4e7d0bda288a0a10dc3f633f987ae3b1dd7f5e74cb9b2ec84dd5ed'
  AND finished_at IS NOT NULL
  AND rolled_back_at IS NULL;
```

A future execution must still satisfy fresh backup validation, exact metadata comparison, bounded timeouts, row locking, exactly-one-row assertion, transaction-local checksum-only comparison, and full postflight. No transaction guard success is claimed for this stopped operation.

## Remaining limitations

The existing occurrence-identity migration requires 24 specific historical session/history fixtures and cannot initialize an empty database as written. This separate replay limitation remains unresolved. Original historical SQL provenance remains unavailable. Stage 7A is still pending and requires separate deployment authorization after successful reconciliation verification.


## 2026-11-09 — Backup restoration validation recovery

Under separate authorization limited to backup validation, the existing archive SHA-256 was recomputed and matched exactly:
`b2a60ad7fd75a7f2322c8ad8cac48a6f45e32d71c0b6b6c924dfb35e34b01dc5`.
`pg_restore --list` succeeded. The archive was not modified.

Evidence: `/Users/rrishiraj/ActivityOS-backups/restore-validation-recovery-20261109T215522Z/`.
Exact commands/exit codes are retained in `commands.json`; each command has separate stdout/stderr logs. Full snapshots, manifests, reviewed TOC list, original/clone schema inventories and `verification-report.json` are retained alongside them.

### Confirmed restore failure

A newly created disposable database, `activityos_restore_error_20261109t215522z`, was used without reusing any previous validation database. Its initial state included an existing public schema and zero application tables. The restore used `--exit-on-error --verbose --no-owner --no-acl` and reproduced exit 1 with this exact error:

```text
pg_restore: creating SCHEMA "public"
pg_restore: while PROCESSING TOC:
pg_restore: from TOC entry 5; 2615 2200 SCHEMA public pg_database_owner
pg_restore: error: could not execute query: ERROR:  schema "public" already exists
Command was: CREATE SCHEMA public;
```

This confirms the previously suspected collision. The original earlier attempt did not retain stderr; the quoted text is the newly captured reproduction, not a recovered earlier log.

### Corrected isolated procedure

A second uniquely named template0 database, `activityos_restore_valid_20261109t215522z`, was created. The reviewed alternative retained its existing empty public schema, preserving that schema's default owner, and commented out exactly the single `SCHEMA - public` creation TOC entry in an external use-list. The schema comment and all application entries were retained. The dump archive itself remained byte-identical. No DROP SCHEMA was required.

The original has `btree_gist` 1.7 in public. The schema-filtered archive omits the extension declaration, so that dependency was installed in the newly created empty validation database before restoration, with a transaction guard on the exact disposable database name and empty public application tables. No extension or schema operation targeted the original database.

Corrected restore command (archive streamed to stdin):

```sh
/Applications/Docker.app/Contents/Resources/bin/docker exec -i activityos-postgres \
  pg_restore -U activityos -d activityos_restore_valid_20261109t215522z \
  --exit-on-error --verbose --no-owner --no-acl \
  --use-list=/tmp/activityos-restore-use-list-20261109t215522z.txt \
  < /Users/rrishiraj/ActivityOS-backups/migration-history-authorized-20261109T214518Z/activityos-public-fresh.dump
```

The reviewed use-list is also preserved outside the container as `restore-use-list.txt` in the evidence directory. Restore exit code: **0**; no SQL errors were reported. Both newly created databases and all prior recovery databases were retained.

### Verification results

All 15 protected application datasets matched by complete canonical row values, primary-key inventories, counts and SHA-256 hashes. The comparison reused the documented canonicalization algorithm above. Original-before, restored and original-after matched; the original also still matched the archive's previously captured baseline.

| Dataset | Rows | IDs, values and SHA-256 |
| --- | ---: | --- |
| organizations | 1 | Match |
| students | 27 | Match |
| instructors | 6 | Match |
| class_groups | 6 | Match |
| enrollments | 42 | Match |
| recurring_schedules | 6 | Match |
| recurring_schedule_versions | 6 | Match |
| recurring_schedule_pauses | 0 | Match |
| class_group_instructor_assignments | 7 | Match |
| organization_timezone_versions | 1 | Match |
| class_sessions | 31 | Match |
| class_session_history | 35 | Match |
| attendance_sheets | 7 | Match |
| attendance_records | 23 | Match |
| attendance_events | 37 | Match |

All 15 migration-history rows matched exactly, including the unreconciled target checksum. Schema inventories, constraints and validation states, indexes, enum values, public function definitions and trigger definitions/enabled states matched. Both attendance append-only audit-protection triggers remained enabled. Enrollment duplicate-active-pair, invalid-period/date, invalid-transfer and missing-transfer-target checks all returned zero. Restoring with `--no-owner --no-acl` intentionally does not rehearse archive ownership/ACL replay; this result validates application/schema/data recovery, not a complete role/privilege disaster-recovery procedure.

No original database rows or schema objects changed. No `_prisma_migrations` UPDATE, reconciliation operation, migration deployment or Stage 7A application was executed. Stage 7A tables remain absent. Historical SQL provenance and the existing clean-install replay limitation remain unresolved. Successful backup validation does not itself authorize continuing the checksum reconciliation within this task.


## 2026-11-09 — Authorized original-database reconciliation completed

The user separately authorized ONLY the previously rehearsed single checksum-field update and its verification after the backup restoration gate passed. No migration deployment, application-record modification, schema change or commit was authorized or performed.

**Migration-history checksum reconciliation completed and verified. Stage 7A remains unapplied.**

Target: PostgreSQL 17.11, `activityos.public`, container `activityos-postgres`; Demo Dance Academy `e0fbc43b-b467-4927-9b94-eaf4f8150195`.

Migration `20261102020000_enrollment_history`, row `a0710495-5864-425b-b2e0-df78d586472c`:

- Old checksum: `530a06259f4e7d0bda288a0a10dc3f633f987ae3b1dd7f5e74cb9b2ec84dd5ed`.
- New checksum: `e466e5b60b565bc4a6fa5fcbfd026deb6ad8ba6093799239b81dfb4325be3d95`.
- Transaction timestamp: `2026-11-09T22:01:39.293513+00:00`.
- Transaction-local verification timestamp: `2026-11-09T22:01:39.298621+00:00`.

### Backup, freshness and pre-operation evidence

The validated backup `/Users/rrishiraj/ActivityOS-backups/migration-history-authorized-20261109T214518Z/activityos-public-fresh.dump` was rehashed and still matched `b2a60ad7fd75a7f2322c8ad8cac48a6f45e32d71c0b6b6c924dfb35e34b01dc5`. Retained successful restore evidence was reviewed, and the existing restored database `activityos_restore_valid_20261109t215522z` was re-read with read-only queries: every application row, migration-history row and captured schema object still matched the original's fresh pre-operation snapshot.

No separate time-based backup freshness policy was found in README/docs. Since all current data and captured schema still matched the validated backup baseline exactly, that backup remained applicable; no additional backup or validation database was needed. Full fresh original before/after snapshots were captured in this execution.

Execution evidence directory: `/Users/rrishiraj/ActivityOS-backups/checksum-reconciliation-executed-20261109T220046Z/`. It contains `preflight.json`, `identity.json`, full canonical before/after datasets and manifests, schema inventories, validated-restore recheck snapshots, enrollment checks, exact `executed-transaction.sql`, stdout/stderr transaction logs, `transaction-result.json`, Prisma status output and `verification-report.json`.

### Transaction guards and exact change

The retained SQL contains the exact logical UPDATE documented above, inside a single explicit transaction. It sets lock_timeout to 5 seconds and statement_timeout to 30 seconds, pins public search path, UTC and canonical serialization settings, and revalidates database, schema and PostgreSQL version. It locks the exact target row with FOR UPDATE, compares its entire JSON row to the expected successful-application metadata, and compares all migration-history rows to preflight before updating.

The database-side row-count assertion required exactly one affected row. Before COMMIT, all migration-history rows were compared to an expected complete history in which only the authorized checksum differed. All guards passed. The command exited successfully and post-commit readback independently verified the committed result. There were no additional UPDATE, INSERT or DELETE statements against the original database.

All other fields of the target row, including started_at, finished_at, applied_steps_count, rolled_back_at and logs, remained unchanged. Every other migration row remained unchanged. All 13 successfully applied migrations now match local migration-file checksums. Historical nonsuccessful migration records were retained unchanged.

### Preservation verification

All 15 application datasets matched by IDs, counts, complete row values and canonical SHA-256 before/after. The exact hashes below apply to both snapshots, using the previously documented serialization algorithm.

| Dataset | Rows | Before = after SHA-256 |
| --- | ---: | --- |
| attendance_events | 37 | `db954f02e84d46f5981481ee3d9c84c24500dc547fd84c2353e48b64f598666c` |
| attendance_records | 23 | `63ad48a8f4950093980feb9903e43f889259f1bb6fd898d9f1a6075e90e2a25f` |
| attendance_sheets | 7 | `4bea51a415cac8fbc1138e622427099dafc1bf07d207cb2f2abc0888fe1698a1` |
| class_group_instructor_assignments | 7 | `1ebfdb8175e401af97c206f8201c19eb006481155d21329fb0acfec179f04c9e` |
| class_groups | 6 | `0849a160103f9e4581204884503dbbf834821c7161b24f3b1b86615c66236419` |
| class_session_history | 35 | `0cf17a7ebaf8fca2083cf21bf819b28c661d71febbef11ba6596d1480b0d89bc` |
| class_sessions | 31 | `43571de531f35a0e3bd714caf3fcaf75887e17e39d911f6f284e8f679fdc6dc1` |
| enrollments | 42 | `aa5e9794b903ec8afbf98e23cf70684b094db3f407525ec3d7bd2c7565965547` |
| instructors | 6 | `3604bc77c77cc1c527aedfb63bf0689909001a41101a1dc3d07a93d242490ba1` |
| organization_timezone_versions | 1 | `77b510f84fb6bddf89a33807396dac8f27e14a6d600e3f90302855e25748f467` |
| organizations | 1 | `adb252335d187fa2a2c76a146fa818d6b9e964e5cb5b4fdd724789364d0280e3` |
| recurring_schedule_pauses | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| recurring_schedule_versions | 6 | `7c1f0c0513f99454fa80e04b9544314a7dedf8262c1577c782bba338eef849d9` |
| recurring_schedules | 6 | `7cd90b8f7c7a29426031d3214d976bc24a64bc2ab6fef2293c1e1ef946db4ec6` |
| students | 27 | `a85c5c9b9acb96b0e37d2b1f39a62d56f3e1803f592cb550d1a4ba2dad595210` |

Captured schema objects, constraints and validation states, indexes, enums, public function definitions and trigger definitions/enabled status were identical. Both attendance audit-protection triggers remained enabled. Enrollment duplicate-active-pair, invalid-period/date, invalid-transfer and missing-transfer-target checks each returned zero before and after.

Prisma migrate status returned exit 1 solely because `20261109080000_absence_policy_foundation` is pending. Stage 7A is the only pending migration; no Stage 7A tables appeared. No migration was applied. No Prisma resolve/deploy/dev/reset/db-push command was used.

### Remaining limitations and boundary

The original applied SQL remains unavailable. This is an explicitly approved manual metadata reconciliation accepting the current repository artifact as the reference going forward; it does not prove historical SQL equivalence or recover historical execution provenance. The previously documented empty-database replay limitation of the occurrence-identity migration remains unresolved. Ownership/ACL replay was not part of backup validation. Existing recovery databases and backups were retained.

Only this incident document was changed in the repository by this execution. Existing Stage 7A and other uncommitted work was preserved. No commit was created. Stage 7A remains unapplied; Stage 7B was not started.


## 2026-11-09 — Stage 7A original database deployment outcome

Under separate explicit authorization, ONLY the existing isolated-tested additive migration `20261109080000_absence_policy_foundation` was deployed to PostgreSQL 17.11 `activityos.public` in `activityos-postgres` using Prisma 6.19.3 and the established `pnpm db:deploy` workflow. The migration bytes matched the retained isolated-test checksum `807d35674a2d6db15b3601442979d3ae06db6c0eea0477443fefb74bb8b23fd3`. The SQL was reviewed in full: no existing application table columns, existing row values or attendance audit triggers were modified; all table ALTERs target the new absence tables. No migration SQL, Prisma schema or application source was edited.

Evidence directory: `/Users/rrishiraj/ActivityOS-backups/absence-stage7a-deployment-20261109T223519Z/`.

### Fresh backup and restoration gate

Fresh public-schema custom-format archive: `/Users/rrishiraj/ActivityOS-backups/absence-stage7a-deployment-20261109T223519Z/activityos-public-fresh.dump`.

- Manifest timestamp: `2026-11-09T22:36:14.315004+00:00`.
- Size: 103317 bytes.
- SHA-256: `1fb3634e11632d01325018d8ac21049c54997f71e03f7beb60093aee9baacc78`.
- Archive listing succeeded.
- Newly created validation database: `activityos_stage7a_backup_verify_20261109t223519z`.
- Restore used the verified external TOC list omitting only duplicate public-schema creation, with btree_gist 1.7 preinstalled and no-owner/no-acl flags. Restore exited 0. All pre-migration rows, migration history and captured schema inventory matched exactly. Backup and validation database are retained; no existing database or backup was deleted.

### Deployment and database checks

Immediately before deployment, all 13 prior applied checksums matched, Stage 7A was the only pending migration, attendance audit triggers were enabled, and original data/schema still matched the fresh baseline. Prisma schema validation passed.

`pnpm db:deploy` exited 0. New migration record `665f492a-ffac-417c-a754-cb92d01cbf6a` started at `2026-11-09T22:36:16.134736+00:00` and finished at `2026-11-09T22:36:16.171885+00:00`; applied_steps_count 1, rolled_back_at NULL. Every old migration row remains unchanged, including the previously reconciled checksum. All 14 successfully applied migration checksums match repository files. Prisma migration status exited 0 and reports up to date. No unexpected migration was applied.

Created tables: `organization_make_up_policy_versions`, `absence_requests`, `absence_make_up_events`; all remain empty, including after runtime/browser smoke checks. Created four absence-related enums, three trigger functions, primary/unique/supporting indexes, tenant-scoped foreign keys, date/state/identity checks, policy non-overlap exclusion constraint and six new protection triggers. Both existing attendance audit triggers remain enabled. The complete resulting schema inventory exactly matches the retained isolated-tested Stage 7A schema.

All 15 protected datasets matched fresh pre-migration IDs, counts, complete values and canonical SHA-256 both immediately after deployment and after runtime/browser checks. Counts: organizations 1, students 27, instructors 6, groups 6, enrollments 42, schedules 6, schedule versions 6, pauses 0, assignments 7, timezone versions 1, sessions 31, session history 35, attendance sheets 7, attendance records 23, attendance events 37. Full hashes and snapshots are retained in `before/manifest.json`, `after-migration/manifest.json` and `after-runtime-and-browser/manifest.json`. Enrollment integrity checks remain zero. No legacy sessions or unresolved enrollment discrepancy were modified or classified.

### Runtime and browser checks — application limitation found

Prisma client generation and API build passed. The old API process was PID 75243 under the project's Nest watch process 9963. Building while that watcher was active temporarily removed its runtime output. The verified old watcher was then gracefully stopped and the normal API restarted with `pnpm --filter @activityos/api dev`, reusing its existing environment and database target. New API PID: 94037. Frontend/PostgreSQL were not restarted.

Real GET requests returned HTTP 200 for health, absence listing and absence policy listing. The empty policy list is expected: no policy baseline is created on GET or startup. Real Playwright browsing confirmed `/absences` loads its empty state without a migration gate, Calendar session details renders Record absence, and the link opens the recording form. No mutation requests were attempted.

The complete recording-form smoke check FAILED due to an existing UI/API contract mismatch: `GET /api/v1/students/lookup?page=1&pageSize=25&status=ALL` returns HTTP 400 with `status must be one of the following values: ACTIVE, INACTIVE`. The shared LookupSelect sends ALL while the student endpoint rejects it. No application-code correction was performed within this deployment task. Browser failure details are retained in `browser-smoke-failure.json` and `final-application-verification.json`. An initial browser assertion also incorrectly counted Next.js's empty route-announcer alert; it was scoped to actual form error alerts in the external smoke script before the real lookup defect was detected. No repository tests were weakened.

All 15 datasets and all new tables were rechecked after smoke tests: no sessions materialized, no attendance/enrollment changes, no policies/absence requests/events created and no credits/bookings introduced. No original-database write E2E tests were run; earlier isolated write-test evidence was reviewed, not rerun or claimed as newly passing.

### Final boundary and remaining issues

Database migration and preservation verification passed; end-to-end application readiness is limited by the student lookup HTTP 400. Stage 7A is now applied; Stage 7B has not started. No automatic repair, rollback, cleanup, reset, seed, db push, manual migration-history operation or audit-trigger disabling was performed. Historical SQL provenance, clean-install migration replay and ownership/ACL restoration limitations remain as documented above. Only this incident record was appended; all unrelated committed/uncommitted work is preserved. Nothing was committed.

## 2026-11-09 — Stage 7A final acceptance outcome

The post-deployment student-selector HTTP 400 was corrected in the shared frontend
lookup component by omitting the ALL sentinel only for the student endpoint, whose
existing unfiltered contract includes historical inactive students. No API business
rule, migration, schema or original application record changed. New unit and isolated
PostgreSQL regressions confirm bounded pagination/search, inactive eligibility,
invalid-parameter rejection and tenant isolation. Full API/web units passed
113/129 tests; isolated absence integration passed 24; focused mocked browser tests
passed 2. Real-browser original read-only acceptance and isolated
record/review/withdraw/policy/reload acceptance passed. Lint, TypeScript and production
builds passed. All protected original data, absence tables, migration-history rows,
schema and audit protections remained unchanged, and all 14 applied checksums match.
Details and retained execution evidence are in `docs/absence-stage7a.md` and
`/Users/rrishiraj/ActivityOS-backups/absence-stage7a-final-acceptance-20261109T224147Z/`.
Stage 7A is ready for a reviewed Git checkpoint; nothing was committed and Stage 7B
was not started. Historical SQL provenance and clean-install replay limitations remain.
