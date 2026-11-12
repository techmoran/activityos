# Stage 7C.6G — Final controlled local pilot cutover runbook

**PLAN ONLY — NOT EXECUTED.** Each numbered checkpoint below requires an operator
PASS before proceeding. No command in this document is authorized by its creation.
This task performed read-only inspection and created only this runbook.

## 0. Authorization and current decision — STOP until signed scope exists

**Current execution decision: NO-GO.** Administrator policy confirmation does not
authorize migrations, provisioning, client replacement, runtime shutdown or deployment.
Obtain the exact scoped authorization at the end, with this runbook's external SHA-256.
Do not interpret old policy/report language as permission to execute commands.

Scope: loopback-only, single-operator local pilot; original PostgreSQL 17.11,
`activityos.public`, host localhost / 127.0.0.1:5432, container `activityos-postgres`,
cluster system identifier `7703460644745400354`; Demo Dance Academy,
organization `e0fbc43b-b467-4927-9b94-eaf4f8150195`. No public deployment.

### Current read-only verification

- `main`, HEAD `e2f6f289f0ef8be34529bc1cce395a25adac1edf`.
- All **294** C6C candidate entries match exact bytes; **zero candidate drift**.
  Candidate SHA-256 `031c80cc6e2ed16bb5f4b056f00c60c6841c634ae9a72561b5cb232d935a9788`.
- 15 successful original migrations, two historical rolled-back rows; all 15
  successful checksums match. Exactly the three pending migrations in checkpoint 6.
- Original booking/compatibility tables absent; 21 original protection triggers.
- Later evidence is **supplemental source**, not silently included in that old candidate.
  E approval Markdown was intentionally updated in F outside the candidate; the E
  delta's old record hash is historical, not a current freeze assertion.
- Retained clean export matches application source and passed installation, Prisma
  generation/build/tests. Retained totals: 328 PostgreSQL + 168 API + 179 web + 3 real
  browser = 678. These were reviewed, **not rerun** during this planning task.
- C6D recovery archive restored successfully with all 21 datasets, 17 migration rows,
  schema and 21 triggers preserved. It is a proven older point-in-time baseline,
  not permission to skip a fresh pre-cutover backup.

Supplemental files needing explicit review alongside the 294-entry candidate:

| Supplemental artifact | Current SHA-256 |
|---|---|
| `docs/make-up-booking-stage7c6d-recovery-readiness.md` | `52809944389e01961f0592e16e6d2d2aabae5d1d4e613a9a05e7c9ca7205624e` |
| `docs/stage7c6c-source-freeze-candidate.json` | `031c80cc6e2ed16bb5f4b056f00c60c6841c634ae9a72561b5cb232d935a9788` |
| `docs/stage7c6e-administrator-approval-record.md` | `ccfa635e5d3bbb98eeeb9919b4d92dedfe684596c9902dec9386b93bea4f8fc5` |
| `docs/stage7c6e-provisioning-approval-plan.json` | `705b354925d15f7d016bebb53133812ddec5d5bf8298de990593d436b61dcfb4` |
| `docs/stage7c6e-source-manifest-delta.json` | `9e031cc9a44689c886e6d31807645cba9c09d90b2a7c6a5a47202458564fe588` |
| `docs/stage7c6f-provisioning-dry-run-input.json` | `eefe32382eaeb839f87349d06cdc2ca2c81c64960171831955eb740bd82abd5c` |
| `docs/stage7c6f-provisioning-dry-run.json` | `b41daa387e58a50cdd3d65b2b3e12f2890537e6fa5a775f95b5a265be4651fc7` |
| `docs/stage7c6f-provisioning-readiness.md` | `5f57795e834f568a3465a137d5629d11d8a8fa512e142beb5911b6c482aaa0a5` |

This runbook is one further supplemental file; its complete hash is retained in the
external planning evidence, avoiding a recursive self-hash. Freeze candidate plus
reviewed supplemental hashes is the release approval package, not HEAD alone.

### Administrator evidence and policy

Use the **F update** in [approval record](stage7c6e-administrator-approval-record.md),
not the superseded E age/skill placeholders. The administrator's confirmation of
3 same-group ALLOW / 33 DENY, no additional age/skill restrictions beyond existing
enrollment eligibility, and authority to approve is **reported through ChatGPT**.
Administrator name and approval timestamp/timezone remain **PENDING**; no independent
identity/authority verification or original signature is claimed. The operator must
explicitly accept this reported evidence for the local scope or obtain independent
evidence first; no invented age bands, skill levels, name or date.

Policy bytes: `docs/stage7c6c-compatibility-proposal.json`, SHA `33077667a80c1237f233b8cf4e6b72353ef20b2c03a6fbfd38e7f8abfb9f9adc`.
F preview input SHA `eefe32382eaeb839f87349d06cdc2ca2c81c64960171831955eb740bd82abd5c`. This policy artifact retains its historical proposal
metadata; F records the new report without fabricating a signature/hash attestation.

| Approved-as-reported source → destination | Exact source and destination ID |
|---|---|
| Bharatanatyam · Intermediate → itself | `1c77a299-967f-4173-9876-4e2248135840` → same UUID |
| Contemporary Dance → itself | `78e76b7d-5f84-41f6-9f87-a1404eb577a3` → same UUID |
| Bharatanatyam · Beginners → itself | `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` → same UUID |

All 30 cross-group directions and the three other same-group directions remain
DENY by absent/disabled mapping. No credit, capacity, active-student, historical
regular-seat, duplicate-participation or roster rule is bypassed. No extra age/skill
restriction is silently introduced. Same-group mapping does not permit a duplicate
regular seat.

