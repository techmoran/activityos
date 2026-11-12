# Stage 7C.6A — Read-only deployment-readiness audit

Audit date: November 11, 2026 (America/Los_Angeles). Evidence filenames use UTC.

## Executive decision

| Decision | Result now |
|---|---|
| Controlled local, single-operator pilot deployment | **NO-GO pending the local gates below** |
| Network-accessible production deployment | **NO-GO** |
| Stage 7C.6B execution, even if deployment is requested now | **NO-GO until the technical gates are closed and the final scope is explicitly authorized** |

The normal migration procedure **passed on a fresh isolated restore of the original**.
It preserved existing application rows and original protection triggers. Supported
booking, credit and attendance workflows have substantial passing test evidence.
Nevertheless, a new make-up attendance history protection gap, incomplete release
packaging and missing pilot compatibility provisioning prevent an unconditional GO.
Public deployment additionally lacks authentication/authorization and uses an
inappropriately privileged database role.

The previously reported test totals were incorrect. The retained logs establish
**315 PostgreSQL integration tests**, not 415, and **665 total cases**, not 765:
315 integration + 168 API unit + 179 web unit + 3 browser scenarios. This is an
arithmetic/reporting error in the earlier completion reports; it is not a new test
failure and is not evidence that another 100 tests ran. This audit supersedes those
totals without rewriting the earlier incident/implementation records. The C4 report
had the same arithmetic error: its retained 315 integration + 168 API unit + 155 web
cases total 638, not 738. No additional 100-test execution is evidenced there either.

Only this new report was added to the repository during the audit. No application
code, existing documentation, schema, migration SQL, original record, Git index,
client installation, runtime or backup archive was changed. Write-based probes ran
only in isolated databases; destructive-operation probes were rolled back.

Evidence directory:
`/Users/rrishiraj/ActivityOS-backups/stage7c6a-20261112T050615Z`.

## 1. Verified current baseline and inventory

- Branch `main`, HEAD `e2f6f28` (Before UI creartion).
- Sixteen pre-existing Stage 7C.5 changed/untracked paths were present at audit start.
  Their complete byte hashes are captured in `repository-before.json` and preserved.
- Eight C5 implementation/test files are untracked, including both new routes,
  booking API types, confirmation dialog, form/management components and tests.
  Current HEAD alone therefore does **not** reproduce the completed Provider UI.
- No dependency manifest/lockfile changes were found from the Stage 7B checkpoint
  `aaf9951` through the current tree. No new dependency is required for C5.
- Original server: PostgreSQL **17.11**, database `activityos`, schema `public`.
- Organization: Demo Dance Academy, `e0fbc43b-b467-4927-9b94-eaf4f8150195`,
  timezone `America/Los_Angeles`.
- Original migrations: 15 successful applied rows and two historical rolled-back
  rows. All 15 successful checksums match their exact repository file bytes.
- Original API listener was independently resolved from port 4000: PID 34259,
  cwd `/Users/rrishiraj/activityos/apps/api`, parent watcher 12355 in paused `T` state.
  Its launch connection targets localhost:5432/activityos?schema=public.
  No obsolete Stage 7A Prisma preload was detected. No connection string is recorded.
- Original health returned 200; original booking list returned 404, consistent with
  the pre-C1 active runtime. Health alone does not establish Stage 7C readiness.
- No other open long transaction was observed on the original at inspection time.

Protected application inventory (all before/after IDs, values and hashes match):

| Dataset | Rows | Dataset | Rows |
|---|---:|---|---:|
| organizations | 1 | students | 27 |
| instructors | 6 | class_groups | 6 |
| enrollments | 42 | recurring_schedules | 6 |
| recurring_schedule_versions | 6 | recurring_schedule_pauses | 0 |
| organization_timezone_versions | 1 | class_group_instructor_assignments | 7 |
| class_sessions | 32 | class_session_history | 36 |
| attendance_sheets | 9 | attendance_records | 27 |
| attendance_events | 42 | absence_requests | 0 |
| absence_make_up_events | 0 | organization_make_up_policy_versions | 0 |
| make_up_credits | 0 | credit_transactions | 0 |
| legacy_credit_policy_approvals | 0 | | |

