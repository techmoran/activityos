# Make-up Credits — Stage 7B.1 database foundation

## Scope and checkpoint

Implemented on `main` from `fcf78ed`. This milestone adds the Prisma/PostgreSQL
foundation and isolated integration tests only. No issuance API, credit UI,
expiration worker, booking, reservation or consumption was implemented. The new
migration is **not applied to the original activityos.public database**.

## Approved rules and physical model

One immutable grant is allowed per canonical absence, including after revocation
or expiration. Quantity is exactly one. Expiration is 720 elapsed hours after the
database-issued timestamp; it does not depend on local dates or DST. There is no
mutable credit status or cached balance. No-expiry configurations are deferred;
this milestone intentionally requires 30 days for enabled policies and approvals.

- `MakeUpCredit` (`make_up_credits`): UUID, organization/student/absence/policy IDs,
  qualifying attendance-record/session IDs, exact enrollment/group IDs, optional
  legacy approval ID, database-issued/expiry timestamps, JSON issuance evidence,
  nullable server actor. Enrollment/group/session fields are composite-FK scope
  components and immutable evidence, not alternate ownership sources.
- `CreditTransaction` (`credit_transactions`): UUID, scoped credit/student/org,
  ISSUE/EXPIRE/REVOKE, positive integer quantity, database timestamp, nullable actor
  and reason, UUID idempotency key and 64-character SHA-256 command fingerprint.
- `LegacyCreditPolicyApproval` (`legacy_credit_policy_approvals`): immutable,
  exact-policy/org approval, quantity 1/lifetime 30, required reason, database
  approval timestamp and nullable trusted actor. This third table is necessary
  because existing policy configurations cannot be edited to invent entitlements.

Actor columns do not establish authentication. No endpoint accepts client-supplied
ownership, actors or credit timestamps in this phase because no credit endpoints
exist. Stage 7B.2 must derive these fields server-side and retain the application's
existing tenant context.

## Policy lifecycle and legacy approval

The existing policy table gains nullable `credits_enabled`, `credit_quantity` and
`credit_lifetime_days`. There are no UPDATE/backfill statements: all historical
columns, future_rules and absence evaluation snapshots are preserved. All-three
NULL means unconfirmed legacy configuration, not enabled and not the default.

A BEFORE INSERT trigger gives future policies conservative defaults: disabled,
one unit, 30 days. Explicitly enabled new versions must satisfy that same quantity
and lifetime. The old policy immutability trigger protects the added columns too;
configuration changes require new versions. Existing Stage 7A DTOs are unchanged,
so credit enablement APIs remain future work.

A legacy grant must reference the immutable approval for its exact recorded policy
version and organization. An approval cannot target a nonlegacy policy, cross
organizations, be silently updated/deleted/truncated or retroactively rewrite the
policy itself. The grant records the approval ID and authoritative issuance evidence.
New policies cannot use a legacy approval to bypass disabled credit rules.

## Tenant and source integrity

Only two new candidate keys are added to existing tables:

- Absence `(id, organizationId, studentId, policyVersionId, enrollmentId, classGroupId)`.
- Attendance record `(id, organizationId, studentId, enrollmentId, classGroupId, classSessionId)`.

Credit composite foreign keys use those keys to enforce the same organization,
student, recorded policy, exact enrollment, group and qualifying session. Approval
and ledger references are composite and tenant-safe. Existing FKs are retained.
The grant-per-absence unique index combines with Stage 7A's immutable canonical
identity and unique absence indexes; recurring identity is not duplicated in credits.

The grant INSERT trigger additionally requires: ACKNOWLEDGED source, enabled policy
or explicit legacy approval, valid notice/recorded notice override, ended noncancelled
current persisted session, matching canonical root/reschedule identity and saved
source times, SUBMITTED sheet, permitted ABSENT/EXCUSED mark, and exactly one
historical enrollment period containing startsAt under `[enrolledAt, endedAt)`.
Current student inactivity does not disqualify historical eligibility. Unknown
identity, stale dates and ambiguous enrollment are rejected, never repaired.

The trigger captures authoritative attendance status, sheet ID/revision, enrollment,
policy/approval, session times, notice evidence and timestamps into issuanceEvidence.
No session, attendance, enrollment or source absence is modified by grant creation.

## Ledger and time invariants

- Credit plus exactly one unit ISSUE must be inserted in **one transaction**.
- Deferred constraint triggers reject missing ISSUE, invalid grant quantity,
  oversized terminal debit or negative/nonzero terminal balance at COMMIT.
- Partial unique indexes enforce one ISSUE and at most one terminal event per credit.
- `(organizationId, idempotencyKey)` is unique. Reusing it, even with another
  fingerprint, cannot create another transaction. Future command services must
  compare fingerprints and return identical retries rather than retry INSERT blindly.
- EXPIRE is accepted at or after expiresAt; REVOKE only strictly before it and with
  a nonblank reason. Neither can follow another terminal event.
- ISSUE shares the grant's issued timestamp; terminal commands obtain one database
  timestamp **after** locking the credit. Caller timestamps are rejected.
