# Stage 7C.6D — Source freeze and fresh recovery readiness

Verified November 11, 2026 America/Los_Angeles. This stage authorized only source
verification, a fresh consistent original backup and an isolated restore. No Stage 7C
migration, provisioning or runtime cutover was performed.

## Recommendations

| Gate | Conclusion |
|---|---|
| Technical source-freeze recommendation | **GO for the verified 294-file candidate**, subject to explicit human freeze/checkpoint approval and recorded credential-template exclusions. No commit made. |
| Fresh backup/restore recovery baseline | **GO for the captured snapshot**: archive, restore, all row hashes, migration history, schema and integrity verified. This is a point-in-time recovery baseline, not a promise of no later writes. |
| Compatibility provisioning | **NO-GO**: all 36 administrator approvals remain PENDING; 3 ALLOW/33 DENY are proposals only. |
| Controlled local pilot deployment | **NO-GO now**: source approval, administrator policy or explicit booking-disabled scope, exact maintenance/migration/client-cutover authorization and final baseline freshness checks still required. |
| Public production | **NO-GO**: auth/RBAC absent, development administration and runtime superuser/default credentials remain unsuitable. |
| Historical empty installation | **NO-GO**: unchanged data-specific 24-session backfill still blocks replay; separate remediation required. |

## 1. Source verification and manifest status

Reviewed `docs/make-up-booking-stage7c6b-preflight.md`,
`docs/make-up-booking-stage7c6c-pilot-approval.md` and
`docs/stage7c6c-source-freeze-candidate.json`.

- Branch `main`, HEAD `e2f6f289f0ef8be34529bc1cce395a25adac1edf`.
- All **294 manifest entries** match current exact SHA-256 bytes. No missing file,
  unexpected drift, migration SQL change, schema change or dependency/lockfile change.
- Candidate SHA-256:
  `031c80cc6e2ed16bb5f4b056f00c60c6841c634ae9a72561b5cb232d935a9788`.
- All 285 files in the retained C6AR tested manifest also match both current source
  and its clean export. Retained frozen-lockfile installation, isolated Prisma
  generation, API/web builds and unit/integration/browser evidence support build
  reproducibility. Builds and the 678 tests were **not rerun** in this backup task.
- Required tracked/untracked API/web/tests/schema/migrations/package/workspace files
  are present; exact path/hash and future Git-review lists are in the candidate.
  HEAD alone still omits required untracked C5/remediation source.
- Generated node_modules/.next/dist/.turbo/browser artifacts remain excluded.
  Regenerate the current client in a separately authorized release workspace; the
  original Stage 7B client is retained unchanged.
- Credential-bearing `.env.example`, `apps/api/.env.example`, `docker-compose.yml`
  remain hashed repository inventory but excluded from the proposed runtime payload.
  No secret environment file, key, token, dump or runtime pin is required in that
  payload. No new runtime configuration was created or secrets printed. This is not
  a claim that the entire development repository is secret-free: its known default
  credential templates must not be distributed as production credentials.
- Existing application files, old manifests and approval documents were not modified.
  This new report is a supplemental documentation artifact outside the frozen
  294-entry list; its hash is retained in this stage's external closure evidence.

## 2. Original identity verified before backup

| Property | Verified value |
|---|---|
| Client connection host | `localhost` |
| Host binding/port | `127.0.0.1:5432` |
| Database/schema | `activityos.public` |
| PostgreSQL | `17.11` |
| Container | `activityos-postgres` |
| Organization | Demo Dance Academy |
| Organization ID | `e0fbc43b-b467-4927-9b94-eaf4f8150195` |

A READ ONLY query through the existing Prisma connection configuration verified the
TCP target. A separate container connection matched the PostgreSQL cluster system
identifier; credentials were read in memory and never printed. No connection or .env
was replaced. The running original API/client/environment were not changed.

## 3. Fresh consistent backup

- **Archive:** `/Users/rrishiraj/ActivityOS-backups/stage7c6d-recovery-20261112T071236Z/activityos-public-20261112T071322Z.dump`
- **Filename:** `activityos-public-20261112T071322Z.dump`
- **Started UTC:** `2026-11-12T07:13:22.256256+00:00`
- **Finished UTC:** `2026-11-12T07:13:22.433828+00:00`
- **Size:** **169,180 bytes**
- **SHA-256:** `4cfd6106115912478623ce3ec0fbf9a3c95cbcbbedda8dee8808a6b524f6709d`
- **Backup exit:** **0**; **pg_restore --list exit:** **0**.
- **Format/scope:** PostgreSQL custom archive, public schema plus public application
  data/history; no roles/cluster-global backup claim. Existing role configuration is
  separately required for a complete server recovery.

