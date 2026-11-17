# Stage 8B.2C.1 — Migration and cutover plan (not executed)

**No original deployment is authorized or performed. Feature activation is NO-GO pending the [remaining blockers](stage8b2c1-unresolved-blockers.md).**

## Deployment objects/order

New additive migration:

`20261116140000_recurring_schedule_command_receipts`

SQL SHA-256:

`0bb1f53bf52efbe8b88287b61356e9e69ade339d335e67f8b67e654311c544f3`

It follows the19 currently successful migrations, creates one table, two explicit indexes (plus primary-key index), constraints, one function and two receipt-protection triggers. No old migration changes, no candidate-key alteration, no existing-row rewrite, no attendance/absence/credit/booking change. Schema and client changes are additive. No new enum is required: checked operation/state strings allow only CREATE_RECURRING_SCHEDULE/SUCCEEDED and fingerprint version1.

## Preconditions for any later original cutover

1. Resolve/review authentication, horizon/inventory limits, fault/performance coverage and framework security advisory. Keep Recurring UI unavailable. Review the full source diff and freeze exact hashes, including existing unrelated/uncommitted work.
2. Explicit operator authorization must name this migration, original identity, isolated-tested API/client rollout, maintenance window and application-only rollback. Authorization to implement/test isolation is not original deployment authorization.
3. SELECT-only re-identify activityos.public, PostgreSQL17.11, organization e0fbc43b-b467-4927-9b94-eaf4f8150195, container/host/port. Verify19 successful checksums,47 enabled protection triggers and only this pending migration; stop on any drift or other pending migration.
4. Establish a write-free window. Capture complete28-dataset snapshots/IDs/values/hashes, migration history, schema/trigger inventory, policies/ledger/bookings, clients, runtime identities and archive hashes. Preserve old API/web artifacts and legitimate environment/preloads without printing credentials.
5. Create a new timestamped custom-format public-schema backup using an exported repeatable-read READ ONLY snapshot; record SHA-256/size/time/exit status; validate pg_restore listing. Never overwrite a backup.
6. Restore into a uniquely created isolated database. Preinstall btree_gist and omit only the duplicate public-schema TOC entry, using exit-on-error/no-owner/no-acl. Compare all protected rows/schema/history/trigger definitions; retain the documented equivalent CHECK-parenthesis deparser normalization explicitly. Stop on any other discrepancy. Preserve old recovery databases/archives.

## Later execution sequence

1. Keep feature flags off. Stop only the approved runtime writers/watchers for the maintenance window after verifying exact PID/cwd; do not resume the currently paused watcher.
2. Reverify idle transactions, backup/restore and source gates. Use a bounded, reviewed migration execution environment/lock-wait policy; no automatic retry/repair after errors.
3. Apply only the reviewed pending migration with the repository workflow in the approved candidate workspace:

```text
node <candidate>/node_modules/prisma/build/index.js migrate deploy
```

Supply the verified target through the established secret-safe environment. Do not use migrate dev/reset, db push or seeds. Do not execute that command under the present authorization.

4. Verify20 successful migration checksums (old19 unchanged), one new table, correct tenant FKs/checks/indexes, two new enabled receipt guards (49 total required protection triggers if the baseline stays47), no rows in the receipt table and exact unchanged28-dataset values.
5. Generate the new Prisma client **in the approved inactive candidate only**, validate/build/test it and retain old clients. Migration may be installed separately while old API remains in place: old-client reads against migrated isolation passed. New model access needs the new client; do not start it against an unmigrated schema.
6. Roll out only separately approved API artifacts, initially with `SCHEDULING_SAFETY_ENABLED` off. No new authenticated creation endpoint or original database enablement is included in this foundation. Changing the hard test-database gate requires separate reviewed implementation/authorization.
7. Only after all horizon/authentication/failure coverage gates pass may an approved follow-up enable the new validator and creation workflow. All relevant application writers must participate; do not enable just the new creator while old one-time/version/assignment writers bypass checks. No Recurring UI rollout under this plan.
8. Perform read-only original smoke and complete preservation comparison. Write acceptance remains isolated. Verify API/web health, original client/artifact/archive preservation and paused watcher; no valid original scheduling, attendance, policy or credit test writes.

## Abort/recovery

Migration uses BEGIN/COMMIT, so SQL failure rolls back the new table/function/indexes/triggers. Capture Prisma state and server errors; do not repair history automatically. Isolated injected failure before COMMIT left no receipt table/function and passed atomic-DDL verification.

For application rollback, disable new entry points/flags and restore the retained compatible API runtime/client. Leave the additive table and committed immutable receipts intact. Old client read compatibility was tested. Do not drop receipts or replay a successful command after losing its receipt. If new writes have occurred, restoring an older database backup would lose post-backup business/audit facts; require separate explicit recovery authorization and impact review. Do not automatically restore the original database or disable protection triggers.

No rollback SQL, original migration, original client replacement, runtime restart, backup overwrite, Git commit or public deployment was executed in Stage8B.2C.1.


## Stage 8B.2C.2 isolated findings — 2026-11-16 (append-only)

Original cutover remains NO-GO. No execution authorized here. C1 receipt migration unchanged, SHA256 `0bb1f53bf52efbe8b88287b61356e9e69ade339d335e67f8b67e654311c544f3`; no additional C2 migration. The inactive source candidate now merges bounded conflict windows and pins Next16.4.5 with matching lockfile. Future cutover must install/build that reviewed dependency candidate in isolation; do not replace original client or restart from this document.

44 recurring PG and45 existing session PG tests pass,179 API/233 web unit tests and18 focused real-API browser tests pass. Measured internal dense-command p95 is416.97ms; four-client p95 is1541.31ms, within predeclared thresholds. These are not authenticated HTTP timings. Supplemental absence24 pass; credit issuance27 pass/2 missing-fixture failures, further lifecycle/booking runs incomplete.

Mandatory remaining gates: real application authentication/membership and recurring HTTP authorization; HTTP idempotency/response-loss/latency verification; repaired isolated historical credit fixtures and relevant domain regressions; review residual unrelated security findings. Target Next patch is not deployed, and whole dependency audit is not clean. Preserve the existing empty-install replay limitation. See [C2 closure report](stage8b2c2-recurring-safety-closure-report.md) and [blockers](stage8b2c2-unresolved-blockers.md). Separate explicit original deployment authorization, fresh recovery verification and source freeze are still required.