`_prisma_migrations` contains 17 rows and is also preserved exactly on the original.
All 21 original noninternal protection triggers remain enabled with identical
trigger definitions. Original duplicate active enrollment pairs, invalid period
metadata, invalid transfer links, invalid attendance scope, submitted unmarked
regular records and draft historical enrollment conflicts all returned zero.
This does not resolve or classify the earlier enrollment-provenance exception.

### Implementation files inspected

Core: `prisma/schema.prisma`; both pending SQL files; `apps/api/src/app.module.ts`;
`bookings/make-up-booking.domain.ts`, `make-up-bookings.service.ts`, controller/DTO,
`booking-cancellation.service.ts`, development guard; credit service, lifecycle,
eligibility and controller; class-session service/controller; enrollment/student/
class-group writers; assignment mirror synchronization; attendance participant,
roster, reporting and workspace services; Prisma/health/bootstrap code.

Web: booking routes, `booking-api.ts`, booking form/management/confirmation dialog,
student detail/balance entry points, management shell, lookup/pagination/URL state,
attendance coordinator/component, related component and isolated Playwright tests.
The complete path inventory is `stage7c-file-inventory.json`; pre-existing C5 status
is recorded in `git-before.json`.

Production source does not depend on the external test pin/bootstrap. Those are
isolation helpers. Normal deployment does require generated client and build
artifacts, which are intentionally ignored/generated. Reproducible browser setup
currently also needs the retained external fixture/bootstrap/configuration scripts.

## 2. Migration review and actual rehearsal

| Order | Migration | Exact SHA-256 |
|---|---|---|
| 1 | `20261111010000_make_up_booking_foundation` | `2cb5d159307212970d69dcca697178f7fbc8b1c8c95cada7f9f3168c001a72fb` |
| 2 | `20261111120000_make_up_attendance_participation` | `00be4538d9ad294389e1d5831a3b0c9ebfe479df2fe9a8a8ab2ec5a5d71f3f30` |

C1 adds compatibility/booking/event tables, booking enums, three nullable ledger
columns, composite candidate keys/FKs, active-credit/student-occurrence partial
uniqueness, reversal-once uniqueness and deferred ledger/history/capacity checks.
It extends CreditTransactionType with CONSUME, RESTORE and FORFEIT and intentionally
replaces three existing credit functions to implement extended accounting.
It is **not** a create-only migration, but these reviewed changes are additive to
row structure/enum values and contain no existing-row UPDATE/DELETE or backfill.
No audit trigger is disabled/dropped. PostgreSQL 17 supports this enum sequence;
new values are compared as text until the transaction commits.

C4 adds a booking attendance candidate key, separate make-up attendance records/
events, scoped sheet/booking FKs, active-participant uniqueness and five triggers.
It retains all regular attendance Enrollment FKs and uniqueness, preserves saved
historical identities, adds no attendance backfill and changes no existing row values.
Its audit UPDATE/DELETE guards are present, but its TRUNCATE gap is finding H1.

Historical Stage 7B ISSUE/EXPIRE/REVOKE rows satisfy the new null booking-column
shape. FORFEIT records permanent loss with quantity one but signed contribution
zero after CONSUME; no second debit is taken. RESTORE/EXPIRE use the same cancellation
event timestamp, and the deferred history check requires expiration when restoration
is at/after original expiry. Balance/list/detail share the extended lifecycle CTE;
the database availability function uses the equivalent signed accounting. Existing
live credits/transactions are empty, so positive legacy-ledger behavior is supported
by isolated tests, not by a nonempty original ledger.

### Fresh clone procedure executed

A read-only live `pg_dump --schema=public --format=custom` stream was held in memory
and restored into a unique template0 database. **No new backup archive file was
created, and none of the 15 existing archives was modified.** The restore retained
empty public, preinstalled btree_gist, omitted exactly the duplicate public-schema
creation TOC entry, and used exit-on-error/no-owner/no-acl.

