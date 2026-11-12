# Stage 7C.6C — Pilot approval and deployment preparation

Preparation only, November 11, 2026 America/Los_Angeles. No original deployment,
backup creation, provisioning, migration, runtime restart or client cutover occurred.

## Decisions

| Gate | Current conclusion |
|---|---|
| Administrator-approved compatibility provisioning | **NO-GO:** all 36 administrator approvals PENDING; proposal is not authorization. |
| Source freeze | **GO to review the exact freeze candidate**, not a claim of final approval or a Git checkpoint. New documentation changes are explicitly accounted for below. |
| Fresh backup/restore gate | **NO-GO as a satisfied execution gate:** procedure ready, but a fresh original backup/restore has not been authorized/executed in this task. |
| Controlled local pilot deployment | **NO-GO now:** requires source approval, policy sign-off or explicit booking-disabled scope, fresh backup/restore acceptance and separate exact execution authorization. |
| Public production deployment | **NO-GO:** authentication/RBAC absent, privileged DB runtime and development administration/default credentials remain unsuitable. |

## Proposed compatibility policy and sign-off

Organization: Demo Dance Academy, `e0fbc43b-b467-4927-9b94-eaf4f8150195`.
The following decisions are the user's explicit **proposal**, not an inference about
teaching suitability and not administrator approval.

| Key | Class group | Exact ID |
|---|---|---|
| I | Bharatanatyam · Intermediate | `1c77a299-967f-4173-9876-4e2248135840` |
| C | Contemporary Dance | `78e76b7d-5f84-41f6-9f87-a1404eb577a3` |
| B | Bharatanatyam · Beginners | `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` |
| T | Integration Batch Tested | `ab8fc70c-8c14-4512-bcf7-af8104e16fc9` |
| K | Karate Dance | `c4a8fb8d-69ce-4a83-b188-f05963c53bdc` |
| N | Nadam Test 1 | `cb15a278-31a9-4741-ae8c-8d48b9ac1a76` |

Rows are sources, columns destinations. Every cell's administrator approval is
**PENDING**. Each reverse direction is a separate decision.

| Source → destination | I | C | B | T | K | N |
|---|---|---|---|---|---|---|
| I | ALLOW | DENY | DENY | DENY | DENY | DENY |
| C | DENY | ALLOW | DENY | DENY | DENY | DENY |
| B | DENY | DENY | ALLOW | DENY | DENY | DENY |
| T | DENY | DENY | DENY | DENY | DENY | DENY |
| K | DENY | DENY | DENY | DENY | DENY | DENY |
| N | DENY | DENY | DENY | DENY | DENY | DENY |

Total: **3 proposed ALLOW, 33 proposed DENY, 0 administrator-approved, 0 provisioned**.
The 33 DENY decisions comprise all 30 cross-group directions and the three T/K/N
same-group directions. No compatibility removal is currently proposed because the
original compatibility table is not yet deployed and there are no configured pairs.

The previous [approval sheet](stage7c6b-pilot-compatibility-approval.md) received only
an appended sign-off addendum; all its earlier bytes remain intact. Its original JSON
review register remains unchanged as historical evidence. Current exact per-pair
proposals and null administrator fields are in
[the C6C proposal](stage7c6c-compatibility-proposal.json).

Administrator must confirm required teaching level, prerequisites and age ranges
for I, C and B; recorded class names/descriptions alone do not establish them.
Current instructors from the preceding read-only verification are Meera Shah (I),
Nina Desai (C), Asha Rao (B), Ari Rivera (T, Shyni M P from November 26), and
Shyni M P (K/N). No instructor change is proposed.

**Important limitation:** age/level eligibility is not a structured, independently
enforced booking rule in this implementation. A group-level compatibility mapping
cannot enforce an unstored individual age/level restriction. The administrator must
confirm that the proposed group-level policy is suitable, or request a separate
eligibility change; do not claim software enforcement or invent missing values.
Same-group permission still rejects regular-seat/duplicate participation and obeys
credit, capacity, active-student, session and attendance-roster rules.