- `make_up_credit_available_quantity(credit, org, asOf)` is a read-only database
  primitive, not a balance API. It derives quantity from the ledger and returns
  zero at `asOf >= expiresAt`, including delayed EXPIRE posting. Unknown/out-of-tenant
  credit IDs return no matching quantity. No read writes an expiration event.

No grant or ledger field may be updated/deleted/truncated, including within the
construction transaction; INSERT-only construction needs no immutability exception.
The new withdrawal guard rejects WITHDRAWN when any grant exists, including after
revocation/expiry. Stage 7B.2 must map that database rejection to the existing HTTP
409/error convention; no withdrawal service behavior was expanded in this phase.

## Concurrency and trust boundaries

Supported grant writers use org -> student -> class-group advisory lock/row ->
session -> absence -> sheet -> attendance record, matching existing relative lock
orders. Ledger inserts lock the parent credit before reading command time. Deferred
aggregate checks also lock that parent, and unique ISSUE/terminal indexes prevent
concurrent duplicate accounting. Default READ COMMITTED is the tested protocol.
Future command services must lock org/student before the credit and use bounded
transaction timeouts. Direct writers acquiring locks in another order may deadlock
and must roll back/retry; they cannot bypass the committed uniqueness invariants.

All new immutable tables have UPDATE/DELETE and statement-level TRUNCATE protection.
Existing attendance/absence audit protections are retained. Database owners can
change functions/triggers; privileged direct SQL is not an authorization boundary.
Submitted-attendance correction remains unsupported by current services. A future
correction workflow must explicitly reconcile credits without rewriting issuance
or ledger evidence.

## Migration review and isolated validation

Migration: `20261109110000_make_up_credit_foundation`.
SHA-256: `87fa1d2493c329664dd678ddc22856980da80d00ead2596c2b8c6d7e6865798c`.

One BEGIN/COMMIT migration creates three tables, one enum, the nullable policy
columns, two candidate keys, indexes/FKs/checks and new integrity/protection
functions/triggers. The only existing-table changes are additive policy columns,
keys/checks and INSERT-policy/withdrawal guards. No historical migration was edited.
No top-level UPDATE/DELETE/TRUNCATE, data backfill, seed or audit disabling exists.
DDL lock/statement timeouts are 5/120 seconds. No new extension is required.

Fresh backup and external evidence:
`/Users/rrishiraj/ActivityOS-backups/stage7b1-foundation-20261109T230538Z/`.
Public archive SHA-256: `95f37f24e0ea55112c67c0f8f21c6c3d5489713167934684dd6794592bb8129d`.
The restore uses the reviewed TOC-list omission of duplicate public schema creation
and btree_gist 1.7. Row values restore exactly. One pre-existing CHECK expression
has equivalent AND-parenthesis flattening after dump/reparse, explicitly reviewed.

Accepted isolated database:
`activityos_stage7b1_test_20261109t230538z_v2`, PostgreSQL 17.11/public.
The runner asserts the resolved database name before `pnpm db:deploy`; original
activityos is never a migration target. Migration and all 14 prior checksum records
are verified. Every pre-existing ID and column value survives, including a synthetic
legacy policy inserted before migration whose new fields remain NULL. Original
copied data is retained. Test-created audit fixtures are retained without cleanup.

The initial prototype clone exposed a trigger CASE expression referring to fields
absent on one of its two row types. It was fixed with separate PL/pgSQL IF branches,
and the corrected migration was applied to a second new clone. The old prototype
clone/logs were retained; no checksum was rewritten and it is not acceptance evidence.

An additional disposable `activityos_stage7b1_atomicity_20261109t230538z` tested the
complete migration with an intentional pre-COMMIT assertion failure. All DDL rolled
back; tables/columns/indexes/triggers, application rows and history matched its
pre-migration state. The source SQL was not edited for that injected failure.

## Tests executed

- Credit foundation isolated integration: **32 passed**, then **32 passed** again.
  Covers construction/deferred rollback, duplicate grants/ISSUE, invalid quantities,
  supplied timestamps, tenant/student/policy/attendance mismatches, submitted marks,
  inactive historical students, half-open periods/ambiguity, immutable grant/ledger,
  idempotency-key conflicts, expiry boundary/delayed posting, concurrent issuance and
  terminal races, immutable/scoped legacy approval, conservative new-policy defaults,
  withdrawal-after-revocation and unsupported future transaction types.
- Existing Stage 7A isolated integration: **24 passed** against the new foundation
  schema in `activityos_stage7a_test_credit_20261109t230538z` (a newly created empty
  schema clone), retaining its existing isolation guard and audit fixtures.
- API units: **113 passed**. Web units: **129 passed**.
- Prisma format/validation/client generation, API/web TypeScript and lint, API
  production compilation and web production build passed; git diff --check passed.
  Nest compilation used an external tsconfig/outDir to preserve the active API dist.
- Temporal tests replace only the new database clock FUNCTION inside transactions
  in the dedicated clone; success restores it before COMMIT and failure rolls it
  back. No audit trigger is disabled. The real clock definition was verified after
  testing. This is isolated fixture control, not an API-supported clock override.

