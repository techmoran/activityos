# Stage 8B.2C.2 — Isolated recurring scheduling safety closure

Date: 2026-11-16. Branch main; HEAD 1efc0ce2104715bbabc231d9a28b2e3ce7903e09.

## Executive decision

**NO-GO for recurring activation or original cutover.** Bounded planning, internal-service fault verification and the targeted Next.js patch are delivered in an inactive candidate. Authentication is absent from the actual application model; an authenticated recurring HTTP route cannot safely be implemented by inventing roles. A supplemental credit regression also lacks required historical fixtures. No original migration, runtime restart, client replacement or recurring UI activation occurred.

Evidence directory: `/Users/rrishiraj/ActivityOS-backups/stage8b2c2-isolated-20261116T222307Z`.

The pre-change four-workstream matrix is retained there as `closure-matrix-before-changes.md`; it was written before implementation. This report supersedes no historical evidence.

## Closure matrix

| Workstream | Existing evidence / missing guarantee | Change and verification | Result / stop condition |
|---|---|---|---|
| A authenticated command | Internal creator/receipts exist; no User/Membership/Role, authenticated principal or authorization provider | Inspected schema, guards and organization context; no replacement permissions or route invented | BLOCKED. Implement approved identity/membership foundation first |
| B bounded recurrence / writers | C1 finite 56-date command, shared transactions; overlapping planning anchors could exhaust 32-window cap | Merge overlapping coverage and chunk into bounded windows; DB DISTINCT dates LIMIT129; unit and PG regressions | Scoped PASS within documented bounds; no lifetime guarantee for open-ended series |
| C concurrency/fault/performance | C1 durable receipts, process/retry tests; actual deadlock/serialization/timeout and measured load needed | 13 new real-PG tests plus 31 existing, measured sparse/dense/four-client commands | Internal-service PASS; authenticated HTTP, response-loss transport and HTTP latency BLOCKED with A |
| D Next security | Candidate resolved Next16.4.3; authoritative affected ranges include it | Exact Next16.4.5, matching lockfile only; tests/build/18 real-API browser cases; before/after audit | Target patch PASS in isolation; nine unrelated audit findings remain, original runtime unpatched |

## Architecture and authentication

Reviewed C/C1 reports and blockers, C1 cutover plan, scheduling architecture/implementation plans, D2C cutover report, Prisma models/migration, AppModule, DemoOrganizationService, development guards, controllers, schedule/session/assignment/pause/instructor services, resolver and tests. Demo organization lookup and development administration guards explicitly do not establish production authentication/RBAC. A dedicated PostgreSQL test login is database isolation, **not an authenticated application administrator**.

No recurring HTTP controller, auth bypass, synthetic role model or public route was added. The existing occurrence and calendar contracts remain unchanged. `RecurringScheduleCreationService` remains internal and additionally gated by nonproduction mode, explicit safety flag, matching test database name and actual database identity. Organization-scoped receipt replay remains under its shared transaction. HTTP administrator/unauthorized/revoked-access cases, authenticated multi-process requests, and loss of an actual HTTP response are not claimed tested. Existing C1 internal worker restart/result replay evidence is retained, not relabeled HTTP evidence.

## Bounded recurrence and planning

New commands require explicit from/to local dates, at most **56 inclusive dates and 56 candidate occurrences**. Weekly, biweekly and monthly semantics reuse the existing resolver, including organization timezone versions, confirmed anchors, effective instructors, pauses, DST gaps/folds and half-open version intervals. No new recurrence arithmetic, session persistence or UI behavior was introduced.

Existing open-ended rules are neither closed nor rewritten. They are projected inside the competing command's bounded interval. Unversioned or unresolved configurations fail closed. All statuses shadow their source projection before occupancy filtering, so cancellation, replacements and edited materializations do not reappear or double count.

`schedulingCheckWindows` unions overlapping/adjacent [anchor, anchor+55] coverage, then produces 56-day starts without losing prior coverage. A final chunk may conservatively pad up to55 days; it cannot extend a finite version's actual recurrence. Dense 56 adjacent date anchors now require two chunks rather than prematurely exceeding32. Invalid dates return HTTP400 `INVALID_SCHEDULING_RANGE`; a regression caught and corrected an initial accidental409 without changing its existing assertion.

Saved dates are fetched using ordered database-side DISTINCT, LIMIT129, not one output row per session. Caps remain32 windows,128 boundary/distinct-date values per category,256 active groups and10,000 saved rows/window; cap excess rejects rather than silently truncates. Query output and transactions are bounded; physical database work at every possible tenant size is not proven by these measurements. This is **not a database-wide exclusion constraint or infinite-future conflict proof**.

