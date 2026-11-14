# Stage 8B.2A — Legacy generation containment

November 13, 2026 · America/Los_Angeles. **Implemented and verified in isolation only. GO to request a separately authorized controlled local cutover. Not deployed.**

## 1. Root cause and entry points

The removed `ClassSessionsService.generateFromSchedule` implementation selected `RecurringSchedule.dayOfWeek/startTime/endTime`, the current compatibility instructor and organization timezone. It expanded every matching weekday without resolving effective schedule versions, interval, multi-weekday/monthly patterns, pauses or per-date assignment/timezone versions. Existing conflict checks, DST handling, identity prechecks and unique indexes did not correct this rule-selection mismatch.

Actual entry points:

- Calendar `/class-sessions`: Generate Sessions header action → generation form → `POST /api/v1/class-groups/:id/schedules/:scheduleId/generate`.
- Group details have recurring schedule configuration and Calendar/session links; repository inspection found **no separate current Group Generate button**. Group-associated generation uses the same scoped HTTP endpoint, not another implementation.
- `ClassGroupsController.generateSessions` delegates to `ClassSessionsService.generateFromSchedule`; no second bulk generator service caller was found.
- Existing browser/integration generation tests called this endpoint; these are test consumers, not protected application workflows.

Independent supported paths remain unchanged: `POST /class-sessions` for one-time creation; read-only Calendar/resolver projection; `POST .../materialize` for an explicitly confirmed single occurrence; persisted edit/cancel/reschedule; explicit attendance initialization/draft/submission; recurring/saved absence resolution; credit issuance; persisted make-up booking/capacity and audited cancellation.

Relevant source: `apps/api/src/class-sessions/class-sessions.service.ts`, `apps/api/src/class-groups/class-groups.controller.ts`, `apps/web/src/components/class-sessions-calendar.tsx`, `occurrence-resolver.service.ts`, `recurrence-calculator.ts`, session DTOs, attendance/absence/credit/booking services and related tests. Stage 8A/8B.1 and Stage 7D.2D reports were reviewed. No domain workflow service calls legacy generation, so rejecting it does not remove their implementation dependency. The separate limitation that booking eligibility lists persisted sessions remains real; containment does not make all recurring dates bookable.

## 2. Strategy decision

Selected **A + B**: remove the unsafe form/action and reject the backend operation. Option C (resolver delegation) was rejected for this milestone: bulk generation requires a reviewed transaction, conflict, history, exception and reconciliation contract. Renaming/repointing it would exceed containment scope.

The unsafe algorithm is **removed from application source**. No compatibility flag, environment bypass or alternate production route can enable it. The registered route remains an explicit tombstone instead of an ambiguous 404.

One collapsed native details element in Calendar explains:

> Bulk session generation is temporarily unavailable while scheduling is being improved. Existing classes and calendar sessions remain available.

No placeholder action or Schedule Class dialog was introduced. One-time Session remains the existing primary creation action. Calendar week navigation, filters, projections, diagnostics and persisted actions remain intact.

## 3. Backend contract and side effects

`ClassSessionsService.generateFromSchedule` now immediately throws `GoneException`, **before accessing organization context, Prisma, resolver or instructor-mirror synchronization**.

```json
{
  "error": {
    "code": "HTTP_410",
    "reasonCode": "LEGACY_SESSION_GENERATION_DISABLED",
    "message": "Bulk session generation is temporarily unavailable while scheduling is being improved. Existing classes and calendar sessions remain available.",
    "path": "/api/v1/class-groups/<group>/schedules/<schedule>/generate",
    "timestamp": "<server timestamp>"
  }
}
```

HTTP **410 Gone** is stable for well-formed generation requests, including foreign/nonexistent valid UUIDs. This uniform retirement response deliberately performs no resource-existence lookup or tenant-specific disclosure. Existing UUID/body validation still returns 400 for malformed requests before service invocation. Other routes' tenant and authorization checks are unchanged. Tombstone remains blocked in production as well as development/test; no local-only guard was removed or relaxed.

Unit proof constructs a service with dependency getters that throw on access: generation still returns the intended Gone exception. PostgreSQL tests verify repeat/concurrent rejection changes neither sessions/history/versions nor group mirror values; an intentionally stale synthetic mirror remains unchanged. No transaction is opened for the rejected generation command itself.

## 4. Files changed

Application files (two):

1. `apps/api/src/class-sessions/class-sessions.service.ts`: remove bulk algorithm/types, add immediate stable rejection. Existing lifecycle methods remain unchanged.
2. `apps/web/src/components/class-sessions-calendar.tsx`: remove Generate action/form/state/request handler; add one collapsed explanation. Retain one-time and all other Calendar workflows.