Original `activityos.public`: all 18 application datasets (the original 15 plus
absence requests/events/policies), all migration-history rows, schema objects and
audit trigger states match complete before/after snapshots. All 14 applied checksums
match; the new credit migration is the sole pending migration. Original credit
objects/columns remain absent. No original records or historical classifications
were modified. All existing backup/recovery databases remain intact.

## Original API runtime compatibility while deployment is pending

Generating the newer default Prisma client exposed a real compatibility issue:
Stage 7A policy GET selected columns absent from the unmigrated original database.
It temporarily returned 500. No original migration or compatibility-source patch
was used to hide this.

A separate client was generated from the committed Stage 7A schema into the evidence
directory, and only the original API was restarted with a temporary NODE_OPTIONS
preload binding `@prisma/client` to that deployed-schema client. The repository's
default generated client remains Stage 7B.1 for compilation and isolated tests.
No application source, stored environment configuration or credentials were changed.
Health, absence listing and policy-version GETs were verified HTTP 200 afterward;
read-only preservation checks still match. Runtime details are in
`runtime-compatibility.json` and `original-api-runtime.log`.

Until a separately approved original deployment, restarting the original API must
retain this pin (the current running process already does):

```sh
NODE_OPTIONS="--require=/Users/rrishiraj/ActivityOS-backups/stage7b1-foundation-20261109T230538Z/pin-stage7a-client.cjs" pnpm --filter @activityos/api dev
```

Do not start a duplicate API process. An unpinned restart with the newer default
client against the original schema can reproduce the policy-read error. Remove
the temporary pin only after the original foundation migration is separately
approved/applied and the runtime client is refreshed. This runtime constraint is
not permission to apply that migration now.

## Remaining phases and Stage 7C extension

Stage 7B.2 should add read-only eligibility and policy/approval administration,
transaction-aware issuance/idempotency services, domain error mapping, typed policy
DTOs and the withdrawal HTTP guard. Then add explicit expiration/revocation services
and finally Provider UI with isolated browser acceptance. None is operational here.
Original migration deployment needs a separate backup/preservation approval gate.

Stage 7C can add RESERVE/CONSUME/RELEASE enum values and new reservation references,
then extend the deferred accounting function to available/reserved/consumed buckets.
Existing positive-quantity ISSUE records and immutable evidence remain unchanged.
Current functions deliberately reject unimplemented transaction types; future code
must not reinterpret the present balance formula as complete reservation accounting.

Known earlier limitations remain: local-only trusted organization context/no auth,
unknown original historical SQL provenance, the guarded occurrence-identity migration's
empty-install replay limitation, and the preserved enrollment discrepancy. No booking,
credit APIs/UI or production deployment is claimed. No commit/push was performed.

## Stage 7B.2 — Credit eligibility and explicit issuance (2026-11-10 UTC)

This section extends the historical foundation report above. Credit eligibility,
policy/legacy approval administration and explicit ISSUE are now implemented,
with small Provider Admin panels. The original database is **still unmigrated**;
these operations are tested only against verified isolated databases. No Stage
7B.3 lifecycle API, full credit workspace, booking or Stage 7C operation was added.

### Contracts

All IDs use UUID validation. Unknown body/query fields are rejected. Organization
comes from the existing server-selected development tenant, never the request.
Actors remain NULL because authentication is unavailable.

| Method/path (under /api/v1) | Behavior |
| --- | --- |
| GET absence-requests/:id/credit-eligibility | Read-only eligibility, asOf, structured blockers, recorded policy profile and existing grant |
| POST absence-requests/:id/credit | Body `{idempotencyKey}`; explicit atomic ISSUE |
| GET organization/credit-policy-versions | Bounded historical policy/approval list, page/pageSize 10/25/50 |
| POST organization/credit-policy-versions | Future policy version with credit rules; no historical rule rewrite |
| POST organization/credit-policy-versions/:id/legacy-approval | Body `{reason}`; immutable exact-version approval |

Existing `organization/absence-policy-versions` routes remain compatible. Its POST
also accepts optional typed credit rules, with a foundation gate before any write.
Old requests that omit credit rules remain valid with the pinned original client.
The newer admin path explicitly defaults new rules to credits disabled, quantity 1
and lifetime 30 days. A first future-policy command retains the existing Stage 7A
baseline-creation behavior, with disabled credits. Same effective boundary and
identical complete rules return the existing policy; conflicting rules return 409.

Eligibility returns HTTP 200 whether eligible or blocked:

```json
{"data":{"absenceRequestId":"uuid","asOf":"ISO instant","eligible":false,
"blockers":[{"code":"ATTENDANCE_NOT_SUBMITTED","message":"Submit attendance for the saved source session first."}],
"sourceSessionId":"uuid","policy":{},"existingCredit":null}}
```

The example uses placeholders; no production/mock records are injected by the UI.
POST ISSUE returns HTTP 201 with `{data:{credit,transaction,duplicate}}`. Identical
retries return the original credit and ISSUE entry with duplicate=true. Expected
conflicts use the existing error envelope and stable error.reasonCode; the 409
message joins useful blocker explanations. GET preserves the structured blocker
array. Unknown/out-of-tenant resources return 404; invalid DTOs return 400.

### Eligibility and source authority

