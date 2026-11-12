# Stage 7C.1 — Make-up booking foundation

> Current continuation: Stage 7C.3 cancellation APIs are implemented and tested only in isolated
> environments; see the Stage 7C.3 sections below. Earlier sections retain the Stage
> 7C.1 milestone scope. Original database deployment remains unauthorized.

Implemented in the repository and isolated PostgreSQL 17.11 databases only.
**Not deployed to activityos.public.** No booking/cancellation HTTP APIs, booking UI,
attendance roster changes or attendance submission changes are included.

## Approved design and compatibility

The earlier design gate identified that Stage 7B assumes every non-ISSUE posting is
terminal and a grant without a terminal must retain quantity one. The user approved
an additive migration extending those validators and the corresponding readers.
No previously applied migration is edited. Historical ISSUE/EXPIRE/REVOKE rows retain
their values and shape; new ledger references are nullable for legacy compatibility.

ClassGroupMakeUpCompatibility is an explicit organization-scoped directed pair,
including an explicit A-to-A pair for same-group booking. Its identity and direction
are immutable; disabling it blocks new bookings without changing historical evidence.
MakeUpBooking links the exact credit/student/source group, compatibility and persisted
destination session. MakeUpBookingEvent is an append-only command receipt and audit
trail. Composite foreign keys enforce tenant, student, credit, group and event scope.
Database triggers reject updates/deletes/truncates of immutable history.

Recurring identity uses the persisted root's schedule/sourceOccurrenceDate, independent
of edited sessionDate. One-time sessions use their immutable root ID. Reschedule
replacements follow that root; booking a superseded session is rejected. Unknown
legacy recurring source dates are rejected rather than inferred. Root identity is
protected once referenced. The current replacement carries the authoritative start
used for cancellation eligibility. Existing confirmed bookings follow replacements;
plain session cancellation is rejected while bookings remain confirmed.

## Transactions and locking

Foundation functions in make-up-booking.domain.ts require one caller-supplied
interactive transaction and trusted organization context; they have no controllers.
They acquire organization, student, sorted source/destination groups (existing
advisory locks plus row locks), sorted root/current/requested sessions, credit, then
booking. They re-read under these locks. Organization-first locking serializes booking
commands within one tenant; this favors correctness over maximum throughput.

Enrollment writers and capacity edits already coordinate on the class-group row.
New deferred capacity triggers also check enrollment writes, capacity edits, session
changes and booking transitions against affected persisted booked occurrences.
Capacity is the distinct union of students whose historical enrollment interval
contains the occurrence start and confirmed booking students. Absences release no
regular seat. No fake enrollment is inserted. Capacity enforcement applies to
not-yet-ended occurrences; historical attendance/rosters are not rewritten.
Future writers must retain the shared group lock protocol and consistent order.
Arbitrary SQL that disables triggers, privileged schema changes, or reverse-order
external transactions are outside this protocol; deadlock victims must roll back,
never partially commit. There is no API retry policy in this foundation milestone.

Session, event and ledger changes are atomic. Deferred validators enforce exactly
one confirmation/consumption and the correct cancellation/reversal, including atomic
RESTORE+EXPIRE. Partial unique indexes prevent active credit reuse and duplicate
student/root bookings. Commands bind organization-scoped idempotency keys to payload
fingerprints; replay returns the original immutable receipt even after later changes.

## Approved implementation state machine (before migration SQL)

FORFEIT is an explicit sixth ledger type. It closes an outstanding consumption and
records permanent loss of the already consumed unit; its accounting delta is zero,
not another debit. It is not an EXPIRE or REVOKE. All ledger quantities remain one.

| Before | Command / condition | Immutable entries | After / raw quantity |
|---|---|---|---|
| No grant | Valid legacy issuance | ISSUE +1 | Available / 1 |
| Available, unexpired | Confirm compatible persisted destination | CONSUME -1 | Outstanding consumption / 0 |
| Outstanding | Student cancellation >=24 elapsed hours before current destination start, before expiry | RESTORE +1 referencing CONSUME | Available / 1 |
| Outstanding | Provider cancellation before expiry, any cutoff | RESTORE +1 referencing CONSUME | Available / 1 |
| Outstanding | Eligible student/provider cancellation at or after expiry | RESTORE +1 and EXPIRE -1, same cancellation event/transaction | Expired / 0 |
| Outstanding | Student cancellation <24 hours before start | FORFEIT 0 referencing CONSUME | Forfeited terminal / 0 |
| Available | Database command time >= original expiresAt | EXPIRE -1 | Expired terminal / 0 |
| Available | Revoke before expiry | REVOKE -1 | Revoked terminal / 0 |
| Outstanding | Original expiry passes | No posting or booking transition | Confirmed booking remains valid; availability 0 |
| Restored and unexpired | Confirm another booking | New linked CONSUME -1 | Outstanding consumption / 0 |
| Any terminal | Further consume/restore/terminal | Rejected | Unchanged |

Exactly one ISSUE, zero/one outstanding CONSUME, and zero/one terminal disposition
(EXPIRE/REVOKE/FORFEIT). Each RESTORE or FORFEIT must reference one matching CONSUME;
a partial unique index prevents reversing it twice or both ways. The raw sum is
ISSUE + RESTORE - CONSUME - EXPIRE - REVOKE; FORFEIT contributes zero. The legal
balance is 1-outstanding without a terminal, and zero with a terminal. INSERT-time
validation checks transitions under the grant lock; deferred validation ties booking,
event and ledger final state together. Existing ISSUE/EXPIRE/REVOKE histories remain
valid without updates or backfill. The original partial unique indexes are retained.

Booking events provide an organization-scoped command receipt. Ledger entry UUID
keys are deterministic subcommands of that receipt, needed because RESTORE+EXPIRE
has two immutable entries while the existing ledger key remains unique per organization.
Their fingerprints bind operation, tenant, booking, credit and reason. No mutable
balance, reservation hold, fake enrollment, booking endpoint or cancellation endpoint
is introduced. Compatibility is explicit, including an administrator-configured
A-to-A pair for same-group eligibility.

New enum labels are added transactionally, but migration-time expressions compare
transaction types as text so PostgreSQL does not use an uncommitted enum value.
No existing ledger index is dropped and no existing business row is rewritten.

## Attendance boundary

AttendanceRecord still requires its exact historical Enrollment. Make-up attendance
needs a separately reviewed participation-provenance design; no enrollment is fabricated
and no attendance initialization/submission behavior changes here.

## Verification and deployment gate

Evidence is retained outside the repository under:
`/Users/rrishiraj/ActivityOS-backups/stage7c1-foundation-20261111T004235Z`.

The custom Stage 7C Prisma client is generated only there and mapped into isolated
Jest tests. The original Stage 7B generated client is retained byte-for-byte. The
normal API must not receive the custom client before a separately approved migration
and runtime cutover. Original database queries are read-only throughout this task.

Isolated tests retain their audit fixtures rather than disabling append-only triggers.
A fresh regression fixture corrected missing legacy futureRules metadata before
migration; no existing test assertion was weakened. A deliberate SQL error before
COMMIT demonstrated complete rollback of schema, enum, index, function and row changes.
Historical synthetic ISSUE-only, EXPIRE and REVOKE histories were compared across
migration with new nullable columns excluded from the old-column comparison.

Original-database deployment, HTTP booking/cancellation commands, eligibility UX,
attendance integration and Stage 7C.2 remain explicitly out of scope.

