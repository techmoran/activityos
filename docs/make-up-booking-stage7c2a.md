# Stage 7C.2A — Cross-writer concurrency and HTTP conflict hardening

Implemented in the repository and isolated PostgreSQL 17.11 databases only.
No booking/cancellation endpoints, booking UI, migrations or client cutover were added.
The pending Stage 7C.1 migration is unchanged:
`2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb`.

## Changed files for this milestone

- apps/api/src/common/organization-row-lock.ts — shared scoped organization lock.
- apps/api/src/enrollments/enrollments.service.ts — organization-first create,
  transfer and deactivation; normalized UUID group ordering; duplicate-active conflicts.
- apps/api/src/common/database-conflict.ts — narrow Prisma/PostgreSQL translation.
- apps/api/src/common/http-exception.filter.ts — apply translation, log unknown errors.
- apps/api/src/class-sessions/class-sessions.service.ts — booking-aware cancellation
  precheck under existing locks, with an unmigrated Stage 7B schema gate.
- apps/api/test/enrollments.e2e-spec.ts — two duplicate-resource assertions now require
  409 plus stable reason code; eligibility, history, rollback and capacity assertions remain.
- apps/api/src/common/database-conflict.spec.ts — mapping/privacy/unknown-error tests.
- apps/api/src/common/http-exception.filter.spec.ts — HTTP boundary, 403 and observable 500.
- apps/api/test/booking-cross-writer.e2e-spec.ts — explicit barriers, actual API paths,
  real database error surfaces and isolated capacity measurements.
- docs/make-up-booking-stage7c2a.md — this report.

All pre-existing Stage 7C.1 source, schema, migration, frontend and documentation changes
remain intact. No historical migration was edited. No schema changes were necessary.

## Lock-order matrix

| Writer | Before | After |
|---|---|---|
| Enrollment create | student → group → implicit organization FK lock | organization → student → group → INSERT/FK checks |
| Enrollment transfer | student → sorted groups → implicit organization FK lock | organization → student → normalized UUID-sorted groups → INSERT/FK checks |
| Enrollment deactivation | group | organization → student → group |
| Booking confirm/cancel | organization → student → sorted group advisory/row locks → sorted session rows → credit → booking | unchanged |
| Capacity-only group edit | group row | unchanged; shared group row serializes occupancy validation |
| Instructor-changing group edit | organization → group advisory/row → instructor | unchanged |
| Session create/edit/cancel/reschedule/materialization/generation | organization → group advisory/row → session/instructor locks as applicable | unchanged; cancellation adds a read-only booking check |
| Credit issue | organization → student → group → session/source → ledger | unchanged |
| Credit expire/revoke | organization → student → credit | unchanged |
| Student status update | student | unchanged; no later organization/group acquisition |
| Instructor compatibility-mirror synchronization | sorted group rows → instructor-FK checks | unchanged; not an occupancy-increasing writer |

Organization FOR UPDATE conflicts with the organization KEY SHARE taken by an
INSERT FK check. Enrollment creation/transfer now own that lock before acquiring
student/group rows, removing the audited reverse dependency. Group and student
FK checks refer to rows already held by that transaction. Capacity-only updates do
not change FK keys or subsequently request the organization lock, so they can share
the group-row protocol without taking the organization lock first. Future writers
must retain this property. Database triggers remain final capacity enforcement.

No external calls occur while locks are held. No automatic retries were introduced.
A retryable failure rolls back; callers can retry safely according to each command's
existing duplicate/idempotency semantics. Arbitrary privileged SQL that bypasses
this protocol or disables triggers is outside the application guarantee.

## Stable HTTP mappings

| Failure | HTTP | reasonCode |
|---|---|---|
| Known occurrence-capacity/availability trigger | 409 | OCCURRENCE_CAPACITY_CONFLICT |
| Existing cancellation API with confirmed root/replacement bookings | 409 | SESSION_HAS_BOOKINGS |
| Already-active enrollment or transfer destination | 409 | ENROLLMENT_ALREADY_ACTIVE |
| Known booking unique index / consumed reversal | 409 | BOOKING_UNIQUE_CONFLICT |
| Known organization/command-key uniqueness | 409 | IDEMPOTENCY_CONFLICT |
| Known credit-key uniqueness | 409 | CREDIT_OPERATION_CONFLICT |
| Known consumed/terminal or reversed ledger transition | 409 | CREDIT_STATE_CONFLICT |
| P2034 or raw 40P01/40001/55P03/57014 | 409 | RETRYABLE_CONCURRENCY_CONFLICT |
| P2003 or raw 23503 | 400 | INVALID_REFERENCE |
| Existing prevalidated cross-tenant student/group/session lookup | 404 | NOT_FOUND (no disclosure) |
| Existing invalid input / eligibility / regular-group validation | 400 | existing validation envelope |
| Authorization failure | 403 | unchanged existing behavior |
| Unknown Prisma/database/application error | 500 | INTERNAL_ERROR; logged server-side |

P2010/23505 sometimes supplies only `Key (columns)=(values) already exists`, not the
constraint name. Only explicit known names or exact known key-column sets are mapped.
Other P2002/P2010/P2028 failures remain unknown; there is no blanket Prisma-to-409
conversion. Known model-query CHECK surfaces (P2004 or Prisma unknown-request errors)
are matched only against specific migration trigger messages. Database text, values,
constraint names, SQL and stack traces are never returned by this mapper.

The intentional enrollment contract adjustment is duplicate-active 400 → 409; existing
field messages remain and a reason code is added. No authorization changes occurred.