**Checkpoint 0 PASS:** dated owner/operator authorization identifies all four scopes
(migrations; exactly three mappings; client/API/web cutover; fresh backup and bounded
recovery) and accepts/requires the outstanding identity evidence. Until then STOP.

## 1. Freeze and prepare the release — no original client modification

Use a new absolute release path, not the existing working tree. Supply reviewed
runtime environment through the established protected mechanism; never print the DSN,
copy .env, source a backup dump or carry an old client preload. Preserve unrelated
legitimate NODE_OPTIONS values; reject known Stage 7A/7B preloads and stale NODE_PATH.

The exact candidate includes all required tracked/untracked API/web/schema/migration/
workspace/test sources. Exclude `.env.example`, `apps/api/.env.example`,
`docker-compose.yml` from runtime payload: they contain known development credentials.
They remain hashed review inventory, not a claim that the whole repo is secret-free.
Do not copy node_modules/.next/dist/.turbo/browser artifacts or externally pinned clients.

Operator first sets `ACTIVITYOS_RELEASE_DIR` to a new approved absolute path and
`ACTIVITYOS_EVIDENCE_DIR` to a separate new private timestamped directory. Never use
HOME or overwrite an existing directory. Example release-copy logic, run only after
approval of the exact hashes above:

```python
from pathlib import Path
import json, hashlib, os, shutil
repo = Path('/Users/rrishiraj/activityos')
release = Path(os.environ['ACTIVITYOS_RELEASE_DIR'])
assert release.is_absolute() and not release.exists()
m = json.loads((repo/'docs/stage7c6c-source-freeze-candidate.json').read_text())
assert len(m['files']) == 294
for f in m['files']:
    assert hashlib.sha256((repo/f['path']).read_bytes()).hexdigest() == f['sha256']
release.mkdir(mode=0o700, parents=False)
for f in m['files']:
    if not f['deploymentSourceIncluded']:
        continue
    dest = release/f['path']; dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(repo/f['path'], dest)
    assert hashlib.sha256(dest.read_bytes()).hexdigest() == f['sha256']
```

Copy reviewed supplements and authorization/evidence references separately into the
private release evidence; recheck the supplemental SHA table, including updated E
record and this runbook. Do not regenerate old manifests to hide drift. A changed
source/lockfile/hash requires new review. No git add/reset/clean/commit/push.

In the release root, use the tested Node26/pnpm12.16.1/Prisma6.19.3 versions:

```sh
pnpm install --frozen-lockfile --offline --package-import-method=copy
pnpm exec prisma validate
```

Dependency cache misses, install script surprises or source changes are STOP/review,
not permission to seed or change dependencies. Any preliminary generation/build must
use this release and an isolated configuration; never replace the live old client.

**Checkpoint 1 PASS:** exact release hashes, complete inputs, no credentials/pins,
source/dependency approval and working install. Preserve old build/client for evidence.

## 2. Write-free maintenance and controlled shutdown

Obtain operator confirmation that business use, integrations and other writers are
stopped. Close browser tabs; GETs that synchronize instructor mirrors count as writes.
Do not kill PostgreSQL. Record fresh port owners/cwd/parent tree, not assumed PIDs:

```sh
lsof -nP -iTCP:4000 -sTCP:LISTEN
lsof -nP -iTCP:3000 -sTCP:LISTEN
ps -p <verified-api-child>,<verified-watcher>,<verified-web-supervisor>,<verified-web-child> -o pid=,ppid=,pgid=,state=,command=
lsof -a -p <each-verified-pid> -d cwd -Fn
```

Observed planning IDs were API34259 / paused watcher12355 and web44812; re-resolve
before signals. After approval, gracefully SIGTERM only the verified API child and
web supervisor/child, wait boundedly for exit. Do not signal shared process groups
or unrelated shells. The stopped watcher cannot process TERM without resuming:
**never SIGCONT it**; after child exit stop only that positively identified watcher
with SIGKILL if needed. Log exact PIDs/signals. Do not start another watcher later.

Confirm no listener on 3000/4000 and no remaining writer connection/long transaction.
A client that cannot be quiesced is STOP. Do not terminate unrelated DB sessions as
an unapproved workaround. Keep the window write-free through all preservation gates.

**Checkpoint 2 PASS:** operator write freeze, only approved runtimes stopped, no old
watcher that can relaunch; PostgreSQL untouched. Last straightforward process-only
rollback point is before original migrations/client cutover.

## 3. Fresh pre-cutover backup and canonical baseline

The C6D archive is retained, not overwritten:
`/Users/rrishiraj/ActivityOS-backups/stage7c6d-recovery-20261112T071236Z/activityos-public-20261112T071322Z.dump`,
SHA `4cfd6106115912478623ce3ec0fbf9a3c95cbcbbedda8dee8808a6b524f6709d`.
Reconfirm DB/cluster/organization identity and all 15 successful checksums/three pending
before a new backup. Re-evaluate any live drift rather than assuming old hashes current.

Future commands below require separate authorization; execute individually with exit
checks, never as an unchecked shell chain. Use private new paths and no logged secrets:

