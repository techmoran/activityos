# Stage 8B.2C.1 — Recurring safety foundation

November16, 2026 · America/Los_Angeles

## Executive result

Implemented and verified an **isolated, opt-in foundation**: additive durable command receipts, atomic internal recurring creation, a shared bounded conflict validator and scheduling-writer integration. No new HTTP recurring-create route is registered, no Recurring UI is enabled, and no original database/client/runtime was changed.

**GO for review of the isolated foundation. NO-GO for original feature activation/cutover or public deployment.** Authentication/API integration, lifetime/horizon guarantees, large-tenant validation and the framework security advisory remain explicit blockers. This is not a claim that every requirement for an externally usable recurring scheduling API is complete.

Read the [remaining blockers](stage8b2c1-unresolved-blockers.md) and [migration/cutover plan](stage8b2c1-migration-and-cutover-plan.md).

## Architecture checkpoint

Completed before source implementation; retained in private evidence as `architecture-checkpoint.md`. Reviewed the prior foundation/blockers, Stage8B.1 architecture/plan/UX and containment/one-time/D2-C cutover reports against actual schema, migrations, calculator, resolver, materialization, lifecycle services, controllers, guards and tests.

- RecurringSchedule remains stable identity; RecurringScheduleVersion keeps effective local DATE intervals, anchor, structured cadence/time/DST configuration. No parallel recurrence model.
- New receipt refers to the exact existing scoped series and initial-version candidate keys. Receipt/series/version commit together; no historical backfill or rewrite.
- Existing sourceOccurrenceDate identity, saved-first Calendar merge, single-occurrence materialization and all historical dependent references remain intact.
- Organization-first locking already exists in many writers; new wrapper coordinates authoritative resolution/comparison inside the same transaction. No independent resolver snapshot followed by a stale insert.
- Scope expands only scheduling-relevant writers, including instructor/group status reactivation and future pause restoration. No new policy, credit, booking, attendance or enrollment rule.
- A bounded application-level protocol is feasible; unlimited open-series conflict freedom and production authentication are not established. Keep creation isolated/unexposed and require separate activation review.

## Receipt schema and migration

Migration: `20261116140000_recurring_schedule_command_receipts`.

SHA-256: **0bb1f53bf52efbe8b88287b61356e9e69ade339d335e67f8b67e654311c544f3**.

New Prisma model/table: `RecurringScheduleCreationCommand` / `recurring_schedule_creation_commands`.

Fields: UUID id, organizationId, operationType, UUID idempotencyKey, fingerprintVersion, SHA-256 requestFingerprint, JSONB normalizedRequest, state, classGroupId, scheduleId, initialVersionId, JSONB resultPayload, createdAt and updatedAt. Only completed SUCCEEDED receipts persist. Timestamps remain immutable; updatedAt is not an invitation to edit history. No pending lease, takeover, expiry or successful-key recycling.

Database constraints:

- Unique `(organization_id,operation_type,idempotency_key)` plus UUID primary key.
- Fixed operation CREATE_RECURRING_SCHEDULE, state SUCCEEDED and fingerprint version1; lowercase64-hex fingerprint check; request/result JSON objects.
- Organization FK; composite `(schedule_id,organization_id,class_group_id)` and `(initial_version_id,schedule_id,organization_id,class_group_id)` FKs reference existing scoped keys, all DELETE RESTRICT.
- Organization/time/id history index, unique command index and primary-key index.
- One function and two BEFORE triggers reject UPDATE/DELETE and TRUNCATE. They guard only the new table.

SQL uses BEGIN/COMMIT. No enum addition, existing-table alteration, old candidate-key change, cascade change, existing-row rewrite or attendance backfill. No applied migration SQL was modified. FK/catalog locking requires a later idle/write-free, bounded execution procedure; no original execution occurred.

## Canonical request and durable retry contract

`canonicalRecurringRequest` uses a fixed fingerprint-version1 object field order and Node crypto SHA-256 over UTF-8 JSON. Included: operation, normalized group UUID, explicit local start/end dates, clock times, timezone identifier/mode, assignment-following instructor mode, frequency/pattern/interval, weekday mask or monthly fields, explicit EARLIER/LATER. Weekday order/property order and supported default aliases do not change the fingerprint. Unknown/unsupported fields, invalid UUIDs, invalid date/time/zone/range and missing ambiguity policy reject before mutation. Alternate permanent instructor selection is not silently ignored or persisted on a recurrence.