## Cross-writer coverage

All participating mutations use `schedulingTransaction` when enabled: organization row first, then existing group/schedule resources and sorted instructor locks; before/after resolution and persistence share the caller transaction. Existing historical conflicts remain untouched; new issues reject. Actual UTC overlap is half-open; adjacency is allowed. Cross-group same-instructor and same-group different-instructor overlap both block.

| Writer / entry point | Mutation and protected transaction | Tests / limitation |
|---|---|---|
| Internal recurring creator | Receipt lookup + stable series/first version + frozen response, atomic | Same/different keys, concurrent workers, replay/restart, scoped references; HTTP blocked |
| ClassGroupsService schedule creation | Existing schedule/version creation uses shared gate | C1 real creation; no recurring UI enabled |
| ClassSessionsService one-time create/edit | Saved interval and history under shared before/after check | One-time races, same group/teacher, adjacency, 13 API regressions |
| Session reschedule | Source/replacement/history remain atomic | Session API regressions; source projection shadow retained |
| Single occurrence materialization | Resolver and insert within gate | Concurrent materialization, 28 regressions; original at-most-three race retry preserved |
| Session cancel | Same gate plus attendance/booking guards | Session regressions; no separate restore API found |
| Schedule version append | EffectiveFrom window + parent locking | Boundary rollback/anchor tests; historical versions not overwritten |
| Instructor assignment create/transition | Class-group assignment transaction, explicit effective dates | Concurrent assignments and far-future boundary tests |
| Group create/update/reactivation | Shared gate around authoritative assignment/group change | Reactivation conflict regression; business/capacity rules retained |
| Instructor update/reactivation | Shared gate around authoritative effects | Reactivation conflict regression |
| Pause create/resume/cancel | Shared gate around suppression/restoration | Resume and planned cancellation conflict tests |
| Schedule archive | Existing organization lock; reduce-only exclusion | Does not create intervals; saved sessions unchanged |
| Organization timezone update | Existing organization lock/refusal with recurring schedules | No timezone reinterpretation/cutover change |
| Mirror synchronization GET | No authoritative ownership change | Resolver uses assignments, never mirror |
| Attendance/absence/credit/booking/enrollment/capacity | Do not create class intervals | Existing domain protocols untouched; supplemental regression limitations below |
| Jobs/restoration | No background recurrence writer or distinct restoration endpoint found | Source inspection; future writers must join protocol |
| Legacy Generate Sessions | Unconditional410 `LEGACY_SESSION_GENERATION_DISABLED` | Four containment tests; no DB/mirror access |
| Direct SQL, migrations, fixture writes | Outside application protocol | No global concurrency claim |

Locks release on commit/rollback; lock timeout3s, transaction acquisition5s, execution15s. Retryable contention/deadlock/serialization maps to `SCHEDULING_BUSY`. Ordinary command retries reuse the key; no arbitrary retry loop added.

## Fault and concurrency evidence

44 recurring PG tests =31 C1 +13 C2. New cases cover finite boundaries; old open recurrence; invalid/unversioned fail-closed; group/instructor reactivation; early resume; materialization race; actual deadlock; actual SERIALIZABLE anomaly; short transaction timeout; actual15s wrapper timeout; parallel nonconflicting operations; and receipt SELECT permission failure followed by safe retry. The deliberate deadlock actor reverses lock ordering only in the test to provoke PostgreSQL detection; production order was not changed. Exactly one competing marker survives. Timeout/failure assertions require rollback, not merely an error response.

Permission faults are restricted to the isolated receipt table and restored in finally. No trigger disabled. C1 tests retain actual independent-process interruption/replay plus injection cases; those are distinct from the new real PostgreSQL faults. No partial new command or duplicate receipt was observed in the executed tests.

## Measured performance

Thresholds were set before measurement in the pre-change matrix/harness. Apple M2 Pro,12 logical CPUs,16GiB RAM, darwin arm64, Node26.13.0, PostgreSQL17.11, shared local machine. Eight sequential measured commands/profile (four short2-date ranges, four maximum56-date ranges); nearest-rank p95 equals the largest of eight. Warm-up excluded. These are **internal-service measurements**, without authenticated context lookup or HTTP transport.

| Metric, p95 ms unless stated | Threshold | Sparse | Dense |
|---|---:|---:|---:|
| Internal command |3000|185.65|416.97|
| Projection batch |500|50.27|77.40|
| Before+after conflict evaluation |1500|173.09|400.74|
| Transaction including acquisition |2000|184.99|416.26|
| SQL queries/command, maximum |300|93|93|