## Executed verification results

| Check | Result |
|---|---|
| Stage 7B foundation, issuance, lifecycle + Stage 7C booking PostgreSQL tests | 107/107, four suites; includes 26 booking cases |
| Stage 7A absence PostgreSQL regression | 24/24 |
| API unit tests | 133/133, 16 suites |
| Web unit tests | 151/151, 16 files; includes two new consumed/forfeited display cases |
| Prisma format, validation, isolated custom client generation | Passed |
| API TypeScript lint and production compilation | Passed; compilation output outside repository |
| Web ESLint and production build | Passed |
| SQL migration failure before COMMIT | Complete schema/data rollback verified |
| Existing applied migrations | All 15 checksums match; C1 only pending on original |
| Original protection triggers | All 21 enabled, definitions unchanged |
| Original generated Stage 7B client | Every file hash unchanged |
| Existing recovery backup | SHA-256 unchanged |
| Git whitespace review | No whitespace errors in tracked or new files |

No browser/write acceptance was performed against the original database. There are
no new booking HTTP/UI flows to exercise in this foundation. Isolated databases
and external generated-client/test artifacts are intentionally retained for review.

Final migration SHA-256:
`2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb`.

Original identity remains PostgreSQL 17.11, database activityos, schema public.
Health, absence policy/history, credit history, and bounded student/instructor/group
lookups all returned HTTP 200. The existing watcher restarted its child after source
edits; its default client bytes and connection remained unchanged. No manual API
client cutover was performed. Existing historical migration SQL was not modified.

### Original protected datasets

Every primary-key inventory and complete canonical row value matched. The following
hashes apply to both before and after snapshots. Canonical JSON uses UTC PostgreSQL
JSON row serialization; rows ordered by id; Python sorted object keys, UTF-8,
ensure_ascii=False, compact separators, explicit JSON nulls, and trailing newline.
SHA-256 covers exact file bytes. Schema inventory is also compared in full.

| Dataset | Before / after rows | SHA-256 (unchanged) |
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

The complete evidence includes original-before/original-after manifests and row
snapshots, schema inventories, historical isolated-row comparisons, the successful
all-credit-final.log and stage7a-tests.log, web-unit-final.log, build/lint logs,
rollback-v2-before/after, and final-preservation.json. Snapshot files contain business
data and remain outside the repository; they contain no connection credentials.

### Remaining deployment considerations

The pending migration intentionally replaces the Stage 7B ledger validators and
availability function while retaining prior indexes and immutable data. Applying it
requires separately authorized backup/restore verification and coordinated Prisma
client deployment. The retained Stage 7B client must not be used to deserialize new
CONSUME/RESTORE/FORFEIT rows after that cutover. Existing reader SQL is compatible
with the unmigrated Stage 7B enum by comparing enum values as text.

Booking state and audit histories cannot be deleted for fixture cleanup. Tests use
fresh isolated databases and retain committed history. Enrollment/session writers
must continue respecting group locking; privileged direct writes that disable
constraints/triggers are not protected. Organization-wide booking serialization
may need performance review before large-scale rollout.

## Stage 7C.2B — Eligibility, confirmation and booking reads

### API contract

All routes use `/api/v1`. Organization comes from the existing server-side
DemoOrganizationService context; no organization or actor authority is accepted
from a request. UUIDs, dates, pagination, status and unknown fields are validated
by the existing global whitelist/forbid policy and new DTOs.

| Route | Request | Response |
|---|---|---|
| GET /make-up-bookings/eligible-sessions | required studentId, creditId; optional fromDate, toDate, page, pageSize, sortOrder | data: eligible session items; pagination; eligibility metadata |
| POST /make-up-bookings | studentId, creditId, destinationSessionId, idempotencyKey | data: booking, confirmationEvent, duplicate |
| GET /make-up-bookings | optional studentId, destinationSessionId, classGroupId, status, page, pageSize, sortOrder | data: bounded booking summaries; pagination; asOf |
| GET /make-up-bookings/:bookingId | UUID path | data: booking detail, immutable events and linked ledger references |

Page defaults to 1; pageSize defaults to 25 and accepts only 10, 25, 50. Invalid
bounds/sorting are 400. Out-of-range pages clamp to the last valid page; empty
results use page 1, totalPages 0. Eligibility sorts by UTC startsAt then unique
session ID; booking lists sort by confirmedAt then unique booking ID, with the
selected direction applied consistently. Filtering is database-side before paging.

Eligible items contain:

- session: persisted id, class group id/name, instructor snapshot id/name, local
  sessionDate/startTime/endTime/timeZone, UTC startsAt/endsAt and status.
- occurrence: canonical rootSessionId and nullable recurringScheduleId/sourceOccurrenceDate.
- compatibilityId, and capacity: limit, occupied and remaining.

Eligibility metadata includes trusted student/credit IDs, database asOf, original
credit expiry, the reporting date bounds, advisory=true and persistedOnly=true.
Without dates, discovery starts on the organization's current local date and ends
55 dates later. Filters apply to the persisted session's local sessionDate; each
item exposes its saved timezone. Explicit ranges are inclusive and limited to 56
calendar days. This does not reinterpret saved times or change calendar semantics.

Booking summaries/details expose identity/status/confirmedAt, student, source credit
and original expiry, destination class group, canonical occurrence, both the
original confirmedSession and currentSession, plus read-only cancellation metadata.
Detail adds events (id/type/time/reason/evidence) and ledger references
(id/type/quantity/time/event/consumption/reason). Internal command fingerprints,
idempotency keys and client-supplied actors are not exposed or accepted.
Destination-session filtering matches either the original confirmed session or
its current reschedule replacement. Status accepts CONFIRMED, CANCELLED_RESTORED,
CANCELLED_FORFEITED or PROVIDER_CANCELLED.

### Eligibility implementation and read-only guarantee

Reads run in explicit PostgreSQL READ ONLY, REPEATABLE READ transactions. They
never invoke class-group listing/mirror synchronization, occurrence generation,
materialization, attendance initialization or mutable balance logic. Organization
lookup is itself an existing read-only query. A consistent snapshot is used for
count and bounded list queries.

Student and credit must belong to the organization and each other; the student
must be active and the grant currently available under the existing SQL ledger
availability function, including the exact original expiry boundary. Invalid or
inaccessible ownership returns 404; inactive/unavailable state returns 409.

A parameterized, materialized candidate/evaluation CTE joins saved sessions, active
groups, instructor snapshots and enabled directional compatibility. It rejects
cancelled/completed/past or superseded sessions, unknown recurring source dates,
historical regular-roster membership and existing active root bookings. Remaining
capacity uses the Stage 7C.1 make_up_occupied_seats function (distinct historical
regular students plus confirmed bookings). No new capacity formula is introduced.

Count/list queries remain bounded by dates and pagination and use set-based joins
rather than an application request per session. Canonical chain/occupancy functions
still perform per-candidate database work (chains capped by the foundation); large
ranges/group counts can cost more. There is no large-scale throughput claim.

Only persisted authoritative SCHEDULED sessions are offered. A projected recurring
date is excluded and cannot be booked via this request contract. Saved sessions
remain authoritative; schedule archival does not silently cancel a saved session.
Student cross-occurrence timetable policies are not newly invented here.

### Atomic confirmation and concurrency