```sh
activityos_docker=/Applications/Docker.app/Contents/Resources/bin/docker
umask 077
activityos_backup_dir="$(mktemp -d /Users/rrishiraj/ActivityOS-backups/stage7c6g-cutover-XXXXXXXX)"
export ACTIVITYOS_BACKUP_DIR="$activityos_backup_dir"
python3 - "$activityos_backup_dir" <<'PY_PRE'
from pathlib import Path
import shutil, sys
p = Path(sys.argv[1]); assert not (p/'helpers.py').exists()
shutil.copyfile('/Users/rrishiraj/ActivityOS-backups/stage7c6d-recovery-20261112T071236Z/helpers.py', p/'helpers.py')
sys.path.insert(0, str(p))
import helpers as h
h.snapshot('activityos', 'pre-dump')
PY_PRE
"$activityos_docker" exec -e PGOPTIONS='-c default_transaction_read_only=on' activityos-postgres pg_dump -U activityos -d activityos --schema=public --format=custom --lock-wait-timeout=5s > "$activityos_backup_dir/activityos-public.dump" 2> "$activityos_backup_dir/backup.stderr"
shasum -a 256 "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/archive.sha256"
shasum -a 256 -c "$activityos_backup_dir/archive.sha256"
stat -f '%z' "$activityos_backup_dir/activityos-public.dump"
"$activityos_docker" exec -i activityos-postgres pg_restore --list < "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/archive.list" 2> "$activityos_backup_dir/list.stderr"
python3 - "$activityos_backup_dir" <<'PY_POST'
from pathlib import Path
import json, sys
p = Path(sys.argv[1]); sys.path.insert(0, str(p))
import helpers as h
h.snapshot('activityos', 'post-dump')
for name in ['manifest.json', 'schema-inventory.json']:
    assert json.loads((p/'pre-dump'/name).read_text()) == json.loads((p/'post-dump'/name).read_text()), 'Write-free baseline drift'
PY_POST
```

pg_dump takes its own consistent read-only snapshot. The commands above copy the
retained helper into the **new** backup directory (new OUT path), capture pre-dump and
post-dump READ ONLY snapshots and compare them. Do not rerun labels in that directory;
existing snapshot labels are a STOP, not permission to overwrite evidence. Under the
approved write freeze these must match. The helper copies no credential environment.

Require identical before/after row manifests/schema under the write freeze. Stop if
any writer escaped maintenance; do not misrepresent a later write as corruption.
C6D's stronger shared exported-snapshot method is also valid if separately reproduced;
this quiescent procedure relies on verified no-writer before/after equality.

Canonical rows: every old column via PostgreSQL to_jsonb, primary-key id order;
UTC/ISO/extra_float_digits=3; Python sorted-key compact UTF-8 JSON, nulls, final newline;
SHA-256 exact bytes. Capture all 21 datasets plus _prisma_migrations, complete schema,
trigger definitions/enabled states and supplemental ACL/owner/extension inventory.
Record backup filename, bytes, hash, UTC times, identity, commands/exit and logs.

**Checkpoint 3 PASS:** fresh archive exit0/list0/hash verified, immutable previous
archives intact; consistent before/after baseline and no writer. A file hash alone
is not restore acceptance.

## 4. New isolated restore and acceptance

Set `activityos_validation_db` to a new short name, e.g.
`activityos_c6g_restore_<UTC timestamp>` (<63 bytes); confirm it does not exist and is
not activityos or any retained recovery DB. Create it only after approval:

```sh
"$activityos_docker" exec activityos-postgres createdb -U activityos -T template0 "$activityos_validation_db"
"$activityos_docker" exec activityos-postgres psql -X -v ON_ERROR_STOP=1 -U activityos -d "$activityos_validation_db" -c "SELECT current_database(), current_schema(), current_setting('server_version');"
"$activityos_docker" exec activityos-postgres psql -X -v ON_ERROR_STOP=1 -U activityos -d "$activityos_validation_db" -c 'CREATE EXTENSION btree_gist'
```

Assert exact DB name/17.11/public/zero application tables before isolated preparation.
Keep its public schema. Comment only the duplicate public creation TOC entry:

```python
from pathlib import Path
import os
p = Path(os.environ['ACTIVITYOS_BACKUP_DIR'])
lines = (p/'archive.list').read_text().splitlines()
found = [l for l in lines if not l.startswith(';') and ' SCHEMA - public ' in l]
assert len(found) == 1
(p/'restore.list').write_text('\n'.join(';'+l if l in found else l for l in lines)+'\n')
```

```sh
activityos_restore_toc="/tmp/${activityos_validation_db}-restore.list"
"$activityos_docker" exec -i activityos-postgres sh -c 'set -C; cat > "$1"' sh "$activityos_restore_toc" < "$activityos_backup_dir/restore.list"
"$activityos_docker" exec -i activityos-postgres pg_restore -U activityos -d "$activityos_validation_db" --exit-on-error --verbose --no-owner --no-acl --use-list="$activityos_restore_toc" < "$activityos_backup_dir/activityos-public.dump" > "$activityos_backup_dir/restore.stdout" 2> "$activityos_backup_dir/restore.stderr"
```

Require exit0, no ignored SQL errors. Capture restored snapshots using the fresh copied
helper; compare every dataset count/ID/old-column value/hash, all 17 migration rows,
15 successful checksums, enums/tables/indexes/FKs/functions/deferred validators, 21
trigger definitions/enabled states, ACLs and extensions. Explicitly prove the known
absence_policy_notice_check three-AND parenthesis deparser normalization if present;
no blanket schema-diff waiver. Keep raw and normalized inventories.

Integrity must return zero duplicate ACTIVE pairs, invalid period/transfer/student/
tenant links, invalid attendance sheet/enrollment scope, invalid audit references,
submitted unmarked records and draft historical roster conflicts. Credits/ledger are
currently empty; verify exact preservation without calling that a lifecycle regression.
Use the read-only SQL retained in C6D evidence, not a write/cleanup test. Keep isolated
DB/logs. Do not apply any migration there unless an explicit rehearsal scope permits it.

**Checkpoint 4 PASS:** fresh restore, all comparisons and integrity pass. Otherwise
STOP; do not migrate original, change schemas, force-resolve or delete recovery DBs.