The first restore's rows matched exactly. Raw schema comparison found one formatting
difference: `absence_policy_notice_check` deparsed three AND terms with different
parentheses. The comparisons, constraint name and validated state are identical.
Only this exact associative regrouping was normalized; every other captured schema
object matched. Original/restore definitions are retained in
`schema-deparser-normalization.json`. Raw schema fingerprints are not falsely
claimed byte-identical across that deparser difference.

A second fresh clone,
`activityos_c6a_rehearsal_20261112t050615z_v2`, then ran **`pnpm db:deploy`**:

- Exit 0; exactly C1 then C4 applied; migration status subsequently up to date.
- Both new history checksums match the reviewed SQL, finished successfully and have
  applied_steps_count 1. Old migration rows retain all original values.
- All 21 pre-existing application datasets match by ID and pre-existing columns.
  Only credit_transactions gains three nullable columns; original rows are empty.
- Five new application tables are empty. No policy, compatibility, credit, booking,
  mark, enrollment or session was created by migration.
- All 21 original triggers retain their definitions/enabled states; **40** total
  noninternal triggers are enabled after the two migrations.
- Restore took about 0.201s; Prisma deployment command about 0.798s. Migration-history
  timestamps span approximately 28.9ms for C1 and 8.3ms for C4. These are local,
  uncontended, small-database observations, not downtime/SLA guarantees.

The first validation database and the successful second clone were retained.
No original migration was applied.

### Schema/model consistency

A read-only Prisma schema diff on the successfully migrated clone found no proposed
C1/C4 table repair. It did find existing legacy drift: two attendance updated_at
DB defaults are absent in Prisma, six FK names and four index names differ from
model-derived names. These are naming/default differences on older objects, not
observed FK-target/data corruption. The SQL diff is evidence only and was **not**
executed. Do not use db push or migrate dev to auto-resolve it. Reconcile explicit
maps/default intent separately before generating unrelated future migrations.

## 3. Findings, severity and disposition

| ID | Severity | Finding and exact location | Required action / deferral |
|---|---|---|---|
| H1 | High, local and public | C4 SQL lines 26/48 guards cover row UPDATE/DELETE, not TRUNCATE, on make_up_attendance_events/records. | Add separately reviewed additive protection and isolated tests before claiming immutable make-up history. Do not rewrite existing SQL during this audit. Not deferred for a history-preserving pilot release. |
| H2 | High, release | Critical C5 pages/components/API types are untracked; main at e2f6f28 does not contain them. | Explicitly review/package every intended file into a complete immutable checkpoint or source artifact/manifest. No commit is performed here. Must close before cutover. |
| H3 | High, pilot operability | `make-up-bookings.service.ts:candidates` requires enabled directional compatibility; C1 creates an empty table and no provisioning API/UI exists. | Obtain exact provider-approved source/destination pairs and authorize a scoped configuration procedure. Do not infer all groups compatible or use destructive/demo seeds. An empty-state deployment is not a usable booking pilot. |
| C1 | Critical, public | No authentication, membership-derived organization context or Provider Admin RBAC. `DemoOrganizationService` uses one environment slug; student/absence controllers and reads are unauthenticated. | Authenticated server-derived tenant membership and permission checks across reads and writes are required. A trusted, loopback-only, single-operator local pilot is the only acceptable temporary boundary. |
| C2 | Critical, public | Original application DB role is superuser, createdb, createrole and bypassrls; zero public tables enable RLS. `docker-compose.yml` also contains a development password. | Separate non-superuser runtime/migration roles and proper secret management; rotate development credentials before production. Structural composite FKs are valuable but do not provide user authorization. RLS may be defense in depth, not a substitute for auth. No credential value is included here. |
| M1 | Medium | Earlier summaries overstate integration/overall tests by 100. | Use verified 315/665 totals and preserve an explicit correction in deployment acceptance. Do not invent missing executions or require an arbitrary test quota in place of coverage. |
| M2 | Medium | C4 migration has no inline lock/statement timeout. Prisma's failure output can hide the root lock timeout behind an aborted-transaction error. | Use verified connection startup timeouts, inspect server logs/history and keep writes stopped on failure. No blind retry/metadata repair. |
| M3 | Medium | Legacy schema default/name drift described above. | Acknowledge and prevent automatic drift repair; may defer for this narrowly scoped deploy after manifest review. |
| M4 | Medium | Class-group/instructor list/detail and assignment reads can synchronize compatibility mirrors. | Do not use them in a write-free preservation smoke test. Use safe lookup/read-only paths or separately authorize expected synchronization. No unrelated scheduling refactor here. |
| M5 | Medium | Per-organization serialization, historical-root capacity scans, cancellation batch duration and default attendance transaction timeouts limit scale. | Monitor a local pilot and benchmark representative history/concurrency. No production throughput guarantee is established. |
| M6 | Medium | Global error mapper omits Prisma P2028; health only performs SELECT 1; no deployed capability/migration readiness, request correlation, metrics or alerting was found. | Operational readiness/runbook checks are mandatory; improve retryable timeout mapping and monitoring before broader rollout. Sanitized 500 rollback is safer than leaking DB text, but not equivalent to a useful retryable 409. |
| L1 | Low / accepted compatibility | Regular-only legacy attendance callers may omit revision tokens; C4 requires them for make-up writes and the new workspace supplies them. | Document the weaker old-client CAS guarantee; no mixed-version writer operation during cutover. Future API tightening requires compatibility planning. |
| L2 | Low / UX scope | Session filter uses a UUID; no dedicated session lookup, compatibility administration UI or full make-up history reporting UI exists. | Session picker/reporting can defer; compatibility provisioning cannot defer if actual pilot booking is promised. |