Actual command (audit record; the exported snapshot token is no longer reusable):

```sh
/Applications/Docker.app/Contents/Resources/bin/docker exec activityos-postgres pg_dump -U activityos -d activityos --schema=public --format=custom --snapshot=0000001F-00000FDB-1 --lock-wait-timeout=5s
```

stdout was written directly into a new exclusively created archive file; stderr is
`pg-dump.stderr`. A timestamped directory was created with mode 0700 and backup
artifacts under umask 077. No prior file was overwritten or deleted. `archive.sha256`,
`archive.list`, command/exit/timestamp metadata and logs are retained alongside it.

### Shared-snapshot guarantee

A long-lived PostgreSQL transaction used **REPEATABLE READ READ ONLY** and exported
snapshot `0000001F-00000FDB-1` at
`2026-11-12T07:13:22.168469+00:00`. Complete canonical rows and schema were
captured in that transaction, and pg_dump imported the exact snapshot using
`--snapshot`. The exporting transaction stayed open until the dump succeeded and
then rolled back/closed. No application, schema or migration-history write occurred.
Only transaction-local UTC/ISO/numeric serialization settings were used; no server,
database or persistent configuration changed. pg_dump's normal read/ACCESS SHARE
locks are allowed, with a bounded lock wait; no trigger was disabled.

This avoids comparing a dump to independently moving row snapshots while the API
stays running. The source was not quiesced or restarted in this task. Later changes
must not be mistaken for archive corruption. The final original comparison found
**no additional, missing or changed rows** during this verification window.

Canonicalization: PostgreSQL `to_jsonb` of every existing column, rows ordered by
primary-key id; UTC, ISO DateStyle, extra_float_digits=3; Python JSON sorted keys,
compact separators, UTF-8 with ensure_ascii=False, explicit JSON null and one final
newline. SHA-256 covers exact file bytes. Complete values and ID inventories remain
in the private evidence directory, not the repository.

## 4. Isolated restore rehearsal

- New database: **`activityos_c6d_restore_20261112t071236z`**, PostgreSQL 17.11/public.
- Created uniquely with template0, positively checked empty and isolated before DDL.
- Preinstalled btree_gist only there. Kept its empty public schema and omitted
  exactly the duplicate archive entry `5; 2615 2200 SCHEMA - public pg_database_owner`.
- Separate `restore.list` and container TOC were retained; archive bytes were not edited.
- Restore used **--exit-on-error --verbose --no-owner --no-acl**, exit **0**.
- No --clean, --if-exists, trigger disabling, original restoration or cleanup.
- New isolated DB is retained. No Stage 7C migration or synthetic fixture was applied.

Exact restore command and prep commands/exits: `restore-commands.json`.
Durable stdout/stderr: `restore.stdout`, `restore.stderr`. Its end-of-restore schema,
row manifests and supplemental catalog inventory are retained under `restored/`.

### Complete dataset comparisons

All primary-key inventories, every existing column and canonical dataset hashes
match the shared backup snapshot. Each hash below is identical in source snapshot,
restored database and final original comparison.

| Dataset | Source / restored rows | SHA-256, unchanged |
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

Migration-history dataset also matches by every ID/value: **17 rows**,
SHA-256 `4ae5a901221e3916f432c952a80bb667492115a4d5a3e79581b8cac9a2f30be6`. There are **15 successful**
applied rows and the same two historical rolled-back rows. All 15 successful
checksums match repository files on original and restore. No unfinished or extra
migration was introduced.

### Schema and protection comparison

Tables/columns, enums, indexes, foreign keys/candidate keys/CHECKs, functions,
trigger definitions/enabled states, relation kinds/owners/ACLs/options/RLS flags,
public-schema ACL/owner, extensions/versions and policies were compared.
All match except the one previously documented equivalent CHECK deparser rendering:

- Source: `CHECK ((((minimum_notice_hours >= 0) AND (minimum_notice_hours <= 8760)) AND (version > 0)))`
- Restored: `CHECK (((minimum_notice_hours >= 0) AND (minimum_notice_hours <= 8760) AND (version > 0)))`

This is `absence_policy_notice_check`: the same three AND predicates with different
parenthesis grouping, individually verified, not an ignored material schema change.
There is **no unexpected schema difference**. Raw schema inventory hashes are retained
separately rather than falsely claimed byte-identical before this explicit normalization.
All **21 original protection triggers** have identical definitions and enabled state O,
including attendance audit guards. New C1/C4/ALWAYS guards are correctly absent
because the three pending migrations were **not** applied.