Internal request is `RecurringCreationRequest` in `recurring-schedule-creation.service.ts`. Start/end are explicit, inclusive local dates; end maps to next calendar DATE as exclusive effectiveTo. Finite range at most56 inclusive dates, hence at most56 candidate dates per single initial rule. There is no no-end/count-end new-command contract or eager session creation.

Flow:

1. Validate/canonicalize; derive organization from existing context; independently verify the actual isolated connection identity.
2. Begin transaction, set3-second lock timeout and acquire organization row lock.
3. Check receipt **before** state-dependent availability/active-group/window checks. Same key/fingerprint returns frozen result, including after archive/inactivation or process restart. Different fingerprint returns409 IDEMPOTENCY_KEY_REUSED.
4. For a new command, capture authoritative bounded state under the lock, validate scoped active group/timezone, reject unversioned scheduling configuration, lock group and sorted effective instructor resources, create stable series/initial version and completed receipt.
5. Recalculate in the same transaction. A newly introduced conflict or unresolved state throws and rolls back series/version/receipt together.
6. Return the committed result. Response loss is recovered by the same key, not a new operation. Successful receipts are immutable and retained indefinitely in this foundation.

No process-local deduplication. Concurrent workers wait on the real organization row and database uniqueness remains a final safeguard. No receipt is committed before its business operation. Failed commands leave no successful receipt and may retry safely; a key is bound by successful commit rather than an uncommitted failure.

## Shared conflict policy and writer coverage

`SchedulingSafetyService` / `schedulingTransaction` are registered in AppModule. Existing writer integration is opt-in with `SCHEDULING_SAFETY_ENABLED=true`; default is off. Optional constructor injection preserves existing directly constructed unit harnesses; actual AppModule supplies the validator. Do not enable only the creator while excluding other writers.

All authoritative reads occur after organization locking, using the caller transaction and `resolveOccurrencesWithinTransaction`. Intervals use `existing.start < candidate.end && candidate.start < existing.end`. Same group OR same effective instructor can block. Adjacency is permitted.

All persisted statuses participate in projection shadowing by source identity (conservative legacy schedule/sessionDate fallback); only saved SCHEDULED intervals count as occupied. Saved edits/replacements use actual UTC instants; cancelled/completed source rows suppress their ordinary projections. Raw resolver overlap-only candidates are compared after saved shadows, avoiding phantom conflicts/double counting. Unresolved assignment/timezone/configuration, unversioned schedules and invalid diagnostic-only configuration fail closed for new competing intervals. Unknown instructor context is treated conservatively, not as available time.

The validator compares deterministic before/after issue sets so unchanged pre-existing problems do not trigger historical repair; new/changed interval conflicts reject atomically. Conflict output is scoped and stable: type, local date, group/instructor where known, UTC bounds, occurrence keys and explanation. The HTTP filter now retains the bounded scheduling conflict list (it previously dropped the structured payload). Existing ordinary saved-instructor conflict validation/error behavior remains; valid versioned recurrence comparisons replace legacy weekly approximations when the flag is on.

| Writer/path | Classification / protection when flag on |
|---|---|
| New internal recurring create | Shared transaction, receipt replay, explicit dates, atomic first version, isolated-only identity gate |
| Class Group legacy recurring create | Shared transaction, atomic existing series/version path; skips pre-transaction mirror synchronization and legacy approximation in the enabled path |
| One-time create | Shared transaction, same-group/same-instructor saved/projection checks; existing payload retained |
| Persisted date/time/instructor edit | Shared transaction; existing status/attendance/history guards retained |
| Reschedule | Shared transaction; linked replacement/cancelled source/history remain atomic |
| Single-occurrence materialization | Shared transaction; identity-first existing state and expected version evidence retained; P2002/P2034 passthrough preserves its existing bounded whole-transaction retry |
| Session cancel | Shared transaction plus existing attendance/booking/credit protections; source shadow retained |
| Schedule-version append | Shared transaction anchored at explicit effectiveFrom; existing anchor confirmation/reset and version rules retained |
| Instructor assignment create | Shared transaction explicitly anchored at effectiveFrom, including dates years beyond today's horizon |
| Assignment initial/transition internal helpers | Covered by group create/update or assignment caller transaction |
| Group create/update/reactivation | Shared transaction in real application creation/assignment path; capacity/student rules unchanged |
| Instructor status/update/reactivation | Now transactional under same organization gate; authoritative assignment effects checked |
| Pause create/resume/cancel | Shared transaction; requested dates and stored pause boundaries checked, including restoration of suppressed classes |
| Schedule archive | Excluded from new interval checks: reduce-only projection removal, saved classes unchanged; existing organization locking remains |
| Organization timezone change | Existing organization lock and refusal while any recurring schedule exists prevent recurrence reinterpretation; persisted session instants remain snapshots |
| Compatibility mirror synchronization on GET | Excluded: no authoritative occurrence change; validator uses assignments, not mirror |
| Attendance/absence/policy/credit/booking/enrollment/capacity-only operations | No new class interval/series ownership; existing domain/capacity/audit protocols retained, no new mutation behavior |
| Restore/completion jobs | No separate session-restoration API, scheduler/cron interval writer or background recurrence writer found in application-source search |
| Historical migrations, manual SQL and direct Prisma fixture writes | Explicitly outside application protocol; never described as globally protected |
| Legacy Generate Sessions | Unconditional410 LEGACY_SESSION_GENERATION_DISABLED before DB/mirror access, unchanged |