### H1: independently reproduced, rolled back

A separate synthetic-data clone `activityos_c6a_probe_20261112t050615z` contained
70 make-up attendance records and 150 associated events. In an explicit transaction:

- TRUNCATE of the new event table succeeded.
- TRUNCATE of both new event and record tables succeeded; both counts became zero,
  including submitted participation/history.
- ROLLBACK restored all 70 records and 150 events; no loss was committed.
- The existing regular attendance_events table rejected TRUNCATE with its append-only
  exception. The finding is specific to the new C4 protection gap.

Evidence: `truncate-probe.json`, `truncate-participation-probe.json`. There is no
application TRUNCATE endpoint, so this is a database defense/invariant failure, not
an allegation that ordinary UI marking deletes history. A normal database owner
can execute TRUNCATE; no trigger disabling was needed. Production superuser access
would be even broader. Use a new approved migration to add statement-level
BEFORE TRUNCATE guards to both new tables and prove rejection/rollback. No existing
migration was edited or repaired in this task.

## 4. Locking, timeouts and cutover compatibility

Primary mutation ordering is organization -> student -> sorted class groups /
advisory locks -> sorted session roots/leaves -> credit -> booking -> sheet/records
as appropriate. Attendance starts organization -> group -> session -> sheet and does
not subsequently acquire student/credit locks. Booking cancellation prelocks the
entire batch, then performs atomic event/ledger transitions; it restores deferred
constraint mode for each item after the primitive's immediate validation.

Not every writer takes an organization lock: capacity-only class-group edits take
the shared group row, student status edits take the student row, and compatibility
mirror reads take group locks. They do not subsequently acquire a reverse
organization lock on those paths. Shared row locking plus the C1 deferred capacity
checks protects supported writers; C2A exercises both ordering outcomes through the
real capacity/enrollment/session APIs. Do not generalize this to arbitrary direct
SQL writer safety or claim every code path follows an identical prefix.

ALTER TABLE/candidate keys require blocking locks, existing-ledger indexes are not
concurrent, FKs/CHECKs may scan existing rows, and trigger installation also blocks
writers. Locks persist until each migration transaction commits. C1 sets local 5s
lock/120s statement timeouts. C4 inherits connection defaults unless constrained.
No rewrite of historical row values is in the SQL; table size and competing
transactions still influence duration.

### Induced migration failure