### 4A. Separately isolated provisioning rehearsal before original migration

With the next authorization explicitly covering this rehearsal, restore the same
verified backup into another new database `activityos_c6g_provision_<unique_suffix>`;
retain the untouched recovery validation DB. Verify its identity/empty schema first,
then restore/compare using checkpoint4. Supply only that new isolated connection to
normal deploy, applying the same three hashes; verify18 successful migrations/42
triggers and old21datasets preserved. Do not modify the normal API environment.

Extract the exact checkpoint8 SQL after hash verification. On the isolated DB only,
first use a clearly labelled test copy with `SELECT 1/0;` inserted immediately before
COMMIT to induce rollback; retain the test-copy hash and assert no compatibility rows
or old-data differences remain. Never use this failure variant on original. Then run
the exact unchanged production SQL with both `-d` and `-v c6g_target_database` set to
the isolated name: first run inserts3, second run inserts0/NOOP3 and preserves values.
Capture logs, old datasets, schema/triggers and exact resulting mappings; all33 denied
must have no enabled row. A parse/constraint/rollback/NOOP failure is STOP before
original deployment; do not patch and execute original without new source review.
This is required write-based rehearsal, distinct from the previously passing read-only
preview. It has **not** been executed by creating this runbook.

## 5. Original final preflight — migration checkpoint

Reconfirm identity/cluster, baseline, no writers, source hashes, current environment,
all applied checksums, exactly three pending migrations, no unresolved failure row,
original 21 protection triggers. Prisma status alone does not validate checksums/drift.

Original expected pre-cutover counts (recapture, do not force-match): org1, students27,
instructors6, groups6, enrollments42, schedules6, versions6, pauses0, assignments7,
timezone versions1, sessions32/history36, attendance sheets9/records27/events42;
absence requests/events, policies, legacy approvals, credits/ledger all zero.
If legitimate live values changed since C6D, review/authorize new baseline first.

**Checkpoint 5 PASS:** exact identity/checksums/pending set and fresh baseline proven;
operator logs a separate migration GO. This is not inferred from policy approval.

## 6. Apply only the reviewed pending chain — future authorized execution

| Order | Migration | SHA-256 |
|---|---|---|
| 1 | `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| 2 | `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |
| 3 | `20261111200000_make_up_attendance_history_protection` | `ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e` |

In the frozen release root with the verified original DATABASE_URL supplied privately:

```sh
pnpm exec prisma validate
pnpm exec prisma migrate status
PGOPTIONS='-c lock_timeout=5s -c statement_timeout=120s' pnpm db:deploy
```

The pre-status expected pending exit is 1; inspect exact names. Do not broadly ignore
nonzero status. Deploy must exit0. The chain runs lexically C1→C4→new TRUNCATE guard.
Each migration has its own transaction: failure is not all-chain rollback. Bounded
connection timeouts also cover C4, which has no local timeout. No dev/reset/db push,
seeds, manual history edits, changed SQL or disabled triggers. DDL takes strong table
locks; do not promise fixed downtime. Stop on lock timeout/deadlock/failure, retain
actual schema/history and seek review rather than retry/rollback automatically.

## 7. Post-migration preservation — before provisioning/startup

Require 18 successful migrations plus the same two historical rollback rows, all
18 checksums matching, no unresolved failure and no additional migration. Every old
17-row history value must match; exactly three new successful rows are expected.

Compare all 21 old datasets by IDs and old columns. Only C1's new nullable ledger
columns booking_id/booking_event_id/consumption_id are excluded from old-column
comparison; require NULL on old rows. No session/history/enrollment/attendance row
change. All five new tables initially empty: compatibilities, bookings, booking events,
make-up attendance records/events. Compare explicit approved schema additions and
intentional ledger function replacements against the retained clone rehearsal.
Require 42 triggers (40 O, two A), all old 21 definitions/enabled states unchanged,
correct tenant keys/partial indexes/ledger validators and both ALWAYS TRUNCATE guards.
Re-run read-only integrity from checkpoint4. No destructive probe on original.

**Checkpoint 7 PASS:** migration/data/schema/trigger comparisons accepted and saved.
Only now may the separately authorized provisioning checkpoint begin.

## 8. Exact compatibility transaction — NOT EXECUTED IN PLAN

This SQL is **newly prepared and statically reviewed, not claimed rehearsed here**.
Before original execution, obtain operator approval of its exact extracted SHA and
rehearse it (initial3/repeatNOOP/forced-error rollback) in a **separately authorized**
fully migrated new isolated clone named `activityos_c6g_provision_<unique_suffix>`.
The identical SQL requires `-v c6g_target_database=<that exact isolated name>` and
`-d <that exact isolated name>`; confirm those agree and are not activityos before
any isolated command. Other database names are rejected. For original execution
the command below pins the variable AND connection to activityos. No table, schema
or administrator decision differs between rehearsal and original SQL. If that rehearsal is not authorized/passed, STOP at
this checkpoint. Do not describe the earlier read-only preview as this write test.

The block checks exact target/cluster/version, required migration hashes and triggers,
locks organization first, then sorted group advisory/row locks, then pairs. It
accepts only empty or already-completed exact desired state; disabled/partial/extra
rows require a new plan. No UPDATE, DELETE, TRUNCATE or unchecked upsert. gen_random_uuid
is available in PostgreSQL17; the installed compatibility trigger supplies timestamps.

Provisioning SQL SHA-256: **b3293ca1cbc8bebf1cd878a2e3d2de8d15739924657027fe12b2cb1c971a7014**.