The evaluator never trusts the cached AbsenceRequest.eligibility. It reads the
recorded policy (not the latest policy), validates that recordedAt lies within that
version's effective interval, and checks acknowledged state, explicit credit rules,
notice deadline or the existing reasoned notice override, canonical identity,
current persisted replacement, unchanged recorded source times, ended/noncancelled
source, submitted permitted attendance, exact enrollment ID, half-open historical
eligibility and absence of overlapping eligible periods or an existing grant.
Inactive students can qualify through their historical enrollment.

Recurring projections with no saved source return SOURCE_NOT_MATERIALIZED. Matching
unknown legacy occurrences return SOURCE_IDENTITY_INVALID instead of inferring a
source date. Known recurring identities and proven legacy one-time creation evidence
are accepted without relabeling sessions. Reschedule chains are tenant/group scoped,
cycle-checked and bounded to 32 steps; source times must still match the recorded
absence. There is no calendar/generation cutover or automatic materialization.

Blocker codes:

- ABSENCE_NOT_ACKNOWLEDGED
- CREDIT_RULES_UNCONFIRMED / CREDITS_DISABLED
- POLICY_APPROVAL_NOT_EFFECTIVE / POLICY_REFERENCE_INVALID
- NOTICE_NOT_ELIGIBLE
- SOURCE_NOT_MATERIALIZED / SOURCE_IDENTITY_INVALID / SOURCE_CHANGED
- SOURCE_SESSION_NOT_ENDED / SOURCE_CANCELLED
- ATTENDANCE_NOT_SUBMITTED / ATTENDANCE_NOT_QUALIFYING
- ENROLLMENT_MISMATCH / ENROLLMENT_AMBIGUOUS
- CREDIT_ALREADY_ISSUED

Reads use REPEATABLE READ with PostgreSQL SET TRANSACTION READ ONLY. Source helpers
only read through the caller's transaction; they do not invoke lockful occurrence
resolution, mirror synchronization, attendance initialization or credit posting.
Policy/approval history GET is also read-only and paginated.

### Policy approval and authorization

Legacy approval is explicit, exact-version, reason-required and immutable. Same
version/reason returns its existing approval with duplicate=true; a different reason
returns LEGACY_APPROVAL_EXISTS. New typed versions cannot be treated as legacy.
Neither historical futureRules nor notice evaluation is rewritten.

The existing schema has **no approval-expiry field**. Closing a historical policy
version does not expire its approval for absences recorded while it was effective.
A policy invalid at original recordedAt is rejected; approval evidence dated after
the command's database asOf is blocked. Integration tests cover closed-version
approval and future-dated approval evidence rather than inventing expiry semantics.

No authenticated administrator is fabricated. Administrative mutations (including
ISSUE and both policy-creation routes) are guarded: NODE_ENV=production returns 403
CREDIT_ADMIN_AUTHORIZATION_REQUIRED. This is still local-development software using
a configured tenant, not production authentication. Production use requires a real
authorization boundary; do not publish these local workflows as authenticated admin.

### Transaction, timestamps and idempotency

ISSUE acquires organization -> student -> class-group advisory lock/row -> source
session rows sorted by UUID -> absence -> attendance sheet/record -> new credit.
It then re-evaluates authoritative source state. All helpers use that same transaction;
there are no nested independent snapshots or client-derived ownership fields.

The foundation INSERT trigger captures the authoritative issuedAt after locks and
validates source evidence, computes expiresAt and enriches evidence. The service does
not pass timestamps that the foundation would reject. The matching ISSUE gets that
same issuedAt and server-derived quantity 1. The diagnostic eligibility asOf is a
separate database read timestamp, not an alternative grant timestamp. Deferred grant/
ledger constraints are explicitly forced IMMEDIATE after both inserts, before commit.

An organization-scoped UUID key and SHA-256 command fingerprint bind ISSUE to the
canonical database tenant/absence/student IDs. UUID casing is normalized by using
the retrieved database ID. Same-key/same-command returns the stable original result,
even after expiration or revocation. Same key for another command returns
IDEMPOTENCY_KEY_REUSED. A different key for the same absence returns
CREDIT_ALREADY_ISSUED; it never creates another credit period. Database uniqueness
remains the final barrier.

Lock/statement/transaction bounds are 5/15/20 seconds. Expected unique/invariant and
retryable database failures map to stable 409 reason codes, not generic 500 errors.
Unexpected exceptions still surface as failures and roll back. No automatic database
repair or hidden replay occurs.

Withdrawal uses the same existing organization lock and checks for any grant before
changing state or writing an event. It returns 409 CREDIT_ALREADY_ISSUED, including
for expired/revoked grants. No credit is automatically revoked. A raw readiness check
keeps noncredit withdrawals compatible with the unmigrated original database and
its older client. The foundation's database guard remains a second barrier.

### Focused Provider Admin behavior

Absence detail now has a small eligibility/Issue Credit panel, blocker explanations,
issued credit/expiry display and a disabled withdrawal action after issuance. The
idempotency key survives in-component retries; in-flight commands have a synchronous
lock and are aborted on unmount. Issuance errors remain visible until explicit retry
or refresh. The recorded notice-evaluation snapshot is not rewritten to claim issuance.