Administrator name: ____________________

Approval date/time/timezone: ____________________

Decision: [ ] Approve all 36 as proposed  [ ] Request changes  [ ] Defer

**Recorded approval status: PENDING.** Blank fields are not approval. A signed
policy still needs separate provisioning/deployment execution authorization.

## Default-DENY verification

Verified actual source:

- `apps/api/src/bookings/make-up-bookings.service.ts`: eligible-session query INNER
  JOINs an enabled organization-scoped source→destination compatibility. Confirmation
  LEFT JOINs the same enabled pair and rejects a missing pair with HTTP 409,
  reasonCode `INCOMPATIBLE_CLASS`.
- C1 SQL `prepare_make_up_booking()`: requires the supplied compatibility ID to match
  organization, source, destination and enabled=true; otherwise SQLSTATE 23514,
  `Explicit directional compatibility required`.
- Directional unique/composite foreign keys and immutable direction identity remain.

Thus absent or disabled pairs are denied; there is no allow-all fallback. Before C1
is deployed, the service returns its foundation-pending gate rather than treating
missing schema as permission. The old running API is pre-C1; no original write probe
was used. Retained isolated API/foundation tests provide runtime evidence.

## Read-only provisioning dry run and proposed transaction

Executed the existing dry-run-only planner against the original using
`docs/stage7c6c-compatibility-proposal.json`. Its transaction is READ ONLY. Output:
[retained dry-run](stage7c6c-compatibility-dry-run.json).

- PostgreSQL 17.11 / activityos.public, expected organization and six groups.
- `migrationRequired=true`; three `INSERT_DIRECTION` proposals, each A→A.
- `administratorApprovalRequired=true`; none executed.
- `mappingDecisionsRequired=false` means the input has explicit proposal pairs;
  it does **not** mean the administrator approved them. All 36 approvals remain PENDING.
- CLI supports no apply mode. No provisioning executor was created.

Separately approved provisioning plan, after successful schema deployment:

1. Require administrator sign-off of the 3/33 policy, exact input/output hashes and
   separate authorization to modify those three directions. Re-run a post-migration
   dry run and capture all existing tenant mappings, IDs, enabled states and timestamps.
2. Validate expected DB/org, exactly the three allowed source=destination IDs, all
   six groups in tenant scope, no duplicate inputs, and no enabled denied direction.
   If an unexpected enabled pair exists, STOP for a separately approved disable plan;
   never silently delete or reconfigure it.
3. Begin one transaction, acquire organization row lock first, then the affected
   class-group advisory/row locks in UUID order, then compatibility rows in pair order.
   Re-read scope and compare approved preconditions under lock. Keep consistent with
   existing organization-first booking writes. Bound lock/statement duration.
4. Desired enabled A→A row already exists: NOOP, including unchanged updated_at.
   Missing desired row: insert one UUID row with exact organization/source/destination;
   trigger supplies timestamps. An existing disabled row may be enabled **only if**
   that exact prior row/state appears in the approved revised plan. Preserve its ID.
   Unique `(organization_id,source_class_group_id,destination_class_group_id)` plus
   the organization lock prevents duplicate directions. Do not implement unchecked
   last-writer-wins upserts.
5. Initially expect exactly three inserts and zero updates/deletes from an empty
   post-migration mapping table. Repeating the completed desired-state plan yields
   zero inserts/updates and three NOOPs. Assert three enabled allowed directions,
   zero enabled denied directions, no foreign-tenant change, and unchanged historical
   bookings/ledger/attendance/enrollments. Commit atomically; mismatch rolls back all.
6. Retain approved before/after IDs, values, hashes, row counts, actor approval and
   transaction result. No UI test against real students is implied.
7. Reversal: separately approve disabling only rows inserted by this operation, or
   restoring prior enabled state for previously approved updates after checking IDs,
   timestamps and no intervening changes. Never DELETE/TRUNCATE compatibility history.
   Disabling affects future eligibility; do not silently cancel historical bookings
   or reverse credit/attendance. Concurrent business activity requires impact review.

