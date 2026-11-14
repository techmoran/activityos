# Stage 8B.2B-C — Controlled local Schedule Class cutover

November 13, 2026 · America/Los_Angeles. **COMPLETED — GO for the controlled local pilot. Schedule Class is active in the original local application.**

## 1. Authorization and outcome

Executed the owner's attached Stage8B.2B-C authorization: verify the already approved one-time scheduling implementation, create and restore-verify a fresh recovery backup, rerun isolated gates, activate only the required local web runtime, perform non-mutating browser acceptance and verify preservation.

Only the web process was replaced. The API, original Prisma client, database, schema, policies, business data, watcher and existing backups were not changed. No migrations, original mutation tests, recurring scheduling implementation, conflict/idempotency backend changes, public deployment or Git staging/commit/push occurred.

Private evidence and activated candidate:

`/Users/rrishiraj/ActivityOS-backups/stage8b2bc-cutover-20261114T050855Z`

Candidate root: the `candidate/` subdirectory. All verification logs, complete private before-state snapshots, canonical hashes, source/artifact manifests, restore logs and browser screenshots are retained there.

## 2. Approved source and dependency verification

Branch **main**, HEAD **`f6ef68488b6787077119a6127d5f1b77035e4ae8`**, with reviewed uncommitted source. No commit represents this release; the exact source is identified by the SHA-256 manifest.

Verified all eleven Stage8B.2B implementation/test/configuration hashes against the previous isolated implementation evidence. Compared the current source/dependency graph with the active Stage8B.2A-C candidate. The only non-documentation differences are those eleven approved files:

- `apps/web/src/components/schedule-class-dialog.tsx`
- `apps/web/src/components/schedule-class-dialog.test.tsx`
- `apps/web/src/components/class-sessions-calendar.tsx`
- `apps/web/src/components/class-sessions-calendar.test.tsx`
- `apps/web/src/components/class-group-management.tsx`
- `apps/web/src/components/class-group-management.test.tsx`
- `apps/web/src/app/globals.css`
- `apps/web/e2e/class-sessions.spec.ts`
- `apps/web/e2e/legacy-generation-containment-isolated.spec.ts`
- `apps/web/e2e/schedule-class-isolated.spec.ts`
- `apps/web/playwright.schedule-class-isolated.config.ts`

The complete candidate inventory has **349 source/document/config entries**. Backend source, API contracts, Prisma schema, all migration SQL, package manifests, lockfile and shared package remain identical to the prior active release. No dependency was added. New production UI imports are confined to the shared dialog and its existing LookupSelect/API/lucide dependencies. Test-only historical generator code remains excluded from the production API build.

Credential templates at all three repository/package locations and `docker-compose.yml` are intentionally excluded from the runtime export, consistent with the previous reviewed source-export policy. An initial inventory check flagged those absent prior-release files because its exclusion predicate was incomplete; inspection of the prior manifest/export script confirmed the intentional exclusions. The private inventory predicate was corrected before proceeding. No unexpected source drift, application change or credential-containing deployment file was accepted. These files remain untouched in the repository.

Confirmed actual implementation: one shared dialog; all three launch contexts; one-time default/recurring disabled; organization-local date and 12-hour clock controls; half-open date-effective instructor defaults; live summary; inline server/DST errors; in-flight lock and unknown-outcome warning; focus containment/restoration and safe Escape. Uses the unchanged POST `/api/v1/class-sessions`. There is no new scheduling endpoint or recurring mutation path.

## 3. Original environment preflight

Verified through the established running-application connection configuration, with credentials inspected only in memory:

- Container **activityos-postgres**; PostgreSQL **17.11**.
- Database **activityos**, schema **public**, loopback PostgreSQL port **5432**.
- Cluster identifier **7703460644745400354**.
- Demo Dance Academy **e0fbc43b-b467-4927-9b94-eaf4f8150195**, timezone **America/Los_Angeles**.
- **28 application datasets**, every ID and complete row value equal to the latest trustworthy Stage8B.2B/recovery snapshot. No intervening drift needed explanation or acceptance.
- **19 successful applied migrations**, two retained historical rolled-back rows, **21 migration-history rows total**. All19 successful checksums match current repository SQL; no pending migration.
- Full schema unchanged; **47 protection triggers enabled**, including attendance/absence/credit/booking protections.
- Sessions32, session history36, enrollments42, recurring schedules6, schedule versions6, class groups6, instructors6, organization1; attendance sheets10, records31, events50; absences3. Policies/historical associations preserved; credit/ledger/booking tables remain empty.
- Original API **60691:4000**, original web **60700:3000**, both healthy and bound to loopback. Their working directories, start identities, compiled files and client artifacts captured.
- Watcher **12355** paused T.
- Existing client/archive protection inventory **310 files**; **928 old compiled runtime files** additionally fingerprinted. Existing19 earlier archives plus the preceding fresh recovery archive retained and unchanged.

Preflight and final SQL snapshots use repeatable-read READ ONLY transactions with UTC/ISO PostgreSQL serialization. Rows ordered by primary key; canonical sorted-key compact UTF-8 JSON plus newline hashed with SHA-256. Full values are compared as well as counts/hashes. Per-table results: `preservation-digests.json`; exact query: `query.sql`.

### Existing GET side-effect caution

Actual source inspection found that the existing Class Group detail **and instructor-assignment GET** paths call `synchronizeCurrentMirrors`. They are not universally side-effect-free services, despite their HTTP method. This corrects the overly broad “read-only assignment GET” wording in the implementation report; no backend change is made here.

Before original browser navigation and again afterward, SELECT-only checks established **zero current assignment/mirror mismatches** across the organization. The existing update predicate only changes a group when the instructor differs; here it matches zero records. This allowed the required real Class Group browser acceptance without modifying rows. All28 complete datasets, including group timestamps, match afterward. Future smoke must repeat this check; do not assume these GETs are safe if assignments have advanced or mirrors drifted.

## 4. Fresh recovery backup and isolated restore

New, non-overwriting custom-format archive:

`/Users/rrishiraj/ActivityOS-backups/stage8b2bc-cutover-20261114T050855Z/activityos-public-20261114T050903Z.dump`

- Timestamp **2026-11-14 05:09:03 UTC** / **November13, 9:09:03PM PST**.
- Size **258022 bytes**.
- SHA-256 **`3cee3e76a289a5c1b3261d0bb6c2e736314b0e4be9b946e6563b2ab53997ae7a`**.
- Exported repeatable-read READ ONLY snapshot **`00000060-00001475-1`**; row/schema baselines verified inside that same snapshot.
- Dump exit **0**; archive listing valid.
- New isolated restore database **`activityos_8b2bc_restore_20261114t050903z`**; restore exit **0**.

Effective dump command, with the exported snapshot held open:

```sh
/Applications/Docker.app/Contents/Resources/bin/docker exec activityos-postgres \
  pg_dump -U activityos -d activityos -n public -Fc --no-owner --no-acl \
  --snapshot=00000060-00001475-1 > <new-archive-path>
```

Restore used a uniquely created database, its existing empty public schema, preinstalled `btree_gist`, and an archive TOC list omitting **only** the duplicate `SCHEMA - public` creation entry. `pg_restore` used `--exit-on-error --verbose --no-owner --no-acl -L <filtered-list>`. No clean/reset/drop operation on original or any existing database.

All28 application datasets and21 migration rows matched every ID/value/hash. Schema inventory, columns, constraints, indexes, functions, enums and47 enabled protection triggers matched. The one previously documented semantically identical `absence_policy_notice_check` AND-parenthesis deparser normalization was explicitly verified; no other schema difference accepted. Enrollment/attendance scope and integrity checks returned zero violations on both original and restore.

Retained evidence: `backup-details.json`, `archive.list`, `restore.list`, `restore.log`, `restore-normalization.json`, `snapshot.stderr`, `backup.stderr`. Existing archives were not overwritten/deleted/modified.

## 5. Repeated isolated verification

Created a complete separate pnpm candidate workspace. Installed offline with frozen lockfile and scripts disabled. Both node_modules roots are workspace-local; every dependency symlink resolves inside the candidate. No sibling-workspace node_modules link or Turbopack root workaround was used.