<!-- PROVISION_SQL_BEGIN -->
```sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SELECT set_config('activityos.c6g_target_database', :'c6g_target_database', true);
DO $guard$
DECLARE matched integer;
BEGIN
 IF current_setting('activityos.c6g_target_database')<>'activityos'
    AND current_setting('activityos.c6g_target_database')!~'^activityos_c6g_provision_[a-z0-9_]+$'
 THEN RAISE EXCEPTION 'Unapproved target name'; END IF;
 IF current_database()<>current_setting('activityos.c6g_target_database') OR current_schema()<>'public'
    OR current_setting('server_version')<>'17.11'
    OR (SELECT system_identifier::text FROM pg_control_system())<>'7703460644745400354'
 THEN RAISE EXCEPTION 'Wrong original database/schema/version/cluster'; END IF;
 IF (SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)<>18
    OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL)
 THEN RAISE EXCEPTION 'Expected exactly 18 successful migrations and no unresolved failure'; END IF;
 SELECT count(*) INTO matched FROM public._prisma_migrations m JOIN (VALUES
  ('20261111010000_make_up_booking_foundation','2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb'),
  ('20261111120000_make_up_attendance_participation','00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30'),
  ('20261111200000_make_up_attendance_history_protection','ff86887551cbb0558b1843c125c6e228af01841d0003f742e34dc669992dfd1e')
 ) expected(name,sha) ON m.migration_name=expected.name AND m.checksum=expected.sha
 WHERE m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL;
 IF matched<>3 OR to_regclass('public.class_group_make_up_compatibilities') IS NULL
    OR to_regclass('public.make_up_attendance_records') IS NULL
    OR to_regclass('public.make_up_attendance_events') IS NULL
 THEN RAISE EXCEPTION 'Required exact migrations/schema not ready'; END IF;
 IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal)<>42
    OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
     AND NOT t.tgisinternal AND t.tgenabled='A'
     AND ((c.relname='make_up_attendance_records' AND t.tgname='make_up_attendance_records_no_truncate')
       OR (c.relname='make_up_attendance_events' AND t.tgname='make_up_attendance_events_no_truncate')))<>2
    OR EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
     AND NOT t.tgisinternal AND t.tgenabled NOT IN ('O','A'))
 THEN RAISE EXCEPTION 'Protection trigger gate failed'; END IF;
 PERFORM id FROM public.organizations
 WHERE id='e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid AND name='Demo Dance Academy' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pilot organization identity mismatch'; END IF;
END $guard$;
CREATE TEMP TABLE _c6g_expected_groups(id uuid PRIMARY KEY,name text NOT NULL) ON COMMIT DROP;
INSERT INTO _c6g_expected_groups VALUES
 ('1c77a299-967f-4173-9876-4e2248135840','Bharatanatyam · Intermediate'),
 ('78e76b7d-5f84-41f6-9f87-a1404eb577a3','Contemporary Dance'),
 ('815f0900-9075-4e87-b1cf-e23bc1ac0ef6','Bharatanatyam · Beginners'),
 ('ab8fc70c-8c14-4512-bcf7-af8104e16fc9','Integration Batch Tested'),
 ('c4a8fb8d-69ce-4a83-b188-f05963c53bdc','Karate Dance'),
 ('cb15a278-31a9-4741-ae8c-8d48b9ac1a76','Nadam Test 1');
CREATE TEMP TABLE _c6g_allowed(id uuid PRIMARY KEY) ON COMMIT DROP;
INSERT INTO _c6g_allowed VALUES
 ('1c77a299-967f-4173-9876-4e2248135840'),
 ('78e76b7d-5f84-41f6-9f87-a1404eb577a3'),
 ('815f0900-9075-4e87-b1cf-e23bc1ac0ef6');
DO $locks$
DECLARE g uuid; org uuid:='e0fbc43b-b467-4927-9b94-eaf4f8150195';
BEGIN
 FOR g IN SELECT id FROM _c6g_expected_groups ORDER BY id LOOP
  PERFORM pg_advisory_xact_lock(hashtext(org::text),hashtext('class-group:'||g::text));
  PERFORM id FROM public.class_groups WHERE id=g AND organization_id=org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing/out-of-organization class group %',g; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.class_groups WHERE organization_id=org)<>6
    OR (SELECT count(*) FROM public.class_groups c JOIN _c6g_expected_groups e ON e.id=c.id
        AND e.name=c.name WHERE c.organization_id=org AND c.status='ACTIVE')<>6
 THEN RAISE EXCEPTION 'Expected six exact ACTIVE pilot groups; reapprove drift'; END IF;
 PERFORM id FROM public.class_group_make_up_compatibilities WHERE organization_id=org
 ORDER BY source_class_group_id,destination_class_group_id,id FOR UPDATE;
END $locks$;
CREATE TEMP TABLE _c6g_before ON COMMIT DROP AS
 SELECT * FROM public.class_group_make_up_compatibilities
 WHERE organization_id='e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid;
DO $provision$
DECLARE before_count integer; inserted integer; org uuid:='e0fbc43b-b467-4927-9b94-eaf4f8150195';
BEGIN
 SELECT count(*) INTO before_count FROM _c6g_before;
 IF before_count NOT IN (0,3) OR EXISTS(SELECT 1 FROM _c6g_before c
    WHERE NOT c.enabled OR c.source_class_group_id<>c.destination_class_group_id
       OR NOT EXISTS(SELECT 1 FROM _c6g_allowed a WHERE a.id=c.source_class_group_id))
 THEN RAISE EXCEPTION 'Unexpected prior mappings: only empty or completed exact desired state accepted'; END IF;
 INSERT INTO public.class_group_make_up_compatibilities
   (id,organization_id,source_class_group_id,destination_class_group_id,enabled)
 SELECT gen_random_uuid(),org,a.id,a.id,true FROM _c6g_allowed a
 WHERE NOT EXISTS(SELECT 1 FROM public.class_group_make_up_compatibilities c
   WHERE c.organization_id=org AND c.source_class_group_id=a.id AND c.destination_class_group_id=a.id)
 ORDER BY a.id;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted<>3-before_count THEN RAISE EXCEPTION 'Unexpected inserted count %',inserted; END IF;
 IF (SELECT count(*) FROM public.class_group_make_up_compatibilities WHERE organization_id=org)<>3
    OR (SELECT count(*) FROM public.class_group_make_up_compatibilities c JOIN _c6g_allowed a
        ON c.source_class_group_id=a.id AND c.destination_class_group_id=a.id
        WHERE c.organization_id=org AND c.enabled)<>3
 THEN RAISE EXCEPTION 'Post-state must be exactly three enabled approved directions'; END IF;
 IF before_count=3 AND EXISTS(
   (SELECT * FROM _c6g_before EXCEPT SELECT * FROM public.class_group_make_up_compatibilities WHERE organization_id=org)
   UNION ALL
   (SELECT * FROM public.class_group_make_up_compatibilities WHERE organization_id=org EXCEPT SELECT * FROM _c6g_before)
 ) THEN RAISE EXCEPTION 'Idempotent repeat changed row values'; END IF;
 RAISE NOTICE 'Compatibility inserts %, existing desired-state NOOPs %',inserted,before_count;
END $provision$;
SELECT 'before' AS audit_phase,COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') AS rows FROM _c6g_before c;
SELECT 'after' AS audit_phase,COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') AS rows
 FROM public.class_group_make_up_compatibilities c
 WHERE organization_id='e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid;
COMMIT;
```
<!-- PROVISION_SQL_END -->