## 5. Read-only integrity verification

Executed identically on original and restored DB; all results match:

| Check | Violations |
|---|---:|
| Duplicate ACTIVE student/group pairs | 0 |
| Invalid enrollment status/end metadata | 0 |
| Missing/self/cross-tenant or cross-student transfer links / transfer metadata | 0 |
| Enrollment student/group tenant relationships | 0 |
| Attendance sheet/session/enrollment/student/group relationships | 0 |
| Audit event sheet/record tenant references | 0 |
| Unmarked regular records on submitted sheets | 0 |
| Attendance sheet status/submission timestamp metadata | 0 |
| Draft roster versus exact historical enrollment intervals | 0 |
| Ledger credit/student/organization relationships | 0 |
| Legacy ISSUE/EXPIRE/REVOKE ledger shape | 0 |
| Unvalidated public foreign keys | 0 |

Credit and ledger tables are both empty. Their row preservation, scope/shape checks
and constraint/function inventories pass, but this is **not** a write-based issuance,
booking or lifecycle regression. Prior isolated workflow tests remain separate evidence.
Attendance counts/history are exact; submitted sheets/marks were never changed.
Historical enrollment provenance remains unresolved and was neither classified nor repaired.

## 6. Booking migration state and original preservation

The same three migrations remain pending, in order:

| Migration | SHA-256 |
|---|---|
| `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| `20261111200000_make_up_attendance_history_protection` | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

No booking/make-up attendance tables were unexpectedly created. Retained C6AR clone
rehearsal of those migrations passed; this fresh restore **does not** rerun that chain.
The historical empty-database replay exception remains explicit: the unchanged
occurrence-identity migration requires the exact original 24 candidates and fails
on an empty database. No migration-history repair is authorized or performed here.

Final preservation verifies:

- All 21 original application datasets, all 17 migration rows and original schema unchanged.
- No concurrent business-row changes observed; `concurrent-change-analysis.json` is empty.
- All 21 original protection triggers enabled with unchanged definitions.
- All 18 original Stage 7B Prisma client files byte-identical.
- All 15 existing archive hashes unchanged; the fresh archive rehashed unchanged too.
- Original API PID 34259 still healthy (200); watcher 12355 remains paused T.
- Branch/HEAD and Git index unchanged; all pre-existing source/report/manifest bytes preserved.
- Only this new repository report was created. Backups/scripts/logs/snapshots remain
  outside the working tree. No generated artifact or credential was committed/staged.

## 7. Remaining approval and deployment gates

1. Administrator approval is still **PENDING for all 36 directions**. Proposed policy
   remains three same-group ALLOW and 33 DENY, not an execution authorization. Confirm
   age/level prerequisites and group-level enforcement limitations. No mapping applied.
2. Human source-freeze approval must name the verified candidate SHA and exclusions;
   separately approve a Git checkpoint if desired. This task neither commits nor pushes.
3. This backup is a proven current recovery point. Immediately before a later cutover,
   recheck live hashes/IDs/schema/migration state against it and establish an approved
   write-free boundary. If any new business/mirror/audit writes occurred, preserve them
   and take/revalidate a new authorized baseline rather than blindly restoring this one.
4. Separately authorize the exact three migration hashes, local maintenance/API/web
   shutdown, client generation/release startup, acceptance scope and recovery authority.
   Existing C6B/C6C runbooks remain proposed execution instructions, not an approval.
5. Provision only signed/authorized exact directions through an approved transactional
   executor with expected-state assertions, idempotency and safe disable reversal.
6. Public deployment remains blocked by authentication/RBAC, least-privilege and
   credential/network hardening. Local readiness is not public production readiness.

A restore after later committed business writes can lose those records and audit
history; never restore automatically. Preserve incident evidence, first restore to a
new DB, compare, and obtain explicit recovery/data-reconciliation approval. Keep the
old and recovered databases/backups; never drop audit history or restart the old
Stage 7B client against new ledger enum values as an assumed rollback.

## Evidence and scope closure

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7c6d-recovery-20261112T071236Z`.

Key files: `identity.json`, `source-verification.json`, `shared-snapshot.json`,
`backup-details.json`, `archive.sha256`, `archive.list`, `backup-snapshot/`,
`restore-commands.json`, `restore-verification.json`, `restored/`,
`schema-normalization-exception.json`, original/restored integrity JSON,
`original-after/`, `preservation-verification.json` and final Git/source closure.

No migration, compatibility provisioning, original API restart/watcher resume,
Prisma client replacement, original business write, existing backup alteration,
Git staging/commit/push or public deployment occurred. STOP after reporting.