Tests/configuration:

3. `apps/api/src/class-sessions/legacy-generation-containment.spec.ts` — new dependency-free rejection proof.
4. `apps/api/test/legacy-generation-containment.e2e-spec.ts` — new guarded PostgreSQL risk/rejection tests.
5. `apps/api/test/fixtures/legacy-generation-characterization.ts` — test-only preserved historical algorithm.
6. `apps/api/test/class-sessions-generation.e2e-spec.ts` — retain historical assertions in explicitly isolated characterization harness; strengthen identity guard and retain fixtures.
7. `apps/api/test/occurrence-materialization.e2e-spec.ts` — generation-after-move now expects 410, still verifies identity/history unchanged.
8. `apps/web/src/components/class-sessions-calendar.test.tsx` — add containment/one-time regression.
9. `apps/web/e2e/class-sessions.spec.ts` — replace obsolete generation-success step with containment assertions; retain remaining scenario.
10. `apps/web/e2e/legacy-generation-containment-isolated.spec.ts` — new real API desktop/mobile acceptance.
11. `apps/web/playwright.containment-isolated.config.ts` — isolated ports only, no automatic server reuse/start.
12. This report.

No schema, migration, package/dependency, enrollment, policy, attendance, credit or booking implementation file was changed. Pre-existing untracked Stage 7D.2D/8A/8B.1 documentation is preserved.

## 5. Risk reproduction and tests retained

The historical algorithm body was copied into `test/fixtures` with its executable body unchanged; imports, function test-host declaration and trailing EOF whitespace were adapted. Exact original-method SHA and body comparison are retained in `legacy-characterization-source.json`. It is never imported by application source; `tsconfig.build.json` excludes `test` from production builds.

The six existing generation regression tests retain their historical assertions for snapshots, archive behavior, conflicts, tenant/inactive validation, concurrency/idempotent inserts and forced SQL rollback. Their suite is now clearly a **retired-algorithm characterization**, using a test-only service binding under a verified `activityos_8b2a_*` PostgreSQL 17.11 identity guard. That test app is not the production runtime and is not evidence of a callable normal generator. Synthetic tenants/history are retained instead of broad after-suite deletion.

A separate new suite runs the **unmodified real AppModule binding** and proves normal HTTP generation is Gone. Its test-only direct historical call reproduced:

- A biweekly Monday rule with a pause on its first date resolves only the third Monday. The old algorithm inserts first, second and third Mondays, including the paused and off-week dates.
- A monthly-last-day rule disagrees with the representative weekly weekday generator; at least one saved date is not a valid monthly occurrence.
- The normal endpoint remains blocked even after those isolated characterization writes.

Exact-key duplication is mitigated by existing occurrence/schedule-date indexes; this review does not claim the old code always inserted identical keys. Wrong-date or extra semantic classes remain the reproduced risk. No test weakened a protected lifecycle expectation to conceal an application failure. Updating the formerly successful retired endpoint expectation to 410 is the intentional contract change.

## 6. Isolated environment

Evidence: `/tmp/activityos-8b2a-20261113T225818Z`.

Main new database: **`activityos_8b2a_20261113t225818z`**, PostgreSQL **17.11**. Created from the retained, previously verified Stage 7D.2D restore; all copied original table rows and migration history exactly matched the current original baseline before synthetic tests. Final comparison also verifies every copied original ID/value remains unchanged.

Separate new isolated databases were used for session/materialization and credit/absence/booking regression suites, honoring their existing guard prefixes. Existing recovery/test databases were read only as templates, not overwritten or cleaned. The credit issuance harness applied existing historical schema SQL only to its newly created pre-credit test clone; no new migration was authored and none was applied to original.

Builds/tests ran in `workspace/` beneath the evidence directory, from copied repository source. Offline frozen installation with scripts disabled; existing compatible generated Prisma client copied there, not regenerated in original. Unit tests did not inherit production-build API URL. Production web test build targets only **127.0.0.1:4547**.

Temporary isolated API/web bound to **127.0.0.1:4547 / 3447**. Browser safety guards prohibit ports3000/4000. Test runtime verified isolated database identity before startup and used a new synthetic organization. Both task-owned process groups were stopped after verification; databases/fixture audit histories and evidence are retained.

## 7. Verification results