The service uses one READ COMMITTED transaction with local UTC, a five-second lock
timeout, a fifteen-second statement timeout and a twenty-second interactive timeout.
It checks the schema gate, then acquires organization before other row locks.

For a new command it verifies scoped student/credit/session references and invokes
the existing subject lock: organization → student → UUID-sorted group advisory/row
locks → sorted root/current/requested session rows → credit. It re-reads student
status, exact database availability, enabled compatibility, authoritative current
session state, canonical identity, regular roster, existing booking and capacity.
It then calls confirmMakeUpBooking in the same transaction. That primitive inserts
the booking, immutable confirmation event and exactly one linked unit CONSUME,
forces deferred constraints and returns the command receipt. Existing database
constraints remain the final authority, including expiry crossing the service precheck.

There is no fake enrollment, attendance write, session creation, credit extension
or mutable balance. Existing Stage 7B balance/detail readers report consumption.
No automatic retries are added. Known concurrency failures return 409; callers may
retry the same idempotency key after an aborted transaction.

### Idempotency

Keys are UUIDs unique within the trusted organization across booking events and
retained indefinitely with immutable audit history. The actor remains null under
the existing development-admin foundation; there is no invented user/actor identity.
Request organizationId and actorId are forbidden fields. Future authentication/RBAC
must define any actor-scoped semantics explicitly.

Under the organization lock, a prior receipt must be CONFIRMED and match student,
credit and original destination session. Its retained compatibility identity is
used to replay the foundation fingerprint even if compatibility was later disabled.
A changed payload or a cancellation-command key is a 409 key-reuse conflict.
Two concurrent same-key calls return the same booking and confirmation event;
different keys cannot double-spend a grant or duplicate an active student/root.
Both original and duplicate successful POSTs return 201 (the existing POST convention).

Replay returns the original immutable confirmation receipt and stable booking ID,
plus the booking's current authoritative state. Thus a later cancelled booking is
shown as cancelled; retry does not silently rebook it. Expiry, inactive-student status,
or compatibility retirement after success do not invalidate that receipt. Failed
transactions retain no receipt, booking/event or CONSUME; the same key can then be
retried successfully. Rescheduling preserves root identity and original request
matching while currentSession follows the replacement.

### Security and HTTP behavior

DevelopmentBookingAdminGuard is stricter than the existing development-only credit
guard: NODE_ENV must be development or test, MAKE_UP_BOOKING_ADMIN_ENABLED must be
exactly true, and the actual socket must be loopback (127.0.0.1, ::1 or mapped IPv4).
Forwarded headers do not confer authority. Default/unknown modes, missing opt-in,
non-loopback traffic and production are denied with 403 and
BOOKING_ADMIN_AUTHORIZATION_REQUIRED. This is deliberately not production authentication.
The established API still binds to 127.0.0.1. No original environment flags were changed.
Reads follow the existing local Provider Admin read convention, not a new public RBAC model.

| Situation | HTTP / stable reason |
|---|---|
| Invalid DTO, pagination, date order/range or client authority fields | 400 / VALIDATION_ERROR |
| Guard denial | 403 / BOOKING_ADMIN_AUTHORIZATION_REQUIRED |
| Missing/inaccessible student, owned credit, session or booking | 404 / NOT_FOUND |
| Inactive student | 409 / STUDENT_INACTIVE |
| Expired, consumed, forfeited, revoked or not-yet-available credit | 409 / CREDIT_UNAVAILABLE |
| Non-current/non-scheduled/past session or inactive destination | 409 / DESTINATION_UNAVAILABLE |
| Missing verified recurring identity | 409 / UNKNOWN_OCCURRENCE_IDENTITY |
| Missing/disabled/reverse-only compatibility | 409 / INCOMPATIBLE_CLASS |
| Existing regular seat | 409 / REGULAR_ROSTER_CONFLICT |
| Existing active student/root booking | 409 / DUPLICATE_ACTIVE_BOOKING |
| Full occurrence | 409 / OCCURRENCE_CAPACITY_CONFLICT |
| Reused key with a different request | 409 / IDEMPOTENCY_KEY_REUSED |
| Known database uniqueness/credit-state/concurrency failures | existing Stage 7C.2A narrow 409 mappings |
| Missing approved booking foundation | 503 / BOOKING_FOUNDATION_PENDING |
| Unknown application/Prisma failure | observable, sanitized 500 / INTERNAL_ERROR |

The only shared error-mapper addition recognizes the exact foundation trigger
message for expiry crossing confirmation; unknown database errors still remain 500.
No SQL, stack traces, raw uniqueness values or other-tenant details are returned.
Schema gating was verified against an actual isolated database without Stage 7C.1,
not against the original database and not by applying/removing a migration.

### Files changed in Stage 7C.2B

New: make-up-booking.dto.ts, make-up-bookings.controller.ts,
make-up-bookings.service.ts, development-booking-admin.guard.ts,
development-booking-admin.guard.spec.ts under apps/api/src/bookings;
apps/api/test/make-up-booking-api.e2e-spec.ts.

Updated: apps/api/src/app.module.ts (registration),
apps/api/src/common/database-conflict.ts (known expiry conflict),
apps/api/src/bookings/make-up-booking.domain.ts (caller-boundary comment only),
and this document. Prior Stage 7C.1/7C.2A work is retained.

### Verification and remaining milestones

Evidence is retained outside the repository at
`/Users/rrishiraj/ActivityOS-backups/stage7c2b-20261111T032058Z`.
Fresh isolated database clones inherit the already-tested foundation; no migration
was applied anywhere in this task. The default Prisma client is never regenerated;
Jest selects the external isolated Stage 7C client through its module mapper.

The 36 new HTTP/integration cases cover discovery, bounded pagination, directional
and explicit same-group compatibility, all unavailable credit states, ownership,
tenant isolation, persisted-only and legacy identity rules, regular roster/history,
capacity and last-seat competition, same-credit and same-key concurrency, key reuse
and retention after cancellation/expiry/retirement, injected post-CONSUME rollback
and same-key retry, audit immutability, read-only snapshots, exact cancellation-cutoff
metadata, recurring and one-time rescheduling, production guard, request rejection,
credit-reader consumption and real pre-C1 schema gating. Concurrency uses observed
PostgreSQL lock waits and explicit barriers, not sleeps. Eight guard unit cases also
cover non-loopback sockets, spoofed headers, default modes and explicit opt-in.

No cancellation API, attendance integration, booking UI or Parent Portal is implemented.
Stage 7C.3 cancellation commands and their API acceptance remain for separate approval.
Stage 7C.4 still needs an explicit regular-enrollment versus make-up participation
model and roster/audit integration; Enrollment links are not made nullable here.
Provider Admin booking UX and final deployment/security acceptance remain work through
Stage 7C.5–7C.6, subject to their separate approved scope. Projected destination
materialization, if wanted, also requires a separate design and authorization.

### Executed Stage 7C.2B results and preservation

| Verification | Result |
|---|---|
| Foundation/credit/new booking API/enrollment/session PostgreSQL suites | 167/167, seven suites |
| Stage 7C.2A cross-writer PostgreSQL suite | 20/20 |
| Stage 7A absence PostgreSQL suite | 24/24 |
| Attendance workspace PostgreSQL suite | 12/12 |
| API units | 165/165, 19 suites |
| Web units | 151/151, 16 files |
| Total distinct cases | 539 passed |
| Focused new booking API repeat (after rollback/retry assertion) | 36/36 |
| Prisma validation; API/web TypeScript and lint | Passed |
| API external-output build; web production build | Passed |
| Tracked and untracked whitespace checks | Passed |