Extract only the fenced block between the markers to a new evidence SQL file, verify
its exact SHA (including final newline), then execute **only after** all prior gates:

```python
from pathlib import Path
import hashlib, os
text = Path('docs/stage7c6g-final-cutover-runbook.md').read_text()
part = text.split('<!-- PROVISION_SQL_BEGIN -->', 1)[1].split('<!-- PROVISION_SQL_END -->', 1)[0]
assert part.startswith('\n```sql\n') and part.endswith('```\n')
sql = part[len('\n```sql\n'):-len('```\n')]
expected = 'b3293ca1cbc8bebf1cd878a2e3d2de8d15739924657027fe12b2cb1c971a7014'
assert hashlib.sha256(sql.encode()).hexdigest() == expected
p = Path(os.environ['ACTIVITYOS_BACKUP_DIR'])/'provisioning.sql'
with p.open('xb') as f:
    f.write(sql.encode())
```


```sh
"$activityos_docker" exec -i activityos-postgres psql -X -v ON_ERROR_STOP=1 -v c6g_target_database=activityos -U activityos -d activityos < "$activityos_backup_dir/provisioning.sql" > "$activityos_backup_dir/provisioning.stdout" 2> "$activityos_backup_dir/provisioning.stderr"
```

Require exit0 **and logged COMMIT**. An error before COMMIT with ON_ERROR_STOP closes
the connection and rolls back the whole transaction/locks/temp data. If connection
loss makes commit outcome uncertain, do not blindly retry; inspect read-only exact
rows/audit output first. An approved idempotent replay may be used only after review.

Audit logs include before/after exact IDs/timestamps/values and insert/NOOP counts.
Retain policy hash, administrator evidence/explicit reliance decision, execution
approval, operator and transaction times alongside them; do not invent an actor in
application audit fields. Expected first run three inserts, no original-row updates;
repeat completed state zero writes/three NOOPs. Absent33 remain DENY. A same-group
permission does not bypass regular-seat/attendance/capacity checks.

Post-commit READ ONLY verification:

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH allowed(id) AS (VALUES
 ('1c77a299-967f-4173-9876-4e2248135840'::uuid),
 ('78e76b7d-5f84-41f6-9f87-a1404eb577a3'::uuid),
 ('815f0900-9075-4e87-b1cf-e23bc1ac0ef6'::uuid))
SELECT count(*) AS total_rows,
 count(*) FILTER(WHERE c.enabled AND a.id IS NOT NULL) AS allowed_enabled,
 count(*) FILTER(WHERE c.enabled AND a.id IS NULL) AS denied_enabled
FROM public.class_group_make_up_compatibilities c LEFT JOIN allowed a
 ON c.source_class_group_id=a.id AND c.destination_class_group_id=a.id