| Check | Result |
|---|---|
| Full web unit suite | **19 files / 200 tests passed** |
| API unit suite | **22 suites / 173 tests passed** |
| New PostgreSQL risk/rejection suite | **4 passed** |
| Retired generator test-only characterization | **6 passed** |
| Safe occurrence materialization PostgreSQL suite | **28 passed** |
| Class session management PostgreSQL suite | **13 passed** |
| Credit issuance / lifecycle PostgreSQL suites | **29 / 20 passed** |
| Absence PostgreSQL suite | **24 passed** |
| Booking cancellation / make-up attendance / booking API PostgreSQL suites | **34 / 27 / 36 passed** |
| Total selected PostgreSQL tests | **221 passed**, including six explicitly historical characterization tests |
| Real API Chromium acceptance | **3 passed**: desktop, mobile, write-path compatibility |
| API lint / TypeScript | Passed |
| Web lint / TypeScript | Passed |
| API / web production builds | Passed |
| Tracked and new-file whitespace checks | Passed |

Real browser acceptance verifies no Generate button/form, the expandable explanation, weekly projection visibility/navigation, one-time form/cancel without writes, actual one-time save, direct generation HTTP410 with unchanged list data, single-occurrence creation/retry returning the same ID and read-only uninitialized attendance GET. No response mocking or original business test writes.

Broader lifecycle suites cover one-time/edit/reschedule/cancel, exact enrollment roster, submission, original policy linkage, eligibility/issuance, ledger transitions, booking capacity/concurrency and audited cancellation. Selected API/web tests also cover production mutation guards and tenant rejection. This is not a claim that every repository Playwright suite ran. The older general Calendar Playwright scenario was updated for retirement but was not run with its separate E1.4 fixtures; the focused new real-API suite passed.

Initial implementation verification caught a missing test-fixture import and an accidental removal of Calendar navigation helpers while extracting the generation handler. Both were corrected; navigation helpers were restored unchanged, and full Calendar/web tests, types and builds then passed. Failure logs are retained; no assertions were suppressed. Synthetic forced-insert/history exceptions in rollback tests are intentional negative cases, not unexplained test failures.

## 8. Original environment preservation

Before/after read-only complete-row/schema comparison passed:

- **28 original application datasets** unchanged by ID, every column, count and SHA-256.
- **19 successful migration checksums** match repository files; all **21 migration-history rows** unchanged.
- Full captured schema unchanged; **47 protection triggers enabled**.
- Existing sessions/history/enrollment/recurring rules, original policy/absence bindings, attendance, credit ledger and booking records unchanged.
- All **19 existing backup archives** and **272 captured retained/active client files** unchanged.
- Original API **47046** on4000 and web **47065** on3000 retained; watcher **12355 remains paused T**. No original restart or client replacement.
- No staging/commit/push, new migration, destructive original cleanup, public exposure or deployment.

Per-table canonical hashes/counts: `preservation-hashes.json`; final summary: `preservation.json`. Canonicalization remains complete PostgreSQL row JSON ordered by ID in READ ONLY UTC/ISO transactions, sorted JSON keys, compact UTF-8 with trailing newline, SHA-256. No credentials printed or saved in these reports.

## 9. Remaining risks and cutover prerequisites

**Important: the running original pilot still has the old accessible generator until a separate deployment is authorized.** This isolated source change does not contain that live runtime. Avoid using original bulk generation meanwhile; no original control was disabled by this task.

Existing one-time conflict/default provenance gaps, selectable initial recurring business dates, future-saved-session reconciliation and projected booking availability described in Stage 8B.1 remain deferred. Containment does not solve them or introduce Schedule Class. Existing persisted sessions and safe single-date attendance materialization remain available; no bulk alternative is promised.

Recommended controlled local cutover prerequisites:

1. Review this focused diff, tombstone response and deliberate legacy test harness.
2. Revalidate source, original identity/data/history/schema/clients/processes/archives; no unexplained drift.
3. Fresh original backup and isolated restore gate under separate authorization; preserve all existing archives/recovery databases.
4. Build API and web together; verify current Prisma schema unchanged, preserve compatible client, no migration required.
5. Authorized write-free window and targeted original API/web release restart only; keep watcher paused.
6. Read-only original browser verifies absent Generate/form and explanation, existing classes/one-time form opening, projection/attendance reads; direct tombstone request is no-business-write only after agreed API smoke scope. Actual mutation regression stays isolated.
7. Recompare all28 datasets,19 checksums,47 triggers, client/archive hashes. Preserve old compatible release for runtime rollback; do not automatically restore or alter business data.

**GO to request controlled local cutover authorization; original deployment not executed.** No remaining isolated containment blocker. No Stage 8B.2B/new scheduling dialog, recurrence semantic change, reconciliation or backend scheduler rewrite implemented.