The three denied same-group and 30 denied cross-group pairs need no rows: absence
implements DENY. Inserting disabled rows merely to represent DENY is unnecessary.

## Source-freeze candidate

At task entry all **290 C6B manifest entries matched** exact current SHA-256, with no
missing file, drift or generated artifact. HEAD remains
`e2f6f289f0ef8be34529bc1cce395a25adac1edf`, branch `main`.

After authorized preparation, the only old-entry drift is the appended approval-sheet
addendum. Its original content prefix is hash-verified unchanged. All other old entries
remain exact; the C6B manifest is retained unchanged, not silently regenerated.
New documents/proposal/dry-run and their hashes are captured by the
[C6C freeze candidate](stage7c6c-source-freeze-candidate.json), which includes the old
manifest itself by hash and excludes only its own bytes from its file list. Its own
hash is recorded externally in evidence. The candidate lists every required Git
review path, package dependencies, source/test categories and deployment inclusion.

Credential-template exclusions remain exactly `.env.example`, `apps/api/.env.example`,
`docker-compose.yml`; values are not reproduced. They are hashed as repository-review
inventory but excluded from runtime payload. No new secret/configuration was created.
node_modules/.next/dist/.turbo/test-results remain generated/ignored, not source.
Current API/web/schema/migration/package/lockfile sources match the previously tested
clean export; only approval documentation changes here. Retained 678-case evidence
was reviewed, not rerun or relabelled as newly executed tests.

Source-freeze GO means candidate ready for human review and explicit freeze approval;
it is not a commit, signed administrator decision or deployable public security claim.

## Migration readiness

Required pending execution order and exact hashes:

| Order | Migration | SHA-256 |
|---|---|---|
| 1 | `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| 2 | `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| 3 | `20261111200000_make_up_attendance_history_protection` | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

Current original: 15 successful migrations plus two historical rollback rows; all
successful checksums match; exactly these three pending. All original 21 datasets
and schema match the preceding C6B snapshot. No history row or SQL was edited.

Retained original-clone rehearsal `activityos_c6r_rehearsal_20261112t054344z_v2`
passed normal restore and deploy (exit 0), preserved old rows/history and reached
18 successful migrations plus the same two rollback rows, 42 protection triggers
(40 ordinary, two ALWAYS). Positive-data restore preserved 26 datasets and guards.

**Historical empty replay remains FAILED**, at
`20261104100000_class_session_occurrence_identity`: exact 24 original candidates
are absent from a fresh empty DB. A later migration cannot fix an earlier failure.
The original upgrade does not rerun that already-applied migration. Preserve this
exception and [separate proposal](stage7c6b-historical-replay-proposal.md); do not
rewrite applied history, fabricate sessions, or force-resolve it.

## Backup/restore readiness — future procedure, not executed

Reviewed the [C6B deployment runbook](make-up-booking-stage7c6b-preflight.md), especially
its maintenance, backup/restore, data comparison and rollback sections. Those steps
remain applicable; the following makes the approval/recovery boundary explicit.

Existing archive inspected read-only:
`/Users/rrishiraj/ActivityOS-backups/stage7b5a-backup-20261110T061838Z/activityos-public-fresh.dump`.
SHA-256 `794e7292a9b3112b8bdcd74f52f474f67339709634d366ec5b61a3a52520bc3a`,
133,948 bytes, `pg_restore --list` exit 0. All 15 existing archive hashes remain intact.
Its migration data contains **14** successful migrations, latest Stage 7A; it predates
the current Stage 7B database. It is valid retained history, **not** a current recovery
baseline. No new restore was performed here; no fresh original dump was created.
Prior C6AR restore rehearsals are retained evidence, not a substitute for the later
fresh quiescent backup required for original deployment.

### Exact later backup and restore sequence

All commands below require separate execution approval. Never run them as an implicit
continuation of this preparation. Use the verified existing connection, no printed DSN.