### Bounds and guarantees

Check windows are56 inclusive dates, anchored at today, explicit command dates, upcoming stored version/assignment/pause boundaries and saved scheduled dates (including historical saved dates for permitted edits). Caps:32 windows,128 records per boundary-query category,256 active groups,10,000 saved rows per window. Exceeding limits fails closed, never silently truncates availability. Missing context may conservatively block unrelated nearby work until configuration is reviewed.

This protects participating application writers within those evaluated windows across connections/processes. **It is not a global database exclusion or a proof covering every future date of open-ended existing series.** No unlimited lifetime guarantee is claimed.

Lock order is organization first, then existing group/schedule resources and sorted instructor locks. Hashtext advisory keys include organization/resource namespace; collisions conservatively serialize unrelated work rather than bypass checks, and real organization row identity remains authoritative. Transactions bound lock waits3seconds, acquisition5seconds and execution15seconds; no network calls/polling inside locks. Expected contention/deadlock/serialization errors map to retryable SCHEDULING_BUSY. Materialization keeps its existing at-most-three transaction race retries; other callers retry explicitly with the same command key.

## Isolation and migration verification

Workspace/evidence:

`/Users/rrishiraj/ActivityOS-backups/stage8b2c1-isolated-20261116T212756Z`

Main receipt test database: **activityos_8b2c1_20261116t212756z**, freshly cloned from the previously verified original restore. Main browser database: **activityos_8b2a_schedule_c1_20261116t212756z**, plus freshly named materialization/session regression clones. Test runners set explicit target URLs, verify actual database/version before fixtures and reject protected names. Separate API4547/web3447 listeners only; no original restart.

Dedicated login role **activityos_c1_20261116t212756z**, NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOINHERIT, receives permissions only in the receipt test database. SELECT-only privilege evidence confirms no write privileges on original public tables. Its secret URL is private mode0600 evidence outside Git and was not printed/copied. Migration/admin clone setup uses the existing container administrator only against asserted isolated targets; older regression harnesses use explicit guarded isolated URLs. No inherited DATABASE_URL is trusted as target identity.

- Prisma format/validate/generate ran only in the inactive candidate. Root/original generated clients unchanged.
- Prisma migrate deploy applied only this new migration to the representative clone:20 successful migrations, old historical rows retained; status up to date.
- Empty **current-schema** baseline restored schema-only from verified recovery data: new migration exit0. This is not a claim of full historical empty-install replay.
- Separate empty current-schema database with an injected SQL division-by-zero before COMMIT: exit3; no receipt table/function survived, demonstrating atomic DDL rollback.
- Retained original generated Prisma client, in a separate READ ONLY subprocess pointed at migrated isolation, read32 original sessions/42 enrollments correctly; it has no receipt model. Original runtime/client unchanged.
- Complete copied original row IDs/values, including migration-history rows, remain unchanged after tests. Only the expected new migration-history row/table and synthetic fixtures were added in isolation.

## Test results and corrections

| Executed gate | Final result |
|---|---|
| Full web unit suite | **233 passed**,22 files |
| API unit suite | **175 passed**,22 suites (all original173 plus2 filter assertions) |
| New real PostgreSQL receipt/conflict/fault suite | **31 passed** |
| Existing PostgreSQL containment/materialization/session APIs | **45 passed** (4/28/13), shared flag enabled |
| Current relevant PostgreSQL total | **76 passed** |
| Focused real-API Playwright | **18 passed**, no skips |
| Web lint/types, API lint/types | Passed |
| API build, web production build | Passed |
| Prisma format/validation/generation and isolated migration status | Passed |
| Empty-baseline apply / injected atomic-DDL failure | Passed, with historical replay limitation disclosed |
| Old-client read compatibility, preservation, whitespace | Passed |