Injected unknown failures intentionally remain logged server errors and HTTP 500s;
there are no unexpected failing tests. HTTP tests use real isolated PostgreSQL and
Nest controllers/services, not production mock records. No browser/UI workflow is
claimed or introduced in this API-only milestone.

Fresh isolated databases used:

- activityos_stage7b1_test_stage7b2_stage7b3_c1_2b_111011
- activityos_stage7b1_test_stage7b2_stage7b3_c1_2a_2b_111011
- activityos_stage7a_test_c2b_111011
- activityos_stage6b_test_c2b_111011
- activityos_c2b_schema_gate_111011 (pre-C1 schema, for migration-gate verification)

Original PostgreSQL remains 17.11, activityos.public. All 21 datasets, every ID and
complete canonical row value/hash match both task-before and the retained Stage
7C.2A/7C.1 preservation chain. Original schema/functions/indexes/constraints match.
All 15 applied migration checksums match; Stage 7C.1 is still the only pending
migration with the approved SHA-256 above. All 21 protection triggers remain enabled.
All default Stage 7B Prisma-client files and all 15 existing dump archives retain
their hashes. The complete original snapshots, manifests and schema inventory are
outside the repository; final-preservation.json records comparison results.

API child PID 34259 remains healthy on 127.0.0.1:4000 with HTTP 200. Nest watcher
parent PID 12355 remains paused. Neither process was stopped, restarted or resumed
in this task; no original flags/credentials/client were changed. Builds target an
external API output directory. The newly implemented routes were verified only on
isolated Nest instances; the original child deliberately still serves pre-task code.

GO for Stage 7C.3 development in isolation, pending its separate authorization.
NO-GO for original deployment in this task: a fresh verified backup, explicit
migration approval, coordinated Prisma-client/API cutover and an explicit plan for
the paused watcher are still required. Public production mutations remain blocked
until real authentication/RBAC exists. No correctness blocker remains from the
executed API tests; projected-session materialization, attendance participation,
booking/cancellation UI and production authorization remain deliberate limitations.

No commit, push, original migration, original-record write, cancellation API,
booking UI or Stage 7C.3 implementation occurred.

## Stage 7C.3 — cancellation design (recorded before implementation)

| Confirmed booking command | Notice / expiry | Booking state | Ledger |
|---|---|---|---|
| Administrator records STUDENT_REQUEST | >=24 elapsed hours, unexpired | CANCELLED_RESTORED | RESTORE |
| Administrator records STUDENT_REQUEST | >=24 elapsed hours, expired including exact boundary | CANCELLED_RESTORED | RESTORE + EXPIRE atomically |
| Administrator records STUDENT_REQUEST | <24 elapsed hours | CANCELLED_FORFEITED | FORFEIT, zero extra debit |
| Trusted provider class-session cancellation | any notice, unexpired | PROVIDER_CANCELLED | RESTORE |
| Trusted provider class-session cancellation | any notice, expired including exact boundary | PROVIDER_CANCELLED | RESTORE + EXPIRE atomically |
| Matching idempotent retry | any later state/time | unchanged | no new entry |
| New cancellation after completed/submitted attendance | prohibited | unchanged | none |

The individual API accepts cancellationReason, cancellationSource and idempotencyKey;
client-selected PROVIDER is denied. Only the existing class-session provider action,
with a server-derived local-admin capability, can initiate provider refunds. Each
booking retains the foundation's single captured database command timestamp shared
by its event/reversal/expiry entries. A multi-booking provider transaction may have
slightly different per-booking timestamps; no clock override or migration is introduced.

### Stage 7C.3 implemented contracts

`POST /api/v1/make-up-bookings/:bookingId/cancel` is guarded by the existing
loopback-only, explicitly enabled development admin boundary. Body:

```json
{
  "cancellationReason": "Family requested cancellation",
  "cancellationSource": "STUDENT_REQUEST",
  "idempotencyKey": "00000000-0000-4000-a000-000000000001"
}
```

Reason is trimmed, required, and 1–1000 characters. Source is validated against
STUDENT_REQUEST/PROVIDER, but **client-selected PROVIDER always returns 403** with
PROVIDER_SESSION_ACTION_REQUIRED. It cannot bypass the notice policy, even on an
otherwise authorized local admin request. Organization and actor fields are forbidden.
No Parent Portal route or client-asserted role is introduced.

Success/replay returns 201 with data.booking (current authoritative representation),
cancellationEvent (original immutable id/type/time), cancellationOutcome, and duplicate.
The outcome reports restored/forfeited/expiredOnRestore and availableQuantityReturned
**at cancellation**, not a promise of current available balance after later spending.
Existing credit balance/detail endpoints remain authoritative for current availability.
Retry returns the same cancellation receipt/outcome without repeating ledger writes,
even if the restored grant has since been spent. Different reason, booking or command
semantics under the same booking-event key return 409. A different key on an already
cancelled booking returns 409 BOOKING_ALREADY_CANCELLED.

### Trusted provider session cancellation

The existing `POST /api/v1/class-sessions/:id/cancel` remains the provider action.
Its body keeps reason (trimmed, 1–500 characters) and supports optional UUID
idempotencyKey. The controller derives provider capability from the actual socket,
server NODE_ENV and MAKE_UP_BOOKING_ADMIN_ENABLED; it never takes it from JSON or
forwarded headers. All session cancellation is denied in production pending proper
RBAC. Without enabled local administration a booked session returns 403; regular
unbooked development cancellation retains its previous workflow.

With the booking foundation present and trusted capability, the server records a
provider command receipt even for zero active bookings. If a key is omitted, a
stable server key is derived from organization/session/reason. Explicitly keyed
provider cancellation requires the booking foundation (503 if absent); legacy
unkeyed cancellation remains compatible with a pre-C1 database.

After organization locking, the coordinator gathers all active bookings for the
canonical root. It locks **all** affected students in UUID order, all source/destination
group advisory/row locks in UUID order, root/current/requested/confirmed sessions in
UUID order, all credits in UUID order, and booking rows in UUID order. This batch
prelock avoids acquiring another student's row after a group/credit lock. The old
organization/group/session protection remains in place. Current session state and
attendance restrictions are checked before any refund.

Each active booking is then cancelled with the server literal PROVIDER and a
per-booking key derived from the session master command. RESTORE and, where expired,
EXPIRE use its original expiry and the same cancellation-event timestamp. Existing
cancelled/forfeited bookings are not reversed retroactively. Source credits may come
from different groups and have different original expirations; each is evaluated
independently without extending lifetime.

Only after every booking succeeds is the session marked CANCELLED and its ordinary
CANCELLED history appended. The history's newValues.makeUpProviderCancellation stores
the session command key, normalized reason, booking IDs and immutable event IDs.
Response keeps the original data session detail and adds makeUpCancellation with the
receipt and duplicate flag. Matching retries read this receipt; changed session or
reason under the same master key is rejected. Master session-command keys are a
separate namespace from booking-event command keys; deterministic child keys retain
the existing organization-wide uniqueness in the booking event/ledger namespace.
Org-first locking serializes supported receipt creation; no new history column/index
or mutable balance is added.