1. Approve downtime/source/policy/exact migrations. Quiesce all writes, including UI,
   integrations and GET paths that synchronize mirrors. Re-verify process identities,
   then stop only approved API/web processes; never resume the old paused watcher.
   Do not stop PostgreSQL. Confirm no writer transactions and ports offline. Capture
   original identity, current 15 checksums/three pending, data/schema inventory.
2. Create a new non-overwriting protected directory and custom public backup:

```sh
activityos_docker=/Applications/Docker.app/Contents/Resources/bin/docker
umask 077
activityos_backup_dir="$(mktemp -d /Users/rrishiraj/ActivityOS-backups/stage7c6c-deploy-XXXXXXXX)"
"$activityos_docker" exec activityos-postgres pg_dump -U activityos -d activityos --schema=public --format=custom > "$activityos_backup_dir/activityos-public.dump" 2> "$activityos_backup_dir/backup.stderr"
shasum -a 256 "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/archive.sha256"
shasum -a 256 -c "$activityos_backup_dir/archive.sha256"
stat -f '%z' "$activityos_backup_dir/activityos-public.dump"
"$activityos_docker" exec -i activityos-postgres pg_restore --list < "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/archive.list" 2> "$activityos_backup_dir/list.stderr"
```

Require each exit code 0 before the next command; record UTC timestamp, size, hash,
identity and migration baseline. Do not overwrite or reuse any directory/archive.
3. Capture all 21 original datasets, every ID and all columns plus migration history
   and complete schema/trigger inventory from one repeatable-read READ ONLY snapshot.
   Use the retained helper algorithm: UTC/ISO, extra_float_digits=3, to_jsonb every
   column, rows ordered by id, Python sorted-key compact UTF-8 JSON with nulls and
   final newline; SHA-256 exact bytes. Copy retained `helpers.py` into the **new**
   backup directory before import so snapshots use a new OUT directory; never write
   snapshot labels back into old evidence. Require fresh snapshot directories.
4. Choose a unique validation name shorter than 63 bytes, e.g.
   `activityos_c6c_restore_<UTC timestamp>`. Confirm it does not already exist;
   create with template0, verify PG17.11/current_database/public and zero app tables.

```sh
"$activityos_docker" exec activityos-postgres createdb -U activityos -T template0 "$activityos_validation_db"
"$activityos_docker" exec activityos-postgres psql -X -v ON_ERROR_STOP=1 -U activityos -d "$activityos_validation_db" -c 'CREATE EXTENSION btree_gist'
```

Set `$activityos_validation_db` to the independently verified new name first. Any SQL
preparation is isolated-only. Keep the existing empty public schema. From archive.list
make a separate use-list, commenting **exactly one** `SCHEMA - public` creation entry;
assert the match count is one, retain before/after lists, and do not filter objects.
Copy that use-list via Docker stdin to a new container `/tmp` path represented by
`$activityos_restore_toc`. Do not edit the archive or use --clean/--if-exists.
For the TOC step, these exact future commands retain every other archive entry:

```sh
python3 - "$activityos_backup_dir" <<'PY_TOC'
from pathlib import Path
import sys
p = Path(sys.argv[1]); lines = (p / 'archive.list').read_text().splitlines()
matches = [line for line in lines if not line.startswith(';') and ' SCHEMA - public ' in line]
assert len(matches) == 1, 'Unexpected public-schema TOC inventory'
(p / 'restore.list').write_text('\n'.join(';' + line if line in matches else line for line in lines) + '\n')
PY_TOC
activityos_restore_toc="/tmp/${activityos_validation_db}-restore.list"
"$activityos_docker" exec -i activityos-postgres sh -c 'set -C; cat > "$1"' sh "$activityos_restore_toc" < "$activityos_backup_dir/restore.list"
```

Require each command to succeed; the container TOC path must also be new.

5. Restore with fail-fast logging:

```sh
"$activityos_docker" exec -i activityos-postgres pg_restore -U activityos -d "$activityos_validation_db" --exit-on-error --verbose --no-owner --no-acl --use-list="$activityos_restore_toc" < "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/restore.stdout" 2> "$activityos_backup_dir/restore.stderr"
```