On the first isolated restore, a controlled ROW EXCLUSIVE lock on attendance_records
allowed C1 to finish and blocked C4's regular-attendance trigger installation.
Connection URL startup options for 5s lock/120s statement timeout were independently
verified through Prisma and used for deployment. PostgreSQL logged cancellation due
to lock timeout. Prisma surfaced only “current transaction is aborted”.

Observed state: C1 committed; C4 has an unfinished failed migration row, no make-up
attendance table and no partial C4 booking candidate key. This is not an atomic
rollback of both files. The database was retained in that diagnostic state; no
migrate resolve, manual metadata update, retry or schema repair was attempted.
Evidence: `migration-lock-timeout.json`, `.log`, `postgres-lock-timeout-lines.json`.
Do not treat an empty CLI error or a health 200 as a completed deployment.

A read-only old-client probe on the synthetic clone failed with
`Value 'CONSUME' not found in enum 'CreditTransactionType'`. The current old Stage 7B
client therefore cannot safely read extended ledgers once new booking writes occur.
Old code also lacks mixed-roster/cancellation behavior. Stop old writers before DDL;
do not start the new runtime until all approved migrations and its generated client
are ready. No rolling/mixed-version write deployment is recommended.

## 5. Functional coverage matrix

The following is **inspection of source assertions and retained successful execution
logs**, not a fresh rerun of all suites during this audit. The audit executed fresh
migration, preservation, locking, old-client, destructive-operation rollback and
read-only performance probes separately; those are not added to Jest totals.

| Workflow | Automated evidence | Real-browser evidence / gap |
|---|---|---|
| Credit issuance and exact historical enrollment source | Stage 7B issuance/foundation/lifecycle suites; tenant/eligibility/withdrawal checks | C5 fixtures create credits; issuance UI was not exercised in its 3 scenarios |
| Eligible classes, filters, pagination | C2B 36 cases; C5 web tests | Real student/credit/class selection and refreshed eligibility passed |
| Confirmation/idempotent replay | C1/C2A/C2B; UI duplicate-click/network uncertainty/recovered-status tests | Real confirmation passed; lost-response/reload replay needs browser fault injection |
| Last seat and competing credits | C2A real lock waits, C1/C2B constraints | Two simultaneous administrator browsers not exercised |
| Student cancellation | C3/C5 web, exact cutoff tests | Real advance restoration and late forfeiture passed |
| Provider cancellation | C3 multi-booking atomic refund and failed-second-refund rollback | Calendar provider cancellation/refund browser flow not exercised by C5 |
| RESTORE/FORFEIT/EXPIRE | C1/Stage 7B/C3 SQL and service tests; exact expiry/microsecond boundaries | Restoration/forfeiture passed; expired restoration is unit/integration, not C5 browser |
| Mixed regular/make-up roster | C4 27 cases and web mixed presentation | Actual initialize -> autosave -> submit passed |
| Atomic submission, cancellation/transfer race | C4 deterministic barriers and injected failure | Actual submission/read-only state passed; races are integration, not simultaneous UI tests |
| Historical identity conflict | C4 frozen A/B identity tests and source-specific credit requirements | Warning visible, saved identity preserved and submission disabled |
| Credit/attendance reporting | Shared lifecycle/read-only reporting suites; C5 balance tests | Real balance refresh passed; full make-up reporting UI remains deferred |
| Tenant isolation | Composite FK/row queries; C1/C2B/C3/C4 foreign tenant tests | Inaccessible detail unit coverage; not a public identity/authentication test |
| Production restrictions | API guard tests and mutation-boundary cases | Actual separate production-mode API returned 403 and UI disabled retry |
| Mobile, navigation, refresh | Component tests and scoped URL state | 390px layout, status filter/reload/refresh and no horizontal overflow passed |
| TRUNCATE immutability | Not covered by previous C4 tests; newly demonstrated gap | Not a browser operation |