The entire operation uses one interactive READ COMMITTED transaction, bounded by
5-second lock and 15-second statement timeouts and a 20-second transaction timeout.
Any failed item, session update, history insertion or final constraint check rolls
back every booking/event/ledger entry and the session change. No externally visible
state exists with a cancelled session and confirmed make-up bookings.

### Deferred-check orchestration finding

The isolated multi-booking test initially exposed that the foundation primitive
ends with SET CONSTRAINTS ALL IMMEDIATE. The next item's booking UPDATE would then
be checked before its cancellation event existed. The coordinator now issues
SET CONSTRAINTS ALL DEFERRED **before each item**; the unchanged primitive again
forces validation after that item's complete event and ledger postings. This is
normal deferrable-constraint operation, not trigger disabling or validation removal.
All items still share one transaction; forcing checks never commits a partial refund.
No migration change was needed. A focused unit regression fixes the required order,
and an injected failure in the second RESTORE proves complete batch rollback.

### Notice, expiry and attendance boundaries

All accounting decisions use the unchanged foundation's one database-captured command
instant per booking, after subject locks. Its booking/event/RESTORE/FORFEIT/EXPIRE
references share that value. A provider batch is atomic but may have microsecond
variation between bookings' command instants; no production clock override is added.
Exactly 24 elapsed hours is refundable; one microsecond later is forfeited. Exactly
expiresAt counts as expired. At/after expiry, an eligible cancellation appends
RESTORE + EXPIRE together and never exposes committed available quantity. FORFEIT
closes the consumed unit with delta zero, not a second debit or misleading EXPIRE.

New individual cancellation rejects COMPLETED sessions and SUBMITTED destination
attendance with 409. It may release a make-up seat when destination attendance is
DRAFT, without changing any sheet/record/event or the persisted session. Provider
session cancellation retains the stricter existing prohibition on **any** initialized
attendance sheet (DRAFT or SUBMITTED). No correction, roster repair or fake enrollment
is performed.

Read-only booking metadata now includes studentCancellationAllowed and blockedReason.
Student/provider refund flags respect session/attendance restrictions; late student
cancellation can be allowed while nonrefundable. Provider-session refund eligibility
also reflects the existing draft-sheet restriction. Metadata remains explanatory,
not authorization; guards and transaction revalidation are authoritative.

### HTTP/state protections

- 400: invalid UUID/reason/source/key, unknown authority fields, invalid optional key.
- 403: disabled/nonlocal/production mutation or client-selected PROVIDER; unauthorized
  booked-session provider action is also 403.
- 404: missing or inaccessible booking/session, scoped to server organization.
- 409: BOOKING_ALREADY_CANCELLED, IDEMPOTENCY_KEY_REUSED,
  COMPLETED_SESSION_CANCELLATION_FORBIDDEN, ATTENDANCE_SUBMITTED,
  DESTINATION_UNAVAILABLE or SESSION_CANCELLATION_CONFLICT, plus existing narrow
  concurrency/constraint mappings. Existing attendance-sheet conflict messages remain.
- 503: absent approved foundation when the cancellation feature is requested.
- Unknown injected failures remain observable, sanitized 500s and roll back.

No automatic retries or broad Prisma-error conversion is introduced. Session replay
receipts reuse the existing append-only application history path; immutable financial
truth remains in database-protected booking events and ledger rows. Privileged direct
history writes or trigger-disabling SQL are outside the supported application protocol.

### Stage 7C.3 changed files

New:

- apps/api/src/bookings/booking-cancellation.service.ts
- apps/api/src/bookings/booking-cancellation.service.spec.ts
- apps/api/test/booking-cancellation.e2e-spec.ts

Extended:

- apps/api/src/app.module.ts — coordinator registration.
- apps/api/src/bookings/make-up-booking.dto.ts — cancellation DTO.
- apps/api/src/bookings/development-booking-admin.guard.ts — reusable server capability check.
- apps/api/src/bookings/make-up-bookings.controller.ts — guarded cancellation route.
- apps/api/src/bookings/make-up-bookings.service.ts — cancellation transaction/receipt/outcome
  and accurate read-only cancellation restrictions.
- apps/api/src/class-sessions/class-sessions.controller.ts — server-derived provider capability.
- apps/api/src/class-sessions/class-sessions.service.ts — atomic provider integration.
- apps/api/src/class-sessions/dto/cancel-class-session.dto.ts — optional validated key.
- apps/api/test/booking-cross-writer.e2e-spec.ts — unauthorized booked cancellation now
  asserts the stronger 403 boundary instead of the earlier 409 state-only refusal;
  original preservation/concurrency assertions remain. Positive authorized refunds
  are covered by the new cancellation suite, not by weakening those checks.
- docs/make-up-booking-stage7c.md — this design and implementation report.

Existing Stage 7C.1 SQL, schema and ledger primitives remain unchanged. No attendance
schema/record/submission changes, booking UI, Parent Portal or Stage 7C.4 integration
are included. Next: Stage 7C.4 participation/roster/audit design, followed by separately
approved Provider UI and final deployment/security acceptance through Stage 7C.5–7C.6.

### Stage 7C.3 executed verification and preservation

| Verification | Result |
|---|---|
| Credit/foundation/cancellation/enrollment/session PostgreSQL suites | 165 passed, seven suites |
| Stage 7C.2B booking API regression | 36 passed |
| Stage 7C.2A cross-writer regression | 20 passed |
| Stage 7A absence regression | 24 passed |
| Attendance workspace regression | 12 passed |
| API unit tests | 168 passed, 20 suites |
| Web unit tests | 151 passed, 16 files |
| Total distinct cases | 576 passed |
| Final focused cancellation/session API rerun | 47 passed |
| Prisma validation, TypeScript checks, API/web lint | Passed |
| API external-output and web production builds | Passed |
| Tracked/staged/new-file whitespace checks | Passed |

The 34 cancellation cases include both sides of the exact notice/expiry boundaries,
late forfeiture without a second debit, guarded provider refunds, same/different-key
concurrency, cancel versus expire/revoke/rebook/reschedule, provider-session versus
booking races, multiple source groups and mixed expiries, failed second restoration
rollback, completed/submitted restrictions, draft attendance preservation, unchanged
enrollment history, real Stage 7B credit-reader consistency, tenant and production
boundaries, master-key mismatch and server-derived retries. Three focused unit cases
cover schema gating and the per-item deferred-check orchestration. Deliberately injected
unknown failures are logged sanitized 500s; no unexpected test failures remain.

Evidence location:
`/Users/rrishiraj/ActivityOS-backups/stage7c3-20261111T071634Z`.

Fresh isolated clones were used for Stage 7C.3, 7C.2A, 7C.2B, 7A and attendance tests;
the pre-C1 clone remains available for migration gating. Audit fixtures are retained.
No migration was applied to any database in this task, and no original schema or
business record was written. The complete original-before/original-after manifests
and row snapshots compare equal and continue the previously verified preservation
chain. All 21 application datasets retain IDs and complete row values, including
32 sessions, 36 session-history records and 42 enrollments. All 15 applied migration
checksums match; the sole pending migration is still Stage 7C.1 with SHA-256
`2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb`.
All 21 original protection triggers remain enabled with unchanged definitions.
Default Stage 7B Prisma-client file hashes and all 15 existing backup archive hashes
are unchanged. Source/schema/migration changes from earlier stages are preserved;
only the 13 Stage 7C.3 files listed above were intentionally extended/added.