Require exit 0 and no ignored SQL error. Compare restored all-21 dataset counts,
primary-key sets, complete old-column values and SHA-256; compare all 17 migration
rows and all 15 successful checksums, schema/enums/indexes/constraints/functions and
all 21 trigger definitions/enabled states. Check zero duplicate active enrollment
pairs, invalid period/transfer/tenant relationships, invalid attendance scope and
submitted unmarked records. Re-evaluate historical roster integrity. No original
write tests. Known absence-policy CHECK parenthesis deparser normalization requires
one explicit equivalence proof, not a broad schema-diff waiver.
6. Fresh restore gate PASS only if backup/hash/list/restore/row/schema/history/trigger/
   integrity checks all pass. Retain the validation DB and logs. Optionally rehearse
   exactly the pending chain again there and compare expected approved additions,
   18 successful migrations and 42 triggers. That never authorizes original deploy.

The full C6B runbook supplies generation, startup commands and read-only smoke checks.
Do not use default browser suites that can reuse the original API; all write-based
acceptance stays on explicitly isolated fixtures. Compatibility remains unprovisioned
until signed policy plus exact transaction approval.

### Abort and recovery

Any identity/hash/restore/dataset/schema/checksum/trigger mismatch or lock timeout is
STOP, not permission for automatic repair. Before original migration, leave the
original unchanged and recover its old runtime only under approved maintenance scope.
During deploy, each migration commits separately; failure may leave earlier migrations
committed and a failed metadata row. Capture state and seek recovery approval; do not
rerun, reset, drop objects, edit checksums or disable guards automatically.

Last straightforward process-only rollback is **before original schema/client cutover**.
A quiescent backup can be restored without losing later business data only while no
post-backup business/audit/mirror/provisioning write has committed. After the first
such write, restoration could lose records; preserve a new incident snapshot and
obtain explicit recovery/reconciliation authorization. Do not simply start the old
Stage 7B client against new CONSUME values. Prefer diagnosis/forward correction while
offline. Restore first into another new DB, verify it, and separately approve any
connection cutover; never overwrite the original or a retained recovery database.

## Preservation, artifacts and next approvals

Evidence:
`/Users/rrishiraj/ActivityOS-backups/stage7c6c-preparation-20261112T070142Z`.
Original before/after row manifests and schema, 290-entry verification, source hashes,
migration hashes, dry-run result and backup listing/hash evidence are retained there.
All original 21 datasets, migration history and schema remain unchanged; API health
200, original client unchanged, watcher paused, backups intact. No isolated write
or new database/restore was necessary in this preparation. Git index/HEAD unchanged.

Only the old approval Markdown was appended. New repository files: this report,
`docs/stage7c6c-compatibility-proposal.json`, `docs/stage7c6c-compatibility-dry-run.json`,
and `docs/stage7c6c-source-freeze-candidate.json`. No application, SQL, schema,
configuration, old JSON approval or prior manifest was modified.

Exact next approvals required:

1. Administrator signs all 36 proposed decisions and confirms age/level prerequisites
   or requests changes. Explicitly acknowledge group-level enforcement limitations.
2. Human source review/freeze of the exact candidate hash and credential-template
   exclusions; separate Git checkpoint authorization if wanted (none here).
3. Authorize the maintenance window and fresh original backup/isolated restore gate;
   accept only proven current recovery evidence, not the older Stage 7A archive.
4. After that gate passes, separately authorize the exact three migration hashes and
   controlled original API/web/client cutover; acknowledge historical clean-install
   and local-only/superuser/auth limitations. Do not infer authorization from this report.
5. Separately approve the three-direction provisioning transaction/executor and its
   before/after assertions. Keep all 33 DENY directions absent or disabled. No current
   script applies mappings and no business write acceptance is implied.

STOP after preparation. No deployment, provisioning, original migration/restart,
watcher resume, original client replacement, commit, push or public exposure.