Verified retained integration totals: 107 credit/C1 + 58 C3/enrollment/session +
20 C2A + 36 C2B + 27 C4 + 24 Stage 7A + 28 attendance foundation/workspace +
15 reporting = **315**, across 14 suites. API units: 168 across 20 suites. Web: 179
across 17 files. Browser: three scenarios. All inspected final logs report passes.
The previous 415 figure is not corroborated by additional retained execution logs.

Before release, add/run isolated TRUNCATE rejection tests after remediation and
complete real-browser provider-session refund, lost-response idempotent retry,
last-seat conflict across two browser contexts and expired-restoration explanation.
Treat these as explicit acceptance gates, not assumed coverage from unit passes.

## 6. Security and operational assessment

The server-supplied environment slug is safer than accepting a client organization
ID, but it is single-organization routing, not identity/membership verification.
Composite FKs and organization predicates enforce structural tenant consistency;
there is no verified user-to-tenant authorization boundary. Reads expose student
names/contact data and financial/attendance history to whoever can reach the API.
Legacy student, absence and regular-attendance mutations also lack general RBAC.

The booking guard correctly requires dev/test mode, explicit local-admin enablement
and a loopback peer. Provider refunds stay in the server-authorized session action.
The credit guard only denies production and is not equivalent to the stronger
booking guard. CORS and localhost binding are not authentication. A public reverse
proxy terminating on loopback must never be used to turn the development guard into
a remote authorization mechanism. Do not set development mode in public deployment
just to enable booking.

The original API and PostgreSQL listener bind loopback. This can support one trusted
operator on one host after local gates close; it does not authorize remote staff,
families or participants. Public access remains NO-GO regardless of passing tests.

Health performs SELECT 1 only. No background Cron/bootstrap mutation was found,
but selected GET routes synchronize instructor mirrors. Database connection error
responses are sanitized, with useful recognized concurrency/constraint mappings.
P2028 and unknown failures can still become sanitized 500s. Requests have no general
identity/correlation/metrics/alerting boundary, and there is no demonstrated
production connection-pool/load budget. Add operational monitoring before expansion.

## 7. Performance evidence and limits

Read-only EXPLAIN ANALYZE on the synthetic clone measured one capacity function call
at about 1.859ms (planning 1.834ms), equivalent inline union at 0.080ms, and a regular
roster interval query at 0.035ms. The inline plan used enrollment and active-booking
indexes. These are single local observations on small/selective data, not percentiles,
concurrency/load tests or production guarantees. Full plans are retained.

The existing C2A test executes plans with 0/25/100 retained historical bookings and
asserts retained rows, not a latency SLA. Its optional plan-output environment was
not supplied by the C5 runner, so this audit does not invent historical timing values.

Capacity validation iterates all confirmed roots for a group, including old ones;
confirmed historical bookings accumulate. Roster booking resolution calls the
current-session function over matching confirmed history. C4 also uses repeated
array membership scans. Per-organization serialization and deferred checks across
provider cancellation batches can exceed the 20s booking transaction or 15s browser
request timer as history grows. Stable idempotent retry mitigates uncertain results,
not latency. Monitor lock waits, transaction failures, pool saturation, audit growth,
capacity/roster latency and batches during a trusted local pilot.

## 8. Backup and recovery assessment

All **15** existing archives retain their expected SHA-256 and pass pg_restore list.
Their inventory totals 1,563,347 bytes; paths, sizes and hashes are in
`backup-inventory.json`. Listing/hash equality is structural/archive preservation
proof, not a claim that each archive was restored or that an older archive contains
all current attendance. Existing recorded restore evidence was inspected.

The fresh live stream restore in this audit independently demonstrates current
application/schema/migration/trigger recovery. It is not a retained recovery archive.
A **new timestamped backup and restore verification are required immediately before
cutover**, under the later explicit authorization and after writers are quiesced.
No existing archive may be overwritten/deleted. The public-only/no-owner/no-acl
restore does not establish full role/ACL/secret disaster recovery. Capture sanitized
ownership/privilege intent and extension requirements; recover production secrets
through an approved mechanism, not logs/repository files.

### Failure-specific recovery policy