Explicit Prisma6.19.3 client generation occurred **only inside this inactive test candidate**, using an asserted fresh isolated database connection. Its schema bytes match the approved/deployed schema and its hashes remained unchanged through all builds/tests/activation. The original API client was not generated, replaced or switched. The web deployment does not change that API process/client.

Unit-test environments omit DATABASE_URL and the production-build API URL. Build URLs are supplied only to the corresponding web builds. Direct candidate-local Node CLIs avoid implicit package-manager installation/postinstall.

| Required gate | Result |
|---|---|
| Full web unit suite | **210 passed**, 20 files |
| API unit suite | **173 passed**, 22 suites |
| PostgreSQL containment / legacy characterization / materialization / session APIs | **4 /6 /28 /13 passed** |
| PostgreSQL credit issuance / lifecycle / absence requests | **29 /20 /24 passed** |
| PostgreSQL booking cancellation / make-up attendance / booking APIs | **34 /27 /36 passed** |
| Total PostgreSQL tests | **221 passed**, actual log counts verified |
| Focused real-API Playwright | **7 passed** |
| Web lint; API lint/TypeScript | Passed |
| Web TypeScript; API/web production builds | Passed |
| Prisma schema validation | Passed |
| Git/new-report whitespace checks | Passed |

Main new test database: `activityos_8b2a_schedule_cutover_20261114t050855z`, cloned from the fresh verified restore. Other suites use separate fresh identity-guarded databases with deliberately short names to avoid PostgreSQL truncation. Fixtures and append-only audit history retained. No protected database was used for mutation tests; no existing database was removed/overwritten. The established issuance regression's historical-schema setup applies migrations only inside its newly created historical test clone, never original or recovery.

Seven browser cases use real isolated API4547/web3447 and PostgreSQL, not mocked responses: three existing containment/materialization cases plus four Schedule Class cases. Verified all entry contexts, local date/time prefill, scoped search, assignment defaults, one-time/disabled recurrence, summary, required/order validation, one request on double activation, actual save/reload, DST gap rejection, explicit LATER resolution, focus/cancel and mobile layout. API errors/transport recovery also covered by unit tests. The broader old `class-sessions.spec.ts` suite was not separately run; no entire-browser-suite claim is made.

Isolated listeners were stopped before the final production web build. Final build uses **http://127.0.0.1:4000/api/v1**; compiled static JavaScript contains that URL and no isolated4547 URL. Final artifacts and candidate client hashes verified again before/after activation.

## 6. Controlled activation and rollback readiness

Every source, recovery, data/schema/client/archive, process, test and browser gate passed before maintenance. No active foreign client transaction remained. Source froze at the349-entry manifest. No migration or original client regeneration was necessary.

Only verified original web listener **60700** received SIGTERM. Port3000 was confirmed free. API60691, PostgreSQL, unrelated services and watcher12355 were not signalled.

New web:

- PID **64059**, sole loopback **127.0.0.1:3000** listener.
- Started **2026-11-14 05:13:41 UTC** / **November13, 9:13:41PM PST**.
- Cwd: `…/stage8b2bc-cutover-20261114T050855Z/candidate/apps/web`.
- Command: candidate-local `node <next>/dist/bin/next start --hostname 127.0.0.1 --port 3000`.
- Production build ID **`fNuMUIeBoSk6Alp4Idg2l`**.
- Health **200**; actual browser serves the new Schedule Class component.

API remains **60691**, unchanged cwd/start identity/client/guards, loopback4000, health **200**. Legitimate prior web NODE_OPTIONS retained; no DATABASE_URL passed to the new web process. Original local API administrative flags/tenant/production safeguards unchanged. No public binding or authorization change.

Previous known-good web remains intact at:

`/Users/rrishiraj/ActivityOS-backups/stage8b2ac-cutover-20261113T232428Z/resume-20261114T042237Z/candidate/apps/web`