## Deterministic tests and service regressions

The new 20-case suite uses interactive-transaction barriers immediately after actual
organization/group/subject locks. It observes the waiting backend via pg_blocking_pids
before releasing the first writer. Polling is bounded and yields the event loop;
there are no sleeps used to manufacture ordering. Timeouts fail stuck tests rather
than conceal races. Both writer directions are exercised for enrollment creation,
transfer, deactivation, capacity edit, reschedule and cancellation. Rejections are
checked not to be deadlock/serialization/timeout failures. Other cases cover final
seat competition, same-credit idempotency, cross-organization progress, exact partial
unique error mapping, a real lock-timeout HTTP response, tenant/duplicate validation
and capacity plans. Uppercase UUIDs are tested without changing canonical ordering.

Real controllers/services are exercised through a Nest test application. Booking
operations use the existing foundation domain transaction functions; no temporary
production route is introduced. The session reschedule API preserves root identity,
links the current replacement, writes its existing two history records, and retains
booking capacity. Cancelling either a booked current root or its replacement returns
409 without session/history/ledger writes. Ordinary unbooked cancellation still works.

Test instrumentation lives only in the test file. No attendance submission, absence
eligibility or credit accounting behavior was changed. Unknown injected failures in
existing regression tests deliberately remain logged HTTP 500s and roll back.

## Isolated databases and test execution

New database clones inherited already-applied Stage 7C.1 schema; no migration command
was executed in this task. Original activityos and recovery databases were not used
for writes. Dedicated names:

- activityos_stage7b1_test_stage7b2_stage7b3_c1_2a_111011
- activityos_stage7a_test_c1_2a_111011
- activityos_stage6b_test_c2a_111011

The C1 generated client remains outside the repository and is selected only by the
isolated Jest module mapper. Every new write suite validates its expected database
name/prefix, connection URL and PostgreSQL version before fixtures. Older enrollment
and session suites are invoked only through the same isolated external runner.
Committed immutable test audit fixtures are retained, not forcibly cleaned.

| Verification | Result |
|---|---|
| Credit/booking/cross-writer/enrollment/session PostgreSQL suites | 151 passed, seven suites |
| Stage 7A absence PostgreSQL suite | 24 passed |
| Attendance workspace PostgreSQL suite | 12 passed |
| API units | 157 passed, 18 suites |
| Web units | 151 passed, 16 files |
| Cross-writer repeat runs | 20/20 twice after initial successful runs |
| Prisma validation | passed |
| API TypeScript lint and external-output production build | passed |
| Web ESLint, explicit nonincremental TypeScript check, production build | passed |
| Git diff whitespace check | passed |

Total distinct verified cases: 495. The final normalization change was additionally
checked against the 31 enrollment/cross-writer cases. Prior assertions were retained;
only the two duplicate-resource response expectations changed to the approved 409.

## Capacity performance baseline

EXPLAIN ANALYZE/BUFFERS JSON is retained in capacity-plans.json outside the repository.
Synthetic history grows from 0 to 25 to 100 distinct root sessions/bookings in one
group. The clock advances past their end, leaving retained confirmed historical
bookings, as the audited scan does. Each plan runs on the isolated database; the
UPDATE is a same-value capacity update with deferred constraints made immediate so
its trigger time is included. These measurements are warm-cache local samples, not
a throughput guarantee or concurrent load test.

| Historical booking roots | Seat function ms | Root scan ms | Capacity UPDATE ms | Trigger ms |
|---:|---:|---:|---:|---:|
| 0 | 0.223 | 0.014 | 0.215 | 0.183 |
| 25 | 0.148 | 0.026 | 1.072 | 1.037 |
| 100 | 0.164 | 0.057 | 3.573 | 3.538 |

The root lookup uses the existing organization/root/status index with Unique;
capacity trigger cost increases with retained roots. No index or migration change
was justified at this scale. Larger histories and sustained concurrent load remain
a later performance concern; no production scalability claim is made.

## Original preservation and runtime

Evidence location:
`/Users/rrishiraj/ActivityOS-backups/stage7c2a-20261111T023923Z`.

Original-before/original-after snapshots, manifests and full schema inventories match;
the before manifest also exactly matches the Stage 7C.1 preservation baseline.
All 21 application datasets (including 32 sessions, 36 history records and 42
enrollments) retain every ID and complete canonical row value. All 15 applied
checksums match and Stage 7C.1 remains the sole pending migration. All 21 protection
triggers are enabled with unchanged definitions. Default generated Stage 7B client
file hashes match, and all 15 existing .dump archives retain their SHA-256 hashes.
No original record, migration history or schema object was changed.

Original serving API child PID **34259** remains on 127.0.0.1:4000, with health 200.
To honor the explicit no-restart requirement, only its Nest watch parent PID **12355**
was suspended before editing source. The serving child was never stopped/restarted;
API builds were directed outside dist. **The watcher is intentionally still paused.**
Resuming it may rebuild/restart the child and is a separate runtime action, not
performed here. The original API therefore retains its pre-task in-memory code and
Stage 7B client; the new code was validated on isolated application instances.

## Completion boundary

GO for isolated Stage 7C.2B booking API development: the audited lock-order,
expected-conflict mapping and cross-writer regression gaps are addressed.

NO-GO for original-database deployment under this task: separate authorization,
fresh verified backup/restore and coordinated schema/client/runtime cutover remain
required. The watcher pause must be handled explicitly as part of an authorized
runtime action. No original migration, client generation, API restart, booking API,
booking UI, commit, push or Stage 7C.2B implementation occurred.