1. **Migration failure before cutover:** keep all application writes stopped. Inspect
   successful/failed Prisma rows, server root errors and actual objects. C1 may be
   committed while C4 is rolled back. Never blindly rerun, resolve, rewrite checksums,
   db push or downgrade. Preserve the failed state and seek a reviewed recovery decision.
2. **New runtime startup failure:** keep maintenance active. Fix launcher/environment/
   client staging without data mutations; do not resume the old watcher against a
   database that may soon contain new enum values. A forward startup fix is preferable
   when schema/data checks remain valid.
3. **Failed smoke tests during a write-free window:** stop the candidate runtime and
   retain evidence. Compare original pre-existing values and new empty tables. A fresh
   pre-cutover restore can recover the old schema/client pair, but only through an
   explicitly authorized recovery procedure, preferably into a new validated database
   before any connection switch. Do not destroy the original/retained recovery DBs.
4. **Failure after new business writes:** restoring the old archive loses those writes
   and their credit/attendance audit history. Do not auto-restore or launch Stage 7B.
   Quiesce, take a new incident snapshot, preserve post-cutover data, and design a
   forward repair or explicitly approved reconciliation/recovery with acknowledged
   loss. Dropping enum values/tables is not a supported application downgrade strategy.

## 9. Proposed Stage 7C.6B runbook — not executed

This runbook is gated. **Do not apply the currently reviewed two migrations while H1
is unresolved.** If a new protection migration is approved, update the reviewed
pending-migration/checksum/trigger manifest and acceptance counts; an approval naming
only the two current files does not authorize an additional migration.

1. **Close technical gates.** Approve/test additive TRUNCATE protection, accept the
   corrected evidence totals and remaining coverage, complete the reviewed C5 source
   artifact/checkpoint, and define provider compatibility/policy setup. Do not edit
   historical migration SQL. Review whether legacy schema drift is explicitly deferred.
2. **Obtain exact execution authorization.** It must name the target identity,
   reviewed migration manifest, backup/restore tests, write-free window, verified API/
   watcher shutdown (including force-stop of a paused watcher if necessary), client/
   frontend cutover, allowed read-only smoke checks and separate business configuration.
   Recovery or real-student write tests require explicit scope, not inference.
3. **Reverify identity/freshness.** main/release artifact hashes, current runtime/ports,
   existing connection, PostgreSQL version, org, successful/failed migration state,
   every applied checksum, exact pending set, original triggers, enrollment/attendance
   integrity, original client/pin and all protected rows. Stop on unexpected drift.
4. **Enter a write-free maintenance window.** Close/disable the web entry point,
   notify the local operator, stop API/CLI/Studio writers and inspect open transactions.
   Do not rely on disabling only booking; other legacy mutations remain possible.
5. **Stop the verified old launch chain.** Resolve actual PIDs/parents from port 4000
   and process state, not historical PID literals. Prevent the pnpm/shell supervisor
   from respawning its child. Gracefully stop only the intended API. A paused watcher
   may not process SIGTERM; do not resume it. Under the approved shutdown scope,
   force-stop only that positively identified paused process if needed. Preserve
   PostgreSQL and unrelated processes. Require port 4000 free and no old writer/watcher.
6. **Take a fresh non-overwriting backup and canonical baseline.** Create a unique
   directory under `/Users/rrishiraj/ActivityOS-backups/`, custom-format public dump,
   SHA-256/size/time/identity and per-table ID/value manifests. Do not include credentials.
   Keep the write-free window from this snapshot through acceptance.
7. **Restore-verify that exact archive.** Use a new template0 DB, guarded empty public
   schema, btree_gist, reviewed TOC omitting only duplicate schema creation, and
   exit-on-error/no-owner/no-acl. Require 21 protected datasets, migration history,
   constraints/indexes/functions/trigger states and known deparser normalization to
   match. Archive ownership/ACL recovery must follow its own approved policy.