The Absences page offers a collapsed, bounded policy-administration panel for future
versions and reasoned legacy approvals. No balance/history workspace or expiration/
revocation buttons were implemented. Existing Calendar, absence and attendance
workflows remain available. On the original database, new credit operations display
CREDIT_FOUNDATION_PENDING (503) without touching unavailable models or creating a
policy baseline. Existing health, absence listing and legacy policy reads remain 200.

### Verification and preservation

Evidence:
`/Users/rrishiraj/ActivityOS-backups/stage7b2-issuance-20261110T042205Z/`.

- New isolated database: `activityos_stage7b1_test_stage7b2_20261110t042205z`, PostgreSQL
  17.11/public, restored from a fresh original backup using the verified public-schema
  restore procedure. Only the existing Stage 7B.1 migration was applied there.
- New issuance API integration: **29 passed**. Covers cached eligibility, deep
  read-only snapshots, valid issuance, same/different-key retries, UUID-case identity,
  simultaneous identical requests, ISSUE/withdrawal races and both commit orderings,
  inactive historical students, enrollment mismatch/ambiguity, attendance states,
  future/cancelled/stale/rescheduled/projected/legacy sources, legacy approvals,
  future policy versions, tenant isolation, invalid/forged fields, production guards,
  expired/revoked grants and real PostgreSQL rollback after an injected ledger failure.
- Existing foundation integration: **32 passed** on its verified retained dedicated
  clone; Stage 7A integration: **24 passed** on its verified dedicated regression clone.
- API units: **116 passed**; web units: **135 passed**.
- API/web TypeScript and lint, API external-output production build, web production
  build, Prisma validation and git diff --check passed. A parallel ESLint/Playwright
  output-directory race was resolved by rerunning lint after Playwright completed;
  no lint rules were disabled.
- Focused Stage 7A mocked Playwright: **2 passed**, with the new read-only eligibility
  response added to its fixture. Real isolated browser acceptance passed policy
  administration, explicit ISSUE, 720-hour expiry, reload and disabled withdrawal.
  All browser mutation traffic was redirected to the real isolated API on port 4102;
  no response bodies were mocked in this acceptance run.

The initial real-browser seed used minimal notice JSON valid for low-level database
tests but missing fields required by the existing absence UI. It was replaced with
a synthetic fixture prepared through actual isolated session, attendance and absence
APIs, including a reasoned late-notice review. Source business records were not
rewritten to make the test pass. A module-resolution issue in the external build
was corrected with an external-only dependency link; original runtime was unaffected.

The successful browser command added exactly one credit and one ISSUE in its synthetic
organization, with all other organization-scoped datasets unchanged. A later API-suite
rerun added separate synthetic organizations, so browser preservation comparisons are
explicitly scoped to its organization; the original database comparison remains global.
Fixture preparation deliberately created isolated source attendance/session records
before the issuance baseline; issuance itself did not create or change them. All
synthetic audit fixtures are retained and the temporary isolated API was stopped.

Original activityos.public: all **18** application datasets, all migration-history
rows and the captured schema/constraints/indexes/function/audit-trigger inventory
match complete before/after snapshots. All 14 applied checksums match. Stage 7B.1
remains the sole pending migration; no original credit schema or record was created.
No schema/migration changes were needed for Stage 7B.2. The existing uncommitted
foundation schema, migration and integration test bytes were verified unchanged.

The original API's existing NODE_OPTIONS Stage 7A client pin was retained throughout;
no incompatible client was pointed at the original database, no client regeneration
or unpinned original restart was performed. Source watch rebuilds inherit the pin.
Original health/absence/policy GETs are verified 200; the new gated credit GETs return
503 as intended. Preservation queries use read-only PostgreSQL transactions, not a
newer Prisma client's model delegates against the original database.

### Remaining boundaries

No original migration, commit, push, issuance worker, expiration/revocation API,
booking, or Stage 7C implementation occurred. The production authorization limitation
and original runtime-pin requirement remain explicit. Stage 7B.3 should implement
explicit expiration/revocation and read-only balance/history contracts; Stage 7B.4
can add the full credit-management experience. A separately approved deployment gate
is required before enabling any Stage 7B endpoint on the original database.

## Stage 7B.3 — Explicit lifecycle and read-only balances

Implemented backend-only on top of the unchanged Stage 7B.1 foundation. No new
migration, UI, booking, worker, original-database deployment, commit or push.
The Stage 7B.2 boundaries above describe that earlier checkpoint; explicit lifecycle
APIs are now implemented as follows.

### API contracts

All IDs are validated UUIDs. Organization context is server-derived from the existing
local-development organization context. Mutations retain the fail-closed production
administrator guard; this milestone does not supply real production authorization.

- `GET /api/v1/students/:id/make-up-credit-balance`: `{ data: { studentId,
  organizationId, asOf, totalIssued, totalExpired, totalRevoked, availableQuantity,
  expiryPostingPendingCount } }`. Missing/out-of-tenant students return 404.