Application-only rollback is prepared: stop only the verified new web listener, confirm port3000 free, start that retained directory's Next start command with preserved web environment, verify API/web health and preservation. Do not rebuild/overwrite the retained artifacts or restore the database. Rollback was **not needed or executed**. Fresh recovery backup remains retained; database restoration requires separate authorization and consideration of subsequent business writes.

## 7. Original non-mutating browser acceptance

Real Chromium against original3000/4000, all non-GET/HEAD/OPTIONS requests blocked by the harness:

| Entry/check | Result |
|---|---|
| Calendar toolbar | Schedule Class visible; shared dialog opens; one-time checked; recurring disabled; Cancel closes and restores focus |
| Empty8AM slot | Exact clicked organization-local date,8AM–9AM and Los Angeles timezone preserved; Escape restores slot focus |
| Class Group details | Correct active group preselected; unique date-effective active instructor selected; same dialog |
| Form interaction | Date/time controls update December1 summary and4:15–5:45PM preview; Tab/Shift-Tab wrap; Escape closes safely |
| Existing Calendar | Saved/projected session cards render; Generate Sessions UI absent |
| Group/schedules | Real workspace and recurring section load under the verified zero-mirror-drift precondition |
| Operational views | Students, Attendance, Absences, Credits, Bookings, Settings Hub and policy page load |
| Session details | Existing persisted session and read-only policy section load |

**Zero mutation attempts, zero browser page exceptions and zero unexpected API failures.** No final Schedule Class submission action was clicked; it was focused only to verify keyboard wrapping. No original session, attendance, absence, policy, credit or booking was created/modified.

Coverage limit: required-field/order submission validation and server DST errors necessarily involve the submit path, so they were verified **only in isolation**, not invoked on original. Successful creation/reload/double-submit behavior likewise tested only in isolation. Read-only view checks are not a new write-based attendance/absence/booking browser acceptance claim.

Evidence: `original-browser-results.json`, `original-schedule-class.png`, isolated `browser.log`/screenshots and retained Playwright output.

## 8. Legacy P0 containment

The original API process and all compiled files are unchanged. Re-inspected its compiled controller route metadata/delegate and generation handler without constructing a service or issuing a mutation request. POST `/api/v1/class-groups/:id/schedules/:scheduleId/generate` still delegates to the immediate HTTP410 handler with `LEGACY_SESSION_GENERATION_DISABLED` and no dependency access. Existing Calendar Generate action remains absent.

Actual HTTP410/no-session-write assertions were rerun against isolated API only. **No legacy-generation POST was sent to original.** Proof: `original-api-containment-proof.json`; old compiled file hashes unchanged.

## 9. Final preservation and limitations

Final complete comparisons passed:

- All **28 original datasets**, IDs, values, counts and canonical hashes unchanged; no unexpected sessions.
- All **19 successful checksums /21 migration rows**, complete original schema and **47 enabled protection triggers** unchanged; no migration applied.
- Schedules/versions/pauses, historical sessions/history, enrollment intervals, assignment rows, attendance, absences/historical policy associations, ledger and bookings unchanged.
- All310 captured existing client/archive files and928 retained original runtime artifact files unchanged. Fresh backup SHA/restore baseline remain valid.
- Existing original API/client unchanged; only authorized web replaced. Watcher12355 remains paused T. Test listeners3447/4547 stopped.
- Both original and restore enrollment/attendance integrity checks return zero violations.
- Source/HEAD preserved; this task only adds this repository report. No staging/commit/push, backup modification or public deployment.

Known accepted limitations remain: one-time conflict checking does not consistently cover all versioned Class Group/instructor projections, pauses or same-group/different-instructor overlaps. The UI makes no availability guarantee. In-flight duplicate prevention is not durable exactly-once idempotency; lost-response retries require checking Calendar rather than automatic resubmission. Existing one-time provenance default and compatibility-timezone behavior remain unchanged. Current mirror-synchronizing GET behavior is disclosed above. No backend hardening was included; these items remain separately scoped future work.

**Final GO: Stage8B.2B-C controlled local one-time Schedule Class cutover completed and verified. Schedule Class is active at http://127.0.0.1:3000. No remaining activation blocker. Public production readiness and recurring/conflict/idempotency backend work are not approved or claimed. Stop here.**