8. **Stage the client/builds.** Use installed Prisma 6.19.3 and a copied schema with
   an explicit external generator output for staging; do not change tracked generator
   configuration. Check Booking/BookingEvent/MakeUpAttendanceRecord/Event models and
   CONSUME/RESTORE/FORFEIT. Preserve the old client/build/pin as rollback artifacts.
   Generate/install the normal client only after old processes are stopped, using
   the reviewed existing environment. `pnpm db:generate` and scoped API/web builds
   are the established commands; never rely on an in-memory old process picking up
   regenerated files. Include every untracked C5 source file in the approved build.
9. **Deploy only the approved manifest.** Recheck pending migrations immediately
   before `pnpm db:deploy` (it applies every pending migration). Use the existing
   connection with verified URL startup options equivalent to 5s lock/120s statement
   timeouts; do not assume PGOPTIONS alone controls Prisma. Log exit/output/time and
   inspect metadata/objects. On any failure STOP; do not auto-repair or resume writers.
10. **Post-DDL preservation gate.** Require all reviewed migrations successful and
    checksums correct; old history rows unchanged; expected schema additions only;
    every pre-existing ID/value preserved with approved new-column projection;
    new tables empty, guards enabled, integrity checks zero. For the current two-file
    rehearsal only, the expected result is 17 successful migrations and 40 triggers;
    approved remediation changes those numbers and must be reflected in the manifest.
11. **Start exactly one candidate API.** Use the verified @activityos/api package's
    compiled start workflow (`pnpm --filter @activityos/api start`) from the reviewed
    artifact/environment. For a trusted local pilot the server may deliberately use
    development mode plus the explicit loopback-only booking flag. This is not public
    production authorization. Remove only obsolete Prisma preload entries from
    NODE_OPTIONS, retaining legitimate options. Do not resume the old watcher or run
    root turbo dev to start duplicate processes. Verify PID, start time after generation,
    listener loopback, database identity and loaded client capabilities.
12. **Read-only capability smoke tests.** Health 200 is necessary, not sufficient.
    Check booking list/eligible empty behavior, credits/balance, policy reads, calendar,
    safe lookup endpoints and existing attendance GET. Verify both migration gates
    are gone and registered routes work. Do not use mirror-synchronizing group/
    instructor GETs in this preservation window, click Initialize/Submit on real
    sheets, materialize projections or create original test credits/bookings.
13. **Booking/attendance write smoke acceptance.** Run the remaining acceptance
    scenarios on a newly isolated DB/API/web with real responses and the exact staged
    artifact. Never point them at ports 3000/4000. If original business writes are
    separately approved, specify exact genuine student/session/policy/compatibility
    scope and expected ledger/audit effects; do not call them disposable cleanup or
    fabricate enrollments. Never delete committed audit events as cleanup.
14. **Post-start comparison.** Recompute original protected manifests, schema,
    migration history, client capability and trigger state. During the write-free
    window old data/new empty tables must still match. Stop on any discrepancy.
    Complete the reviewed frontend build/start with the intended loopback API URL
    and expected CORS origin; verify no stale UI/API bundle mismatch.
15. **Final acceptance and controlled enablement.** Record exact source/client/
    migration/backup hashes, process identity, all assertions and test scope; obtain
    sign-off to end maintenance. Only then allow approved provider business actions.
    Keep the old watcher disabled and all recovery artifacts. Monitor the first real
    transaction and failures. Preserve post-cutover writes; do not assume restore
    remains lossless after enablement.

## 10. Audit execution and preservation closure

Audit evidence includes original before/after canonical snapshots, source-file
hashes, runtime identity, all archive checksums/list results, restore logs/TOCs,
successful and induced-failure migration metadata, raw schema diff, normalized
constraint comparison, rolled-back destructive-operation probes, old-client enum
failure, query plans and verified historical test-log inventory.

The current original retains all 21 application datasets and all migration row
values, exact schema inventory, 21 enabled protection triggers, the same 18 generated
client file hashes and 15 original backup archive hashes. Both C1/C4 remain pending.
The original API is healthy and old watcher paused. No original migration, restart,
client cutover, backup overwrite, commit/push or business write occurred. The three
isolated databases are retained, including the intentionally failed C4 rehearsal
state; no automatic repair was attempted. No Stage 7C.6B step was executed against
the original environment.