- `GET /api/v1/make-up-credits?studentId=...&page=1&pageSize=25&sortOrder=asc`:
  `{ data: [...], pagination: { page, pageSize, totalRecords, totalPages }, asOf }`.
  Entries include grant/student/group/source-absence IDs, issuedAt, expiresAt,
  derived status, availableQuantity and expiryPostingPending. Page sizes 10/25/50;
  deterministic issuedAt ordering plus ascending UUID tie-breaker; page beyond the
  end clamps to the last valid page. Foreign-tenant student filters return no rows.
  Query validation rejects client organization overrides and unsupported parameters.
- `GET /api/v1/make-up-credits/:id`: `{ data: { ...immutableGrant,
  policyVersion, absenceRequest, qualifyingAttendanceRecord, legacyApproval,
  transactions, status, availableQuantity, expiryPostingPending, asOf } }`.
  Ledger entries sort by occurredAt/id. Immutable issuance evidence, enrollment,
  qualifying session and other source references remain available on the grant.
  Missing/out-of-tenant credit returns 404.
- `POST /api/v1/make-up-credits/:id/expire`: `{ idempotencyKey }`.
- `POST /api/v1/make-up-credits/:id/revoke`: `{ idempotencyKey, reason }`.
  Trimmed reason is required, 1–1000 characters. Both commands return HTTP 201 with
  `{ data: { credit, transaction, duplicate } }`. No ownership, student, quantity,
  actor or timestamp input is accepted. Actor remains null, not a fabricated admin.

### Balance and status semantics

GETs use Repeatable Read, `SET TRANSACTION READ ONLY`, bounded statement/lock
limits, and one captured database `credit_command_now()` value per response.
The production function is `clock_timestamp()`; asOf is returned as PostgreSQL's
UTC timestamp text, preserving fractional precision. Time comparisons remain in
PostgreSQL, never rounded through JavaScript Date. List count/data use the same
snapshot. One shared SQL ledger-state CTE supplies balance, history and detail;
list aggregation and pagination are database-side, with no per-credit N+1 queries.

- totalIssued: ISSUE quantity recorded by asOf.
- totalRevoked: REVOKE quantity recorded by asOf.
- totalExpired: effective expired quantity, including expiry not yet posted;
  previously revoked quantities are not later counted as expired.
- availableQuantity: ISSUE minus terminal debits, only while
  `issuedAt <= asOf < expiresAt`.
- expiryPostingPendingCount: expired, unused grants without EXPIRE/REVOKE entries.

REVOKED takes precedence over elapsed expiry. Otherwise a posted EXPIRE or elapsed
expiry derives EXPIRED; a valid unused grant derives AVAILABLE. A defensive
NOT_YET_AVAILABLE status with zero availability handles a database clock preceding
issuance. No mutable status/balance columns or GET-triggered postings exist.
Expiry is effective at `asOf >= expiresAt`, even if pendingCount is nonzero.

### Terminal posting, retries and concurrency

Commands lock organization, then its student, then its credit row, and re-read the
immutable grant and authoritative ledger. A database time is obtained only after
locks. EXPIRE before expiry returns `CREDIT_NOT_EXPIRED`; REVOKE at/after expiry
returns `CREDIT_EXPIRED`. An existing terminal entry rejects different-key retry
with `CREDIT_ALREADY_EXPIRED` or `CREDIT_ALREADY_REVOKED` (expiry boundary takes
precedence for a new REVOKE). Commands debit the entire unused ledger quantity.
Grant, original ISSUE, absence, attendance, sessions and enrollment are untouched.

The existing database INSERT trigger takes the final command timestamp after its
credit lock. If expiry is crossed between the service precheck and INSERT, its
rejection maps to CREDIT_EXPIRED and rolls back. No caller-supplied timestamp is
used. Deferred ledger constraints are explicitly checked before returning; unique
ISSUE/terminal indexes and nonnegative-ledger constraints remain the final barrier.

A SHA-256 fingerprint binds operation, organization, canonical credit/student UUIDs
and normalized reason. The existing organization-wide idempotency-key uniqueness
also covers issuance. Same key and identical normalized command returns the exact
original grant/transaction with duplicate=true, even after time has advanced.
Different operation, credit or reason returns `IDEMPOTENCY_KEY_REUSED`.
Organization-first locking serializes competing commands before this check.
Bounded lock/transaction conflicts retain the existing retryable-409 mapping.

### Stage 7B.3 verification

Evidence and complete original snapshots/manifests:
`/Users/rrishiraj/ActivityOS-backups/stage7b3-lifecycle-20261110T052907Z/`.

Dedicated PostgreSQL 17.11/public lifecycle clone:
`activityos_stage7b1_test_stage7b2_stage7b3_20261110t053231z`.
It was created from the positively verified, idle retained Stage 7B.2 isolated
snapshot; the original activityos and recovery databases were not write targets.
Test suites enforce database-name/connection/version guards before fixtures.
Synthetic append-only audit fixtures remain isolated and retained; audit protections
were not disabled. Test-only clock overrides are isolated, restored after every
case, and the final function definition was checked against clock_timestamp().