WHERE c.organization_id='e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid;
-- Require total_rows=3, allowed_enabled=3, denied_enabled=0.
ROLLBACK;
```

Recompare original 21 datasets and other tenant rows unchanged. Snapshot the three
new mapping rows as the only approved application-data delta. To reverse after commit,
separately approve disabling only inserted mapping IDs using captured id/updated_at
preconditions and the same lock order. Preserve history/IDs; no automatic booking
cancellation, credit reversal or restore from stale backup. Unexpected concurrent
changes require new review. Do not guess mapping UUIDs for reversal before execution.

**Checkpoint 8 PASS:** exact3/no denied enabled, audit complete, old data intact.
If mappings fail, keep runtimes offline; earlier committed schema remains—do not
pretend a provisioning rollback undoes migrations.

## 9. Current Prisma client, builds and runtime startup

In the approved release (not the retained old installation):

```sh
pnpm db:generate
pnpm --filter @activityos/api build
NEXT_PUBLIC_API_URL=http://127.0.0.1:4000/api/v1 pnpm --filter @activityos/web build
```

Require installed Prisma6.19.3, current booking/make-up attendance models and enum
CONSUME/RESTORE/FORFEIT; generation/build/start times in that order. Inspect actual
resolved @prisma/client path; reject old Stage7A/7B pins. Switching the runtime to this
new generated client is the authorized client cutover; retain old client/build bytes
for evidence rather than relying on a mixed-client process. Build failure is STOP.

Separate supervised terminals, release root, private approved DATABASE_URL, no turbo
or Nest watcher:

```sh
NODE_ENV=development MAKE_UP_BOOKING_ADMIN_ENABLED=true pnpm --filter @activityos/api start
NODE_ENV=production pnpm --filter @activityos/web start
```

The local API intentionally uses the development guard with explicit opt-in and
loopback socket; production mode correctly blocks booking mutations. This is not
production-grade authorization. Web production build/start is independent. Confirm
only one intended API on127.0.0.1:4000/web127.0.0.1:3000, correct release cwd/commands,
DB/cluster, client path and no old watcher. PostgreSQL remains127.0.0.1:5432. No
public listener, reverse proxy/tunnel/forwarding. Preserve unrelated legitimate NODE_OPTIONS.

**Checkpoint 9 PASS:** intended current client/runtime only, healthy and loopback bound.

## 10. Smoke/functional acceptance without original test writes

Original read-only smoke (capture HTTP/body and snapshot around reads):

- GET /api/v1/health →200.
- GET /api/v1/make-up-bookings?page=1&pageSize=25 → valid empty page, not foundation-pending.
- GET /api/v1/make-up-credits?page=1&pageSize=25 and /organization/credit-policy-versions → valid current/empty data.
- GET /api/v1/students/{verified-existing-id}/make-up-credit-balance →valid zero balance.
- GET /api/v1/make-up-bookings/{new-random-uuid} →tenant-safe404.
- Existing absence/policy reads, bounded calendar and GET existing session attendance →valid, old sheet/marks unchanged.

Do not expect eligible-sessions200 with fabricated credit when real credits empty;
do not issue credits/policies to manufacture an original smoke pass. Avoid instructor/
class-group list/detail GETs during preservation: some synchronize mirrors. Trace
actual UI network paths before calling them side-effect-free. Confirm no session
materialization, attendance changes, ledger writes or unexpected 500/enum failures.

Write-based booking/credit/cancellation/attendance acceptance uses a separate isolated
fully migrated fixture database, isolated API/web ports and guarded browser config.
Do not point normal suites at original/recovery DBs; default Playwright can reuse4000.
Use current release and review explicit env guards before starting tests. Require:

- Eligibility, confirmation consumes once, same-key retry no extra booking/ledger,
  denied cross-group/same-group-excluded directions, tenant isolation and capacity race.
- Credit issuance/availability and expiration/revocation guards; FORFEIT zero extra
  debit; cancellation before cutoff RESTORE, late FORFEIT, provider refund, expiry
  RESTORE+EXPIRE atomicity, idempotency, seat release, rollback/concurrent operations.
- Mixed regular/make-up roster, initialize/draft/autosave/submit, ROSTER_SUBMITTED,
  repeated submit409, submitted history immutability, historical roster conflict,
  no fake enrollment. Direct/CASCADE TRUNCATE protections only in rolled-back isolated tests.
- Production-mode mutations403; effective local dev authorization unchanged; real
  browser booking/detail/cancel/attendance and mobile navigation cases.

Retain committed isolated audit fixtures rather than disabling guards for cleanup.
Record exact newly run results, not inherited678 as a new run. Original business
writes beyond three mappings need separate explicit approval. Recompare original old
rows and three authorized mappings after all smoke/browser checks.

**Checkpoint 10 PASS:** original reads clean and unchanged, current isolated writes/
browser acceptance passes, no accidental production/development test changes.

## 11. Final preservation, monitoring and release acceptance

Require: original 21 dataset old-column hashes/IDs intact; only3 approved mapping
rows added; old17 migration rows intact plus3 correct success rows; exactly18 matching
successful checksums,42 protection triggers (twoALWAYS), expected schema additions,
no unexpected session/history/credit/booking/attendance data; new archive hash intact,
all retained backups untouched. Document resolved runtime/client identities, local
binding and old watcher stopped. No git commit/push is implied by deployment approval.

Monitor startup/Prisma enum errors, HTTP500/409/503, lock waits/timeouts/deadlocks,
idempotency/ledger, roster conflict diagnostics and trigger states. Keep sanitized
logs, operator actions and newly committed IDs. Never automatically delete/reconcile
records or resume old watcher on an error. Once approved real business use starts,
record that rollback assumptions changed and schedule a new recovery baseline.

**Checkpoint 11 PASS:** operator signs final acceptance with baseline/migration/
provision/client/smoke evidence and the explicit local-only limitations.

## 12. Abort and approved recovery boundaries

Any wrong target, source/hash/row/schema/trigger discrepancy, missing authorization,
unapproved extra migration, failed backup restore, incomplete provisioning rehearsal,
lock failure, uncertain commit, stale client or unexpected500 →STOP. Keep writers
stopped, logs/snapshots and failed isolated states. No automatic retry/reset/resolve,
seed, down -v, trigger disabling, object dropping or checksum change.

Before original migration/client cutover, the old runtime/schema/client are unchanged;
this is the last straightforward process-only rollback point. After migration,
restarting the old Stage7B client is not assumed compatible with new ledger values.
Earlier migrations may have committed even if a later one fails. Prefer offline
diagnosis and a separately reviewed forward correction.

The backup is lossless only for its captured point. **Provisioning itself is the first
expected post-backup application write.** Restoring afterward would erase those mapping
rows, and after any later business/audit/mirror write it can lose additional records
and immutable history. Do not call an HTTP GET harmless if it synchronizes mirrors.
A process rollback and database restore are different decisions.

Recovery authorization below covers stopping only the just-started release if unhealthy,
preserving incident evidence, and restoring the fresh archive into another new isolated
recovery DB with the verified procedure, then validating it. It does **not** permit
original overwrite/drop/rename, destructive rollback, unreviewed connection-target switch
or loss of post-backup records. Even with recovery permission, any replacement of the
original or change to its connection target requires a new explicit decision after
listing exact post-backup data loss/reconciliation effects. Never delete the original,
archives, recovered DBs or audit history. Preserve a new failure-state snapshot first.

For a failure before any post-backup write, seek approved offline recovery/cutover
scope; for a failure after writes, retain all new records, produce an exact ID/value
impact report and obtain separate restoration/loss/reconciliation authorization.
No broad “rollback if needed” permission overrides this boundary.

## 13. Historical empty-install limitation

Unchanged `20261104100000_class_session_occurrence_identity` validates 24 exact legacy
session IDs/schedule/date/CREATED histories and therefore fails on empty or other data
without those candidates. Original has already applied it with matching checksum;
normal pending-chain upgrade passed on its fresh clone. These are distinct paths.
A later migration cannot run before the earlier assertion. No historical SQL edits,
fake legacy rows or force-resolve permitted. New-install baseline strategy remains
separately proposed/unimplemented; do not claim fresh-empty deployment support.

## 14. Final GO/NO-GO checklist and exact authorization

All boxes must be explicitly checked with evidence; this plan checks none on behalf
of the future operator:

- [ ] Exact source candidate, supplemental hashes and this runbook approved.
- [ ] Reported administrator policy/restrictions accepted for local scope, or independent evidence supplied; pending name/time disclosed.
- [ ] Separate approval for each of migrations, exactly3 mappings, client/runtime cutover, fresh backup and bounded recovery.
- [ ] Write-free maintenance and verified shutdown targets; no old watcher resume.
- [ ] Fresh correct-target backup and isolated restore/data/schema/trigger acceptance.
- [ ] Exactly3 migration hashes/order approved and postflight18-success/42-trigger checks passed.
- [ ] Exact provisioning SQL rehearsal and rollback/NOOP cases passed in isolated clone.
- [ ] Original provisioning commit/audit verified, old21datasets unchanged,33 directions denied.
- [ ] Current client/release builds/startup and loopback checks passed.
- [ ] Original read-only and isolated write/browser smoke passed.
- [ ] Recovery limitations, post-backup writes and final operator acceptance recorded.

**Today: NO-GO for execution; GO only for review of this plan. Public production NO-GO.**

Exact authorization statement for the owner/operator to supply (fill placeholders;
blank or partial scope is not permission):

> I authorize a controlled loopback-only ActivityOS Stage 7C local pilot cutover using
> `docs/stage7c6g-final-cutover-runbook.md`, SHA-256 **[exact reviewed runbook hash]**,
> the verified 294-file candidate and the supplemental hashes listed in that runbook.
> I accept the administrator's policy/authority and no-additional-age/skill confirmation
> as reported through ChatGPT for this local pilot, while name/timestamp and independent
> identity verification remain pending [or identify independently verified evidence].
> I separately authorize: (1) a fresh consistent activityos.public backup, new isolated
> restore validation and a separate new isolated rehearsal clone where the same three
> migrations and provisioning SQL may be tested for rollback/initial3/repeatNOOP before
> original migration; (2) applying ONLY the three migration
> names and exact checksums in checkpoint6 to the verified original PostgreSQL17.11
> activityos.public database; (3) after migration/data/trigger verification, a separately isolated provisioning
> rehearsal (initial insert, idempotent retry and induced-error rollback), then executing ONLY the checkpoint8 transaction, SHA-256
> **b3293ca1cbc8bebf1cd878a2e3d2de8d15739924657027fe12b2cb1c971a7014**, enabling the three specified same-group directions in
> organization e0fbc43b-b467-4927-9b94-eaf4f8150195, preserving all33 denied directions;
> and (4) the write-free maintenance, targeted old API/web/watcher shutdown without
> watcher resume, current Prisma client generation/replacement in the approved release,
> API/web rebuild and loopback-only runtime restart. I authorize the bounded recovery
> procedure in checkpoint12—stop the new release, preserve evidence, restore only into
> a new isolated recovery DB and verify it if needed. I do NOT authorize original
> overwrite or unreviewed connection switching, loss of later records, destructive
> rollback, seeds/resets, audit disabling, unrelated writes, public exposure, commits
> or pushes. I accept the disclosed temporary development administration and privileged
> database-role limitations only for this loopback local scope. Any discrepancy or
> uncertain commit must stop for review. Maintenance
> window: **[date/time/timezone]**. Operator: **[name]**. Recovery decision authority:
> **[name]**. No write-based smoke tests against real original students are authorized;
> those remain isolated. Final activation requires every operator checkpoint to pass.

Policy approval alone is insufficient. This statement is a proposed authorization,
not a statement that the user has already supplied it.

## Planning-only evidence and scope closure

Planning evidence is external in **`/tmp/activityos-c6g-evidence-20261112T073155Z`**: current source hashes,
identity/schema/migration metadata, supplemental inventory, runbook/SQL hashes and
final source/data/runtime preservation. Only this runbook is new in the repository.
No original migration, provisioning, restart, watcher resume, client replacement,
backup overwrite/new backup, Git staging/commit/push or deployment executed here.