Original PostgreSQL identity remains 17.11, activityos.public. API child PID 34259
still returns health 200 on 127.0.0.1:4000; Nest watcher PID 12355 remains paused.
Neither was stopped, restarted or resumed. No original connection flags/credentials
or generated client were changed. New routes/behaviour were verified only in isolated
Nest instances; the original child deliberately continues serving pre-task code.

GO for isolated Stage 7C.4 development after separate approval. No correctness blocker
remains in the executed scope. Attendance corrections, actual make-up participation,
booking/Parent UI, production authentication and scale/performance acceptance remain
out of scope. Large batch/history performance has not been claimed; master receipt
lookups use existing history JSON under the organization lock.

NO-GO for original database deployment in this task: fresh verified recovery backup,
explicit migration authorization, coordinated Prisma/API cutover and an authorized
plan for the paused watcher are still required. No commit, push, original migration,
original-record write, booking UI or Stage 7C.4 implementation occurred.

## Stage 7C.4 — History-preserving attendance participation

### Approved boundary and invariants

The narrower historical-roster policy is implemented. Existing regular
`AttendanceRecord` rows retain their exact non-null Enrollment ID, unique
organization/session/student key, and scoped historical foreign keys. No saved
record is deleted, recreated or reassigned to another enrollment period. No
attendance or session backfill is included. Existing credit eligibility still
requires the exact regular attendance/enrollment identity; make-up attendance
cannot qualify as a new regular credit source.

The two participant identities returned in `records` are:

- `REGULAR_ENROLLMENT:<enrollmentId>` (existing attendance-record UUID).
- `MAKE_UP_BOOKING:<bookingId>` (new booking-attendance-record UUID).

The organization comes from server context. Regular eligibility uses persisted
session `startsAt` and historical `[enrolledAt, endedAt)` intervals, independently
of current student/enrollment status. New records use the currently eligible
period. A saved draft identity that is no longer eligible produces a sanitized
`HISTORICAL_ROSTER_CONFLICT` HTTP 409 on synchronization, marking or submission.
GET retains the saved record and exposes conflict information; it never repairs
anything. Submitted snapshots do not re-resolve or reinterpret enrollment history.
Manual correction/reconciliation remains a separately designed workflow.

### Additive database foundation

Migration: `20261111120000_make_up_attendance_participation`.
SHA-256: `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30`.

New models/tables:

- `MakeUpAttendanceRecord` / `make_up_attendance_records`: sheet, destination
  session/group, organization, student, exact booking, nullable attendance status,
  active flag and timestamps. No Enrollment ID exists on this new source.
- `MakeUpAttendanceEvent` / `make_up_attendance_events`: append-only initialized,
  marked, corrected, removed and submitted events, with prior/new status.

The booking gets an additive `(id, organization_id, student_id,
 destination_class_group_id)` candidate key. Composite foreign keys enforce the
booking/student/group/tenant identity and the sheet/session/group/tenant identity.
There is one record per sheet/booking and a partial unique active student/session
index. Shared sheet-row locking triggers reject regular/make-up duplicates in both
directions. Source identity and submitted make-up records are immutable; records
cannot be deleted. Event update/delete and post-submission event insertion are
blocked. Submitted rosters also reject new booking insertion. No existing
constraint, index, enum value or audit trigger is weakened or replaced.

The SQL runs in one transaction and performs no backfill or existing-row updates.
It depends on the pending C1 booking foundation. Adding its candidate key and
triggers briefly locks existing booking/attendance tables; plan a separately
approved deployment window. No migration was applied to the original database.
The complete migration was applied successfully on a fresh isolated PostgreSQL
17.11 clone; all pre-existing row snapshots matched immediately before/after.
Prisma validation and external-client generation passed. The original generated
Stage 7B client was never replaced; test/build artifacts remain outside the repo.

### Existing API and workspace integration

The attendance GET, initialize, PATCH and submit routes remain in place. GET uses
one repeatable-read, explicitly read-only transaction. The response adds
`participantType`, `participantKey`, booking identity, `participationCounts`,
`rosterVersion`, `rosterChanged`, `rosterConflicts` and retained inactive make-up
records. Regular records preserve their existing fields; make-up records have
`enrollmentId: null` in the unified response only, not in the historical table.

Initialize is also the explicit draft synchronization operation. It adds missing
eligible sources and marks cancelled booking participation inactive, recording
immutable removal history and retaining its saved mark. It never removes saved
regular records. Cancelled bookings are excluded from the active response even
before synchronization. Submitted initialization remains a no-op/read.

PATCH/submit accept optional `expectedRevision` and SHA-256 `rosterVersion`.
The fingerprint deterministically covers session identity/start instant and sorted
eligible source identities. Revision checks protect saved marks; the roster hash
protects source changes. The current workspace sends both tokens. Booking-linked
writes require both. Legacy regular-only callers may omit them for backward
compatibility; authoritative eligibility/conflict checks still apply, but those
older callers do not gain revision-based mark CAS until upgraded.

Submission revalidates the authoritative roster under lock, rejects stale or
unsynchronized rosters and historical conflicts, requires every active regular
and make-up participant to be marked, and atomically writes submission events and
sheet status/revision. Marking or submission never writes the credit ledger or
creates enrollments. New make-up attendance mutations require the existing
server-derived, explicit local-development booking-admin capability; production
requests are forbidden. No client actor or trusted capability is accepted.

The web coordinator preserves 250ms batched autosave, serialization and newer
local choices. It labels make-up rows, displays regular/make-up totals, exposes an
explicit Synchronize roster action, and blocks conflicts/submission appropriately.
Removed-participant unsaved choices survive refresh; only an explicit provider
Discard removed participant choices action clears those local choices. Saved
attendance/history is not deleted by that action. No booking-management UI was
introduced.

### Cancellation, rescheduling and lock protocol

Supported mutation writers all acquire the organization row first. Attendance
then takes class-group advisory/row, session row, sheet row, and record locks.
Enrollment/booking writers retain student -> sorted groups -> sessions -> credits
-> bookings ordering after that same organization lock. Attendance never acquires
student/credit/booking locks after a session lock, so it adds no reverse lock path.
Organization serialization is intentionally conservative and remains a throughput
limitation. Direct SQL writers bypassing the supported writer protocol cannot be
assumed safe merely because they satisfy structural foreign keys.

Cancellation before submission invalidates the roster token and requires explicit
synchronization; its prior marks/events survive. Submission first causes ordinary
booking cancellation to return 409. Session edits/cancellation/rescheduling retain
the existing attendance-sheet protections. Before sheet initialization, a booking
follows the canonical persisted occurrence's rescheduled leaf; stable booking
participant identity is preserved. No session snapshot is automatically rewritten.
Eligibility reads exclude submitted sessions; new confirmation rejects them under
the same organization lock. Existing receipt retries remain idempotent.

### Reporting compatibility

Existing official counts/rates, group/trend metrics and student regular-history
entries remain regular-enrollment-only under `ENDED_SUBMITTED_NONCANCELLED_V1`.
Responses explicitly label this scope. Summary/student reporting add separate
`makeUpAttendance` counts using the same ended/submitted/noncancelled boundary;
there is no silent combined rate. Attendance workspace counts include active saved
make-up records in a bounded batch query. A dedicated make-up reporting UI and
paginated make-up history detail are deferred to a separately approved milestone;
current per-session attendance already displays both sources.

### Executed verification