New tests cover normalized equivalent/different requests, cross-tenant keys/references, same-key and conflicting-key worker races, committed-result loss/replay, independent Node-process restart, SIGTERM interruption before commit, SQLSTATE40001/40P01 injection, lock contention, receipt update/delete/truncate rejection, FK scope, whole-command rollback, weekly/biweekly/monthly skip, DST spring/fall, local midnight in Asia/Kolkata, same-group/different-instructor saved overlap, adjacency, concurrent one-time/recurring creation, assignment transitions/concurrency, far-future assignment date, version-boundary rollback, future pause cancellation and unresolved instructor context. No original write test.

Existing materialization/calculator regressions add leap/month/year/version/cancellation/identity/DST coverage. Actual serializable anomalies/deadlock cycles, a new authenticated HTTP command transport and large-tenant load tests are not claimed. No full historical221-test PostgreSQL or entire Playwright suite claim.

Corrections retained transparently:

- Fixed version-transition test input to respect the existing closed-version boundary; did not weaken conflict assertion.
- Existing DST validation fixture uses distinct groups for the two overlapping fold cases, retaining both exact UTC assertions under the newly required group-overlap policy.
- Legacy recurring-conflict fixture now has a real structured version and cleans up that synthetic version. Enabled-path assertions check409 and the structured identity; flag-off legacy behavior remains asserted.
- Fixed a genuine HTTP serializer defect dropping conflict details.
- Restored existing filter tests after an accidental isolated-copy replacement; all original assertions remain plus two new cases.
- Fixed wrapper race translation so existing materialization uniqueness retry is preserved; the original retry test passes unchanged.
- First web build stopped on Next's security-upgrade advisory; unmodified repeat passed. No upgrade/lockfile change or security-remediation claim. The advisory remains a deployment-review blocker.

## Historical/original preservation

Branch main, HEAD **1efc0ce2104715bbabc231d9a28b2e3ce7903e09** unchanged. The two pre-existing untracked Stage8B.2C reports remain intact. Source was implemented/tested in the separate workspace, then only the reviewed16 source/schema/migration files transferred; no node_modules, generated client, private configuration, log or backup copied into the repository.

SELECT-only original identity: activityos.public, PostgreSQL17.11, cluster7703460644745400354, Demo Dance Academy e0fbc43b-b467-4927-9b94-eaf4f8150195 / America/Los_Angeles.

Final before/after complete-value comparisons preserve all28 datasets and21 migration-history rows;19 original successful SQL checksums and47 enabled triggers unchanged. Original has **no receipt table** and the draft migration remains unapplied there. Sessions32/history36/enrollments42, all policies/attendance/absences/ledger/bookings and assignments unchanged. All copied original records in migrated isolation also match exactly.

All **3,131 protected client/build/archive files** and **23 original dump archives** match captured hashes. Original web **30411:3000**, API **60691:4000**, start identities/cwds/health unchanged; watcher **12355 paused T**. No original migration, business write, seed/reset, client generation/replacement, service restart, backup overwrite, staging/commit/push or public deployment. Inspection snapshots/digests and isolated fixtures/roles/databases remain retained outside Git; isolated listeners stopped after testing.

## Files delivered

- `prisma/schema.prisma`
- `prisma/migrations/20261116140000_recurring_schedule_command_receipts/migration.sql`
- `apps/api/src/class-groups/recurring-schedule-creation.service.ts`
- `apps/api/src/class-groups/scheduling-safety.service.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/class-groups/class-groups.service.ts`
- `apps/api/src/class-groups/recurring-schedule-versions.service.ts`
- `apps/api/src/class-groups/class-group-instructor-assignments.service.ts`
- `apps/api/src/class-groups/recurring-schedule-pauses.service.ts`
- `apps/api/src/class-sessions/class-sessions.service.ts`
- `apps/api/src/instructors/instructors.service.ts`
- `apps/api/src/common/http-exception.filter.ts` and its existing test file
- `apps/api/test/class-sessions-api.e2e-spec.ts`
- `apps/api/test/recurring-scheduling-safety.e2e-spec.ts`
- `apps/api/test/fixtures/recurring-create-worker.cjs`
- This report, migration/cutover plan and unresolved-blockers report.

Per-file source SHA-256 values and migration hash are retained in `delivered-source-manifest.json`; test logs, database identity proofs, role proof, migration tests, old-client compatibility and preservation digests remain in evidence.

**Final: isolated foundation implemented and verified; original cutover/feature activation NO-GO pending explicit blockers and separate authorization.** No subsequent stage or recurring UI implementation begun.