- Lifecycle integration: **20 passed**, including 31-grant pagination/balances,
  empty/tenant/validation cases, exact microsecond boundary, expired-unposted GET
  snapshots, explicit postings and immutable source/ISSUE, same/different-key
  concurrent EXPIRE and REVOKE, pre-expiry/exact-expiry mixed races, UUID casing,
  changed payload/operation/credit, issuance retry and withdrawal regression,
  database update/delete/duplicate-debit rejection, and actual INSERT rollback.
  A controlled student-row lock proves the timestamp is read after waiting;
  a separate database sequence proves expiry crossed inside INSERT maps to 409
  and leaves only the original ISSUE. No sleeps hide timing failures.
  The lifecycle suite was repeated successfully.
- Issuance integration: **29 passed**, unchanged tests, on the new isolated clone.
- Foundation integration: **32 passed**, unchanged tests, on its retained isolated DB.
- Stage 7A integration: **24 passed**, on its dedicated isolated regression DB.
- API units: **133 passed** (17 new lifecycle contract cases).
- Web units: **135 passed**, no frontend edits.
- Prisma validation, API/web TypeScript/lint, external-output API production build,
  web production build and git diff --check passed.

Original identity: activityos.public, PostgreSQL 17.11, Demo Dance Academy
`e0fbc43b-b467-4927-9b94-eaf4f8150195`.
All 18 application datasets match complete before/after IDs, counts, values and
canonical SHA-256 hashes. Counts remain: organizations 1, students 27, instructors
6, class groups 6, enrollments 42, recurring schedules 6, versions 6, pauses 0,
assignments 7, timezone versions 1, sessions 31, session history 35, attendance
sheets 7, records 23, events 37, absence requests/events/policies 0 each.
Full schema inventory and all migration-history rows are unchanged. All 14 applied
checksums match; Stage 7B.1 remains the only pending migration. Existing attendance
and absence audit guards are enabled. Original rows copied into the isolated clone
also remain unchanged.

The original API retains its Stage 7A client pin and was not explicitly restarted
or regenerated with an incompatible client. Health, absence-list and policy GETs
return 200. New balance/history/detail and existing credit reads return the intended
503 CREDIT_FOUNDATION_PENDING, before accessing missing delegates/tables. Original
preservation queries use read-only psql transactions, not the newer Prisma SDK.
No original migration, seed, reset, business write or audit-history deletion occurred.

### Remaining work

Stage 7B.4 lifecycle UI, separately authorized foundation deployment, real production
authentication/authorization and any expiration scheduler remain future work. Credit
expiration currently requires an explicit command to post the ledger entry; effective
availability already enforces expiry without that posting. Booking/reservations and
Stage 7C are not implemented. No browser changes/tests were necessary for this
backend-only milestone; the existing full web unit suite and production build passed.

## Stage 7B.4 — Provider Admin credit management

Completed frontend-only. The repository began clean on main at `aaf9951`
(`7B.3 — Balances, expiration, revocation`), rather than the request's older
`fcf78ed` expectation. The existing committed Stage 7B.1–3 checkpoint was preserved;
no commits, resets or pushes were performed in this milestone.

### Navigation and workflows

- Overview and the shared Provider Admin sidebar now link to **Make-up credits**.
- `/make-up-credits` uses the existing paginated history endpoint. It displays student,
  source absence, issued/expiration dates, server-derived status, available quantity,
  pending posting and detail navigation. It reuses DirectoryPagination and the bounded
  searchable student LookupSelect, including historical/inactive students. Student,
  page, page size and issued sort direction survive URL refresh; changing filters or
  page size resets page one and preserves unrelated query parameters.
- `/make-up-credits/[id]` displays the immutable grant, student/source class and session,
  source absence, recorded policy version, qualifying attendance, readable issuance
  evidence, timestamps, as-of time, status, availability and ordered ledger history.
  Internal command fingerprints, actor IDs and raw evidence JSON are not displayed.
  Existing calendar/attendance links open the source session's established workflows.
- Student profiles contain a credit-balance section: available, total issued/expired/
  revoked, as-of timestamp, pending-posting explanation and filtered history link.
  Zero issued credits has an explicit empty state. Error states never invent zeroes.
- **Expire Credit** appears only when the API reports expiryPostingPending.
  **Revoke Credit** appears only for API-reported AVAILABLE and positive availability.
  Both require explicit confirmation. Revocation additionally validates a trimmed
  1–1000-character reason. Buttons lock during writes and successful read refresh.
  A command key is preserved across retries of the same action/normalized reason;
  a different reason or explicitly cancelled/new action obtains a new key.
- Successful postings refresh detail and dispatch a credit-change notification to
  mounted balance/history panels. Balance panels also refresh when the window gains
  focus. No frontend balance, expiration or eligibility calculation was introduced.
- Absence issuance retains structured eligibility blockers and same-key retry,
  links an existing/newly issued credit to its detail, and refreshes the absence
  after success. Issuance remains explicit; no navigation/load automatically issues.
- Existing policy administration remains on Absences, reachable from credit history.
  It displays policy history, enabled/disabled/unconfirmed/approved states, explicit
  version-specific legacy approval and future version creation. New policy forms
  start/reset to credits disabled. Rules remain one credit, 720 elapsed hours.

The history API supplies student IDs rather than names. The frontend resolves only
unique students on the bounded page (maximum 50 plus a selected filter) through
existing student detail reads and caches names for that mounted view. It never
fetches the entire student directory. A future name-enriched/batch read contract
could reduce this bounded request overhead; no backend contract was expanded here.