| Verification | Final result |
|---|---|
| Focused C4 PostgreSQL/API suite | 27 passed |
| Stage 7B and C1 foundation/credit suites | 107 passed, four suites |
| C3 cancellation, enrollment and session API suites | 58 passed, three suites |
| C2A cross-writer concurrency | 20 passed |
| C2B booking API | 36 passed |
| Stage 7A absence APIs | 24 passed |
| Attendance foundation/workspace | 28 passed, two suites |
| Attendance reporting | 15 passed |
| API unit tests | 168 passed, 20 suites |
| Full web unit suite | 155 passed, 16 files |
| Prisma validation and isolated client generation | Passed |
| API/web lint, TypeScript checks and production builds | Passed |
| Git whitespace checks, including new files | Passed |

Total: 415 PostgreSQL integration cases across 14 suites, plus 168 API unit and
155 web tests (738 distinct cases). Reruns are not counted again. Controlled
transaction barriers and observed PostgreSQL blocking prove both orderings of
cancellation/submission and transfer/submission. An injected failure after the
make-up submission-event insertion proves sheet, marks, events and ledger rollback.
Tests cover all four statuses, unchanged exact enrollment/credit identities,
tenant constraints, duplicate participation, source changes, stale tokens,
submitted immutability, rescheduling, production guard and separate metrics.

Two draft defects were found and corrected before acceptance: booking-trigger
ordering originally depended on a root field initialized by a later trigger, and
the conflict UI hid its Submit control. The old attendance foundation setup also
used parallel direct enrollment/session inserts, which deadlocked with C1 occupancy
locks. Setup now uses one transaction; its concurrent API tests and every existing
assertion remain intact. All final suites pass. No real-browser acceptance was
run; the original runtime intentionally continues serving pre-task code.

Isolated audit fixtures/databases are retained; no audit triggers were bypassed
for the new C4 tests. The older foundation suite retains its existing narrowly
scoped, transactional synthetic-fixture cleanup on its isolated database only.
No protected or recovery database was used for test writes.