Sparse initial fixture:2 groups,1 open weekly rule,0 saved sessions. Dense:17 groups,16 open rules/distinct teachers,112 persisted sessions across56 dates/two groups. Each profile adds eight synthetic rules. Dense command p50 was328.20ms. Four separate concurrent clients with nonconflicting requests all succeeded: command p95/max1541.31ms; organization-lock query p95/max1089ms, below2500ms threshold. Server query duration approximates lock acquisition cost and includes query overhead; not an exact isolated wait counter. No extrapolation to256 groups/10,000 rows or production scale. HTTP API latency remains blocked.

## Next.js advisory assessment — reviewed 2026-11-16

Official [November security release](https://nextjs.org/blog/november-2026-security-release) and [16.4.5 release](https://github.com/vercel/next.js/releases/tag/v16.4.5) identify the same-line patched release. Exact Next16.4.5 replaces resolved16.4.3 in the isolated candidate. No unrelated dependency upgrade.

| Advisory | Affected 16.x range | Relevant exploit prerequisite |
|---|---|---|
| [GHSA-mfr8-8qww-v76h / CVE-2026-119790](https://github.com/vercel/next.js/security/advisories/GHSA-mfr8-8qww-v76h) |16.3.0–16.4.4|Cache Components/use-cache combined with unstable cache/root parameters and concurrent cold requests |
| [GHSA-vc7v-qv4w-wrv8 / CVE-2026-119351](https://github.com/vercel/next.js/security/advisories/GHSA-vc7v-qv4w-wrv8)|16.2.0–16.4.4|Nested use-cache and delayed root-parameter metadata |
| [GHSA-rhh4-g77r-r9qj / CVE-2026-119349](https://github.com/vercel/next.js/security/advisories/GHSA-rhh4-g77r-r9qj)|16.0.0–16.4.4|Binary arguments colliding in use-cache keys |
| [GHSA-vvgp-ww4w-46vf / CVE-2026-119350](https://github.com/vercel/next.js/security/advisories/GHSA-vvgp-ww4w-46vf)|16.4.0–16.4.4|next start, Cache Components, partial-prefetch disabled/unset, shared shell caching |
| [GHSA-pc58-hwjq-p385 / CVE-2026-119348](https://github.com/vercel/next.js/security/advisories/GHSA-pc58-hwjq-p385)|16.0.0–16.4.4|Forwarding upstream Response unchanged behind HTTP/1 proxy/pipelining |
| [GHSA-f3mh-rxg3-f5g2 / CVE-2026-119346](https://github.com/vercel/next.js/security/advisories/GHSA-f3mh-rxg3-f5g2)|16.0.0–16.4.4|Edge route response cookies/internal headers |
| [GHSA-7qx7-33qx-rqx2 / CVE-2026-119347](https://github.com/vercel/next.js/security/advisories/GHSA-7qx7-33qx-rqx2)|16.0.0–16.4.4|Self-hosted image optimizer handling attacker-controlled SVG |

All seven are patched in16.4.5. Some also affect15.x; this table reports the relevant16.x branch. The vendor blog's severity wording and current registry/GitHub moderate6.3 label differ for the first advisory; neither is silently substituted for the other.

Reviewed next.config has reactStrictMode and no Cache Components configuration; no use-cache/unstable_cache, Edge handler/middleware, next/image import or raw upstream Response forwarding was found in reviewed production paths. These prerequisites were not found, which is **not proof of non-exploitability**; patch applied regardless. Full TLS-verified vendor page and npm audit JSON retained. A failed Python CA request/partial bulk download was not accepted as authoritative evidence.

Only next/@next/env/@next/swc platform packages changed16.4.3→16.4.5; web package pins exact version. React, eslint-config-next and unrelated dependencies unchanged. Before/after npm audit:10→9 findings, no introduced advisory keys, no remaining Next advisory reported. Nine pre-existing findings remain across deepmerge-ts, vitest/@vitest/mocker, tinypool, multer, glob and minimatch (5 moderate,2 high,2 critical). No whole-application security-clean claim. Original running Next remains unchanged/unpatched; deployment needs separate review/authorization.

## Executed verification and limitations

| Gate | Actual result |
|---|---|
| API unit |179 passed,23 suites |
| Web unit |233 passed,22 files |
| Recurring PostgreSQL |44 passed (31 existing +13 new) |
| Containment/materialization/session PostgreSQL |45 passed (4/28/13) |
| Additional absence PostgreSQL |24 passed |
| Additional credit issuance PostgreSQL |27 passed, **2 failed: missing historical-policy fixtures** |
| Focused real-API Playwright |18 passed, no skips |
| API lint/type check (package lint is tsc --noEmit), API build |Passed |
| Web lint/types, Next16.4.5 production build |Passed |
| Prisma format/validate/generate, isolated receipt migration/status |Passed only in candidate |
| Original retained-client read against migrated isolation |Passed,32 sessions/42 enrollments |
| Preservation and whitespace |Passed |
| Authenticated recurring HTTP / HTTP performance |Blocked, not executed |

Across executed suites: **570 passing assertions/tests and2 failing tests**, not an all-green result. The two credit failures occur before required approval assertions because CREDIT_LEGACY_CANDIDATES was absent; they are not evidence that approval behavior passes. The expected synthetic ledger-failure log belongs to a passing rollback case. Lifecycle and booking-cancellation supplemental suites were not executed after this harness failure. No complete domain/browser-suite claim.

The first supplemental runner selected no tests due an anchored path pattern. Its invocation was corrected without changing assertions, then24 absence and29 credit tests ran. A prior integration invocation correctly refused the wrong isolated-name prefix; corrected launcher used a new correctly named clone. Existing tests and all assertions retained. Browser verification used the final web build and real isolated API; the subsequent backend-only invalid-date400 correction was verified by PG/API/unit/build checks, not a claimed second browser run.

Browser coverage includes one-time creation, toolbar/slot/group entries, keyboard/touch autocomplete beyond25 choices, validation/focus, responsive layout/contrast, recurring disabled and calendar navigation. No recurring UI created. Legacy generation remains410.

## Isolation and preservation

Main isolated DB `activityos_8b2c1_20261116t222307z`; browser DB `activityos_8b2a_schedule_c2_20261116t222307z`; additional uniquely named clones retained. Dedicated role `activityos_c2_20261116t222307z` has no superuser/create-db/create-role/inherit privileges and no original public-table write privilege. Private connection file mode0600 stays outside Git. Before fixture writes, runners assert actual database/version/role. API4547 and web3447 were the only isolated listeners and have been stopped.

Original identity verified SELECT-only: activityos.public, PostgreSQL17.11, cluster7703460644745400354, Demo Dance Academy e0fbc43b-b467-4927-9b94-eaf4f8150195, America/Los_Angeles. Complete before/after row values match all28 datasets and21 migration-history rows. All19 successful applied SQL hashes unchanged;47 protection triggers enabled.32 sessions,36 session history,42 enrollments unchanged, as are policies/attendance/absences/ledger/bookings/assignments. Copied original rows also match in migrated isolation.

All3131 protected client/build/archive files and23 existing dump archives match hashes. Original web30411:3000/API60691:4000 retain identical start times/cwds and return healthy responses. Watcher12355 remains paused T. Original receipt table absent. C1 migration remains pending there. No original Prisma generation or client replacement. No original data/schema/migration write, restart, backup change, staging/commit/push or public deployment.

Dataset SHA256 manifests are in preservation-digests.json; source hashes in delivered-source-manifest.json; original identity/schema/runtime and archive proofs retained alongside test logs. Canonical preserved arrays are sorted and serialized with sorted JSON keys, compact separators, UTF-8, explicit null and a trailing newline, using the identical before/after capture query and schema snapshot.

## Delivered files and next gate

Six implementation files only:
- apps/api/src/class-groups/scheduling-safety.service.ts
- apps/api/src/class-groups/scheduling-check-windows.spec.ts
- apps/api/test/fixtures/scheduling-closure-fixture.ts
- apps/api/test/recurring-scheduling-closure.e2e-spec.ts
- apps/web/package.json
- pnpm-lock.yaml

Plus this report, stage8b2c2-unresolved-blockers.md and an append-only C2 finding in stage8b2c1-migration-and-cutover-plan.md. Existing C1 work preserved. No C2 schema/migration/HTTP endpoint/UI change. C1 receipt migration SHA256 remains `0bb1f53bf52efbe8b88287b61356e9e69ade339d335e67f8b67e654311c544f3`.

Next: approve/implement real authenticated organization membership, then integrate the internal command and rerun the16 specified authenticated HTTP cases, response loss/restart and latency measurements. Repair isolated historical fixture preparation and complete relevant credit/booking regressions. Review remaining dependency findings separately. No original cutover until those gates and fresh recovery/source verification pass under separate authorization. Historical empty-install migration replay remains a pre-existing documented limitation, not repaired by this task.