### Error and environment behavior

Shared credit error presentation preserves safe 400 field/409 business feedback,
uses an understandable 503 foundation-pending message, hides raw 5xx/internal or
network errors, and explains 403 authorization restrictions. Pagination requests now
retain HTTP status in the existing ApiError, matching ordinary detail requests.
Migration-gated issuance offers no Issue action; migration-gated policy controls
are disabled before loading or after failure. Detail mutations are hidden after
403/503. There is no client-side role assumption or bypass of server authorization.

The original database remains intentionally unmigrated. Its new credit views show
unavailable states; existing student and absence functionality continues. Deployment
and real production authorization still require a separately approved milestone.

### Verification and evidence

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7b4-ui-20261110T054056Z/`.

- Full web suite: **149 passed**, including **14 new** credit-management cases plus
  the existing six issuance/policy tests. Coverage includes balance loading/empty/
  pending/refresh, server pagination/filter URL state, empty history, detail/ledger,
  hidden internal evidence, confirmations, blank reason, duplicate-click prevention,
  retry keys, refresh after mutation, disabled/legacy policies, eligibility blockers,
  already-issued links, 409 refresh, 503 gating and 403 restrictions.
- Focused mocked Playwright: **5 passed**: new credit lifecycle at desktop/mobile,
  migration gating, and existing desktop/mobile absence workflows.
- API regressions: **20 lifecycle + 29 issuance + 32 foundation + 24 Stage 7A passed**.
- API units: **133 passed**. API/web TypeScript and lint, external-output API build,
  web production build, Prisma validation and git diff --check passed.
- Real-browser acceptance used the actual separate API on port **4104**, with every
  browser API request redirected there, without response mocks. Passed overview
  navigation, student filtering, detail/ledger, explicit issuance and reload,
  student balance, revocation/reason validation, expired-pending state and explicit
  expiration posting, persistence, terminal-action removal and desktop/mobile readback.
  An actual expired-credit revocation request returned 409 CREDIT_EXPIRED.
- A separate read-only browser check against the original API verified its actual
  migration-gated history and disabled policy controls. No original browser POST ran.

Exact isolated PostgreSQL 17.11 database identity:
`activityos_stage7b1_test_stage7b2_stage7b3_stage7b4_20261110t05`.
It is a new clone of the retained isolated Stage 7B.3 database, not activityos or the
recovery database. PostgreSQL shortened the initially requested long name; the first
API regression run stopped at its strict identity guard. The external test-only
connection configuration was corrected to the read-only-confirmed actual name, then
all 49 credit tests passed without changing the guards or application configuration.

The browser's synthetic source fixtures were prepared through the existing session,
attendance and absence APIs, including explicit late-notice review. The expired grant
used a test-only database clock override in that isolated database, restored before
acceptance. No triggers were disabled. Across fixture preparation and acceptance,
exactly two credits/four ledger entries were added in the browser organization;
previous rows, enrollments, schedules, assignments and policies stayed unchanged.
Real browser writes were only one ISSUE, one REVOKE and one EXPIRE. Other integration
fixtures used separate synthetic organizations. Append-only audit fixtures and the
isolated database are retained; only the separate verification API is stopped.

Original activityos.public preservation: complete before/after snapshots show all
**18 application datasets**, every ID/value/hash, schema/constraints/indexes/functions/
triggers and migration-history rows unchanged. Counts remain sessions **31**, history
**35**, enrollments **42**, students **27**, groups **6**, instructors **6**, organization
**1**; absence request/event/policy counts remain **0**. All **14** applied migration
checksums match; Stage 7B.1 is still the only pending migration. Existing attendance
and absence audit protections remain enabled. Original health, absence and policy
GETs return 200; credit routes return the intended 503. The Stage 7A Prisma runtime
pin remains intact; no incompatible client generation or original API restart ran.
All API source files, tests, Prisma schema and migration bytes are unchanged.

### Exact implementation files

Modified:
- `apps/web/src/app/globals.css`
- `apps/web/src/app/page.tsx`
- `apps/web/src/components/absence-management.tsx`
- `apps/web/src/components/credit-issuance-panel.tsx`
- `apps/web/src/components/credit-issuance-panel.test.tsx`
- `apps/web/src/components/credit-policy-panel.tsx`
- `apps/web/src/components/management-shell.tsx`
- `apps/web/src/components/student-details.tsx`
- `apps/web/src/lib/directory-query-state.ts`
- `apps/web/src/lib/management-api.ts`
- `docs/make-up-credits-stage7b.md`

Added:
- `apps/web/src/app/make-up-credits/page.tsx`
- `apps/web/src/app/make-up-credits/[id]/page.tsx`
- `apps/web/src/components/credit-management.tsx`
- `apps/web/src/components/credit-management.test.tsx`
- `apps/web/src/components/student-credit-balance.tsx`
- `apps/web/src/lib/credit-api.ts`
- `apps/web/e2e/credit-management.spec.ts`

No schema, backend business rules, migrations, bookings, reservations, scheduled
expiration worker, Stage 7B.5 or Stage 7C work was introduced. No original migration
was applied. Nothing was committed or pushed.