### Original environment preservation and next gate

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7c4-implementation-20261111T082436Z`.
Canonical before/after row snapshots, per-table SHA-256 manifests, complete schema
inventories, migration checksums, client/backup hashes and test logs are retained
there. The original 21 application datasets, including 32 sessions, 36 session
history rows, 42 enrollments and all saved attendance, match exactly. All 15
successful migration checksums match; C1 and C4 are the only pending migrations.
The original 21 protection triggers remain enabled and unchanged. All 18 default
client file hashes and all 15 pre-existing backup archives match. API PID 34259
remains healthy; watcher PID 12355 remains paused. No original restart, migration,
record update, reconciliation, commit or push was performed.

GO for separately approved Stage 7C.5 development. NO-GO for applying this directly
to the original database without separate migration/deployment authorization,
backup/restore verification and controlled client/runtime cutover. Local guards
are not production authentication/RBAC. Historical draft identity conflicts remain
manual-review cases; no automated repair workflow is part of C4. No C5 work began.

### Stage 7C.4 exact changed-file inventory

- `apps/api/src/app.module.ts`
- `apps/api/src/attendance/attendance-reporting.service.spec.ts`
- `apps/api/src/attendance/attendance-reporting.service.ts`
- `apps/api/src/attendance/attendance-workspace.service.ts`
- `apps/api/src/attendance/dto/update-attendance.dto.ts`
- `apps/api/src/bookings/make-up-booking.domain.ts`
- `apps/api/src/bookings/make-up-bookings.service.ts`
- `apps/api/src/class-sessions/class-sessions.controller.ts`
- `apps/api/src/class-sessions/class-sessions.service.ts`
- `apps/api/test/attendance-foundation.e2e-spec.ts`
- `apps/web/src/components/class-session-attendance.test.tsx`
- `apps/web/src/components/class-session-attendance.tsx`
- `apps/web/src/lib/use-attendance.ts`
- `docs/make-up-booking-stage7c.md`
- `prisma/schema.prisma`
- `apps/api/src/attendance/attendance-participation.service.ts`
- `apps/api/test/make-up-attendance.e2e-spec.ts`
- `prisma/migrations/20261111120000_make_up_attendance_participation/migration.sql`

## Stage 7C.5 — Provider Admin make-up booking UI

### Scope and navigation

Implemented frontend-only booking management against the existing C2B/C3 APIs and
C4 attendance contract. No backend application code, Prisma model, migration SQL,
production guard or existing attendance business rule was changed. The starting
working tree was clean on main at `e2f6f28`; the committed C4 checkpoint is preserved.

New routes:

- `/make-up-bookings`: paginated booking history with student, class-group, status
  and optional persisted session-ID filters; selected-student balance and booking.
- `/make-up-bookings/[id]`: scoped booking receipt/detail, current destination,
  source credit/expiration, immutable events/ledger, cancellation and attendance links.

Students have a Make-up Bookings section linking to their filtered workspace.
The existing credit-balance card and management sidebar also link to bookings.
Original navigation ordering and the student, credit, absence, calendar and
attendance workflows remain intact. Existing panels, forms, lookup controls and
shared pagination are reused without adding dependencies or a design system.

### API reuse and bounded reads

- `GET /students/lookup` and `/class-groups/lookup`: bounded searchable selectors.
  Student ALL is still represented by an omitted status, not `status=ALL`.
- `GET /students/:id`: selected student identity in server organization context.
- `GET /students/:id/make-up-credit-balance`: authoritative displayed balance.
- `GET /make-up-credits?studentId=...`: bounded 25-row credit selection pages,
  original expirations and server-provided availability/status; unavailable credits
  are disabled. No balance is calculated from a partial client list.
- `GET /make-up-bookings/eligible-sessions`: date-bounded, paginated eligibility,
  effective destination timezone/time, instructor and returned remaining capacity.
- `POST /make-up-bookings`: explicit confirmation and server receipt.
- `GET /make-up-bookings` and `GET /make-up-bookings/:id`: paginated history/detail.
- `POST /make-up-bookings/:id/cancel`: only `STUDENT_REQUEST` semantics.

The shared paginated client now preserves the existing optional server `asOf`
metadata. Upcoming-confirmed labels use that snapshot timestamp. The shared URL
utility adds classGroupId/destinationSessionId while preserving unrelated queries.
Filters run on the backend; list/search/credit selectors never fetch an unlimited
collection. Pagination and URL state survive refresh, and backend page correction
is reflected in the URL. Selected groups outside the first lookup page retain
their filter identity without calling the mirror-synchronizing class-group detail
endpoint. Their name is taken from a returned booking/lookup; otherwise the UI uses
an explicitly generic Selected class group option until a lookup resolves it.

The session filter currently accepts a persisted session UUID; Calendar links and
booking details identify the exact session. A dedicated searchable session picker
is not added because the booking contract has no such lookup. Only existing
persisted eligible sessions can be booked; the UI does not create sessions or book
virtual projections. No unsafe backend operation was introduced to fill these gaps.

### Confirmation, retry and cancellation

Confirmation shows the student, destination class/time/timezone, credit ID and
original expiration. Mutation locks synchronously prevent duplicate clicks. No
booking is optimistically marked confirmed. A successful receipt refreshes booking
history, credit options and the existing balance card; prior eligibility is
invalidated and the next selected credit gets a fresh eligibility request.

A command UUID is retained in sessionStorage by exact command identity across
retry, dialog close and reload. Writes have a 15-second timeout; uncertain results
keep that key for safe server idempotent replay. Cancellation also retains/fixes
the original reason once attempted, preventing retries from changing semantics.
Keys are cleared only after a confirmed successful response. Recovered confirmation
receipts display the booking's actual returned status, including a booking that
was subsequently cancelled, rather than falsely presenting it as currently confirmed.

409 responses preserve selection and explain possible seat, credit or booking
changes. Refresh/reselection remains available; the server revalidates every
command. 403/503 responses show an unavailable state and disable mutations without
workarounds. The client supplies no tenant authority, actor identity, guard bypass
or provider-refund selector. The existing loopback/development API guards are
unchanged; production mutations were verified to return a real 403 even with the
local administration flag enabled.

Cancellation requires a reason and explicit confirmation. Expected restoration,
late forfeiture and restored-but-immediately-expired warnings come from server
metadata, not browser timing calculations. The 24-hour rule and unchanged original
expiration are explained. The actual cancellation receipt determines the success
message; balances are fetched again. Provider refunds remain exclusively in the
existing guarded class-session cancellation workflow.

### Attendance integration

The existing C4 workspace already displays REGULAR_ENROLLMENT and MAKE_UP_BOOKING
rows and separate source counts. Its production code was retained unchanged.
A mixed-roster presentation regression was added; real-browser acceptance exercised
the actual initialize -> serialized autosave -> all-marked submit workflow.
Existing Present/Absent/Late/Excused, retry, revision conflict, local-choice
preservation and explicit roster synchronization behavior is retained.

An isolated draft linked to enrollment A while B became authoritative displayed
Roster needs manual review and blocked submission. No saved Enrollment reference
was replaced, and no manual reconciliation workflow was added. Submitted make-up
attendance made ordinary booking cancellation unavailable in the real UI.

### Executed verification

| Verification | Result |
|---|---|
| Stage 7B/C1 credit and ledger foundation regression | 107 passed, four suites |
| Stage 7C.3 cancellation/enrollment/session regression | 58 passed, three suites |
| Stage 7C.2A cross-writer concurrency | 20 passed |
| Stage 7C.2B booking API | 36 passed |
| Stage 7C.4 attendance integration | 27 passed |
| Stage 7A absence APIs | 24 passed |
| Attendance foundation/workspace | 28 passed, two suites |
| Attendance reporting | 15 passed |
| API unit tests | 168 passed, 20 suites |
| Full web tests | 179 passed, 17 files |
| Real Chromium acceptance | 3 passed |
| Prisma validation, API/web lint and TypeScript | Passed |
| API external-output and web production builds | Passed |
| Tracked and untracked/new-file whitespace checks | Passed |

Total distinct executed cases: 765 (415 isolated PostgreSQL integration, 168 API
unit, 179 web unit and 3 real-browser scenarios). Reruns are not counted again.
The 23 booking component cases cover bounded credit/eligible/history reads,
filters, server balances, empty/loading states, confirmation, duplicate clicks,
uncertain/idempotent retries, 409/403/404, immutable details, cancellation warnings
and outcomes, keyboard modal behavior, recovered receipts and restored filter identity.
The additional mixed-roster regression retains all four controls per student.

Browser acceptance used real API responses against a newly cloned PostgreSQL 17.11
database `activityos_stage7b1_test_stage7b2_stage7b3_c1_5_browser_111112`:

1. Student profile -> booking -> actual credit debit/history -> mixed attendance
   initialization/marking/submission -> submitted cancellation restriction -> a
   second late booking/cancellation with forfeiture -> advance cancellation with
   restoration and verified seat release -> visible historical identity conflict.
2. 390px mobile history, URL filtering/reload/refresh, keyboard navigation and
   no horizontal page overflow.
3. A real isolated API running production guards returned 403; the UI displayed
   the permission state and disabled retry. Only that isolated command was forwarded
   to the production-mode test API; its response was not fabricated.

One initial browser assertion matched a hidden status `<option>` instead of the
visible booking card. The selector was narrowed; the final complete three-scenario
run passed. Component test selectors and one unsupported Testing Library type
option were corrected; no test was disabled or assertion removed. The original
normal Playwright configuration was not used because it may reuse protected ports.
The new test requires explicit evidence/configuration, checks the guarded isolated
API processes, and rejects browser requests to ports 3000/4000.

Evidence and reproducible isolated launch/fixture/configuration scripts are retained:
`/Users/rrishiraj/ActivityOS-backups/stage7c5-20261112T043705Z`.
The basename is UTC; execution occurred on November 11 in America/Los_Angeles.
API ports 4405/4406 and a copied web instance on 3305 were used, with separate
build output and an external C4 client override. The test bootstrap positively
verified the isolated database name/version before listening and permitted CORS
only for the isolated web origin. No application CORS/security configuration changed.
All three isolated process groups were stopped after acceptance; their databases,
synthetic audit fixtures, logs and backups were retained. Original API/web processes
were never used for write acceptance or restarted.

Screenshots were captured and desktop/mobile layouts inspected:

- `booking-confirmed.png`
- `mixed-attendance-submitted.png`
- `cancellation-restored.png`
- `historical-roster-conflict.png`
- `mobile-booking-history.png`
- `production-permission-state.png`

### Original preservation and remaining deployment boundary

Before/after canonical snapshots and schema inventories compare exactly for all
21 application datasets, including 32 sessions, 36 session-history records,
42 enrollments, 9 sheets, 27 regular attendance records and 42 attendance events.
All 15 successful migration checksums match; both C1 and C4 remain pending.
All 21 original protection triggers remain enabled with unchanged definitions.
All 18 original generated-client files and all 15 pre-existing backup archives
retain their hashes. PostgreSQL remains 17.11, database activityos/schema public.
Port 4000 remains owned by API PID 34259 with health 200; its parent watcher 12355
remains paused. No source API, schema, migration, original record or backup was
changed. No commit or push occurred.

GO for a separately authorized Stage 7C.6 deployment-readiness review. NO-GO for
original deployment until that review, backup/restore verification, explicit
migration authorization and controlled client/runtime cutover. Production auth/RBAC
is still required before exposing mutations outside the temporary development
boundary. Manual historical roster reconciliation, virtual-session booking,
Parent Portal, a dedicated session picker and deeper make-up reporting remain
outside this milestone. No Stage 7C.6 implementation or deployment began.

### Stage 7C.5 exact changed-file inventory

- `apps/web/src/app/globals.css`
- `apps/web/src/components/class-session-attendance.test.tsx`
- `apps/web/src/components/management-shell.tsx`
- `apps/web/src/components/student-credit-balance.tsx`
- `apps/web/src/components/student-details.tsx`
- `apps/web/src/lib/directory-query-state.ts`
- `apps/web/src/lib/management-api.ts`
- `docs/make-up-booking-stage7c.md`
- `apps/web/e2e/make-up-bookings-isolated.spec.ts`
- `apps/web/src/app/make-up-bookings/[id]/page.tsx`
- `apps/web/src/app/make-up-bookings/page.tsx`
- `apps/web/src/components/booking-confirm-dialog.tsx`
- `apps/web/src/components/make-up-booking-form.tsx`
- `apps/web/src/components/make-up-booking-management.tsx`
- `apps/web/src/components/make-up-bookings.test.tsx`
- `apps/web/src/lib/booking-api.ts`
