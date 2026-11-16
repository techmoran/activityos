# Stage 8B.2D.0-C — Controlled local autocomplete cutover

November13, 2026 · America/Los_Angeles. **COMPLETED — GO for the controlled local pilot. Schedule Class autocomplete is active at http://127.0.0.1:3000.**

## 1. Authorization and scope

Executed the owner's explicit attached authorization to verify the approved Stage8B.2D.0 source, establish a fresh restore-verified recovery backup, rebuild/test in isolation, activate only the required local web runtime and run non-mutating original acceptance/preservation checks.

Only the Schedule Class selection experience was activated. No application source was changed in this cutover. This report is the only new repository change from the cutover operation itself. Existing uncommitted autocomplete work remains uncommitted. No backend, API contract, other entity screen, schema, migration, recurrence, conflict/idempotency logic, original Prisma client or authorization behavior was changed.

Evidence/candidate directory:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d0c-cutover-20261114T061005Z`

The `candidate/` subdirectory is the new release; the remaining files retain private snapshots, source/artifact/client/archive hashes, restore evidence, test logs and browser acceptance results. No Git staging/commit/push or public deployment occurred.

## 2. Approved source and dependency verification

Branch **main**, HEAD **`329f36f76d61e177425a883e5439307fdf9660cc`**. Verified all ten implementation/test file hashes against Stage8B.2D.0's isolated evidence:

- `apps/web/src/components/entity-autocomplete.tsx`
- `apps/web/src/components/entity-autocomplete.test.tsx`
- `apps/web/src/components/schedule-class-dialog.tsx`
- `apps/web/src/components/schedule-class-dialog.test.tsx`
- `apps/web/src/components/class-sessions-calendar.test.tsx`
- `apps/web/src/components/class-group-management.test.tsx`
- `apps/web/src/app/globals.css`
- `apps/web/e2e/class-sessions.spec.ts`
- `apps/web/e2e/legacy-generation-containment-isolated.spec.ts`
- `apps/web/e2e/schedule-class-isolated.spec.ts`

Compared the full source/dependency graph with the currently deployed Stage8B.2B-C release: exactly these ten non-documentation differences; no unrelated source drift accepted. Full candidate manifest **353 entries**, with exact per-file SHA-256 and HEAD. Schema, migration SQL, API source, package manifests, lockfile, shared package and existing LookupSelect are unchanged. New production dependency graph is the existing ScheduleClassDialog → EntityAutocomplete plus existing management API/type imports and React. No library added, no change to other directory selectors.

Runtime export excludes `.env.example` at root/API/web and `docker-compose.yml`, following the reviewed credential-template/local-configuration exclusion policy. No credential-containing environment file is exported. Connection credentials were inspected only in memory and never printed.

Actual source inspection confirmed generic single-input autocomplete, explicit record/ID selection, edit/clear identity invalidation,180ms remote-search debounce, cancellation/generation guards, one bounded25-record page, loading/empty/error states, required/optional validity and combobox/listbox semantics. Class Group and Instructor integrations retain the same one-time JSON API contract and assignment/date rules. Recurring remains disabled; no migration or original client generation is required.

## 3. Original environment preflight

Verified the actual API connection and SELECT-only database identity:

- Container **activityos-postgres**, PostgreSQL **17.11**.
- **activityos.public**, loopback PostgreSQL5432, cluster **7703460644745400354**.
- Demo Dance Academy **e0fbc43b-b467-4927-9b94-eaf4f8150195**, America/Los_Angeles.
- All **28 application datasets** match the latest Stage8B.2D.0/Stage8B.2B-C complete row-value baseline exactly. No intervening legitimate or unexplained drift.
- **19 successful applied migrations**, two retained historical rolled-back rows, **21 history rows** total. All19 successful checksums match repository SQL; no pending migration.
- Full schema unchanged; all **47 protection triggers enabled**.
- Sessions32/history36, enrollments42, groups6/schedules6/versions6/instructors6/organization1; attendance sheets10/records31/events50, absences3. Historical policies/associations, assignments/pauses, credit ledger and bookings unchanged; credit/ledger/booking tables remain empty.
- Original web **64059:3000**, original API **60691:4000**, both healthy/loopback. Working directories/start identities recorded. Watcher **12355 paused T**.
- **1845 existing protected files** fingerprinted, including original/retained clients, compiled artifacts and existing archives. Separately captured **931 current compiled runtime files** for rollback/preservation.

Existing Class Group detail/assignment GETs can synchronize compatibility mirrors. Before and after original browser navigation, read-only checks established **zero current assignment/mirror mismatches**. Their existing conditional update therefore matches no records. Every group timestamp/value and all other datasets remain unchanged afterward. This is a verified current-state precondition, not a claim that those GET services are universally side-effect-free.

## 4. Fresh recovery backup and isolated restore

New, non-overwriting archive:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d0c-cutover-20261114T061005Z/activityos-public-20261114T061026Z.dump`

| Evidence | Result |
|---|---|
| Timestamp | **2026-11-14 06:10:26 UTC** / November13, **10:10:26PM PST** |
| Format / size | PostgreSQL custom format, **258022 bytes** |
| SHA-256 | **`4b22a636d18ec8ef2cc34169fb90b653a862e6686a3edf3bb44d94319ac6ce13`** |
| Exported read-only snapshot | **`0000001D-000015FE-1`** |
| Dump / archive list | Exit **0**, valid listing |
| Fresh restore database | **`activityos_8b2d0c_restore_20261114t061026z`** |
| Restore | Exit **0**, no unhandled SQL errors |
| Data / migration history | All28 datasets and21 migration rows match completely |
| Schema / protection | Inventory matched,47 enabled triggers |

Dump used `docker exec activityos-postgres pg_dump -U activityos -d activityos -n public -Fc --no-owner --no-acl --snapshot=<exported-snapshot>`, writing an exclusively created new filename while holding the repeatable-read READ ONLY snapshot open. Row/schema baselines were verified inside that snapshot.

Restore used a uniquely created empty database, preinstalled `btree_gist`, its existing public schema and a TOC list omitting only the duplicate public-schema creation entry. `pg_restore --exit-on-error --verbose --no-owner --no-acl -L <filtered-list>` succeeded. No existing database/schema/archive was dropped, overwritten or reset.

All columns, constraints, indexes, functions, enums and trigger definitions/states matched. The previously documented semantically identical `absence_policy_notice_check` AND-parenthesis deparser normalization was verified explicitly; no other schema mismatch accepted. Enrollment/attendance integrity checks return zero violations in both original and restore.

Archive and restore evidence: `backup-details.json`, `archive.list`, `restore.list`, `restore.log`, `restore-normalization.json`, snapshot/dump stderr. **22 archive checksums** verified in `archives-verified.json`:21 existing archives preserved plus this fresh archive retained. No original database restoration was attempted.

## 5. Candidate build and isolated verification

New complete pnpm workspace with real workspace-local node_modules roots; every dependency symlink stays inside the candidate. Offline frozen-lockfile install with scripts disabled. No cross-workspace dependency shortcut, Turbopack root expansion or implicit install/postinstall.

Explicit Prisma6.19.3 generation occurred **only inside the inactive isolated candidate**, targeting its asserted fresh test connection. Its generated schema equals the unchanged approved/deployed schema. Original/active client files were not regenerated, replaced or switched. Candidate client hashes stayed stable through tests/builds/activation; original API continues using its existing client/process.

Unit-test environment omits DATABASE_URL and build API overrides. Candidate-local Node CLIs ran existing scripts' commands. Isolated web build used API4547; after stopping test listeners, final production web build used **http://127.0.0.1:4000/api/v1**. Production JavaScript contains the intended URL and autocomplete controls, with no isolated4547 URL. Final compiled files hashed and rechecked.

| Gate rerun during this cutover | Result |
|---|---|
| Full web unit suite | **223 passed**,21 files |
| API unit suite | **173 passed**,22 suites |
| PostgreSQL legacy containment | **4 passed** |
| PostgreSQL safe occurrence materialization | **28 passed** |
| PostgreSQL session APIs / one-time creation | **13 passed** |
| Current relevant PostgreSQL total | **45 passed** |
| Focused real-API Playwright | **10 passed** |
| Web ESLint; API lint/TypeScript | Passed |
| Web TypeScript; API build | Passed |
| Isolated and final production web builds | Passed |
| Prisma validation and whitespace | Passed |

Coverage is deliberately explicit: the prior implementation's **221 PostgreSQL tests** remain reviewed evidence for unchanged backend code; this frontend cutover **reran45 directly relevant session/containment tests, not all221**. Historical migration-dependent/other domain suites were not replayed. No migration or application-schema change was performed, even for this cutover's test setup. Restoring/cloning existing verified schemas is distinct from applying new migrations.

Main test database: **`activityos_8b2a_schedule_cutover_20261114t061005z`**, cloned from the fresh verified restore. Additional freshly named session/materialization databases use the existing explicit isolation guards. Synthetic tenants/records and append-only audit histories retained; no write test targeted original or recovery data.

Ten real-API browser cases passed unchanged: existing desktop/mobile containment, actual one-time save plus safe materialization, toolbar/slot/date-time/summary, group preselection/save/reload with exact IDs, real DST gap/LATER behavior, mobile layout, keyboard/free-text/clear/Escape, actual touch selection and bounded case-insensitive lookup beyond the first25. Thirty extra synthetic groups/instructors exercise pagination; original-organization groups are absent from synthetic tenant searches. No production mock data.

Unit tests additionally cover out-of-order/unmounted responses, loading/no-results/errors, disabled and required/optional generic behavior, explicit instructor preservation across dates, invalid identity after editing/clearing, exact ID payload, duplicate-submit prevention and uncertain-response recovery. Existing creation DTO still **requires an instructor**; no optional instructor behavior was invented in Schedule Class.

No required verification failed during this cutover. The prior implementation's corrected test-selector findings remain historical report evidence, not new failures. The broad old browser suite was not run wholesale; ten focused cases and relevant current regressions are the actual coverage claimed.

## 6. Runtime activation and rollback readiness

Every source, data/schema/history/trigger/client/archive, recovery, process and test/browser gate passed immediately before maintenance. No active foreign client transaction remained. No migration, original client generation or API restart was required.

Only verified web PID **64059** received SIGTERM. Confirmed port3000 free, then launched the verified candidate:

- New web PID **67971**, sole **127.0.0.1:3000** listener.
- Start **2026-11-14 06:16:04 UTC** / November13, **10:16:04PM PST**.
- Cwd: `…/stage8b2d0c-cutover-20261114T061005Z/candidate/apps/web`.
- Command: candidate-local `node <next>/dist/bin/next start --hostname 127.0.0.1 --port 3000`.
- Build ID **`U3V01z7JU_NgK2vZMEQdc`**.
- Health **200**; actual browser renders new single-field autocompletes.

Original API remains **60691**, unchanged start/cwd/client/environment/guards, loopback4000, health **200**. Watcher **12355 remains paused T**. Legitimate web NODE_OPTIONS preserved; new web environment contains no DATABASE_URL. No unrelated process, PostgreSQL or API shutdown occurred; no duplicate listener or public binding.

Previous known-good web retained intact:

`/Users/rrishiraj/ActivityOS-backups/stage8b2bc-cutover-20261114T050855Z/candidate/apps/web`

Prepared application-only rollback: stop only the verified new web PID, confirm port3000 free, start retained directory's existing Next command with preserved environment, verify both health endpoints and data/client/archive preservation. The launch procedure includes this rollback for activation failure. **No rollback was needed or executed.** Never automatically restore the original database; subsequent business writes would make a restore potentially lossy and require separate approval.

## 7. Original non-mutating autocomplete acceptance

Real Chromium against original3000/4000 with all non-GET/HEAD/OPTIONS requests blocked. No final Schedule Class action clicked; it was only focused for keyboard-wrap inspection.

| Area | Verified result |
|---|---|
| Calendar toolbar | Exactly one Class Group and one Instructor autocomplete input, no second entity select; mouse selection, clear/reselect and summary update; Cancel restores launcher |
| Instructor | Date-effective active default displayed; explicit alternative selected by name and preserved across a date change; required semantics retained |
| Empty slot | Exact clicked organization-local date and8AM–9AM retained; keyboard ArrowDown/ArrowUp/Enter selection; clear; Escape closes suggestions before dialog and restores slot focus |
| Class Group details | Exact group preselected; correct assignment default; changing group recalculates default; editing selected name invalidates ID and resets summary |
| Identity validation | Required custom validity true for selected records; nonempty unselected text becomes invalid; verified without submitting original form |
| Accessibility | Labelled combobox/listbox/option, expanded/controls/active-descendant state, required flag, Tab dismissal, visible focus styling and modal Tab wrap |
| Calendar/regressions | Existing saved/projected cards, group workspace/recurring section, Students, Attendance, Absences, Credits, Bookings, Settings Hub and policy page load |
| Containment | Generate Sessions UI absent, recurring option disabled |

**Zero mutation attempts, zero browser page exceptions and zero unexpected API errors.** Both tested Class Group IDs are recorded in `original-browser-results.json`, along with API read status evidence. Screenshot: `original-autocomplete.png`.

Coverage limits: original free-text identity was checked through DOM validity/summary only; rejection on final submit, successful creation, server DST rejection and exact creation payloads were tested only in isolation. Actual touch selection was tested in isolated Chromium; original smoke used mouse/keyboard. DOM semantics and focus behavior are not a claim of a full screen-reader/browser accessibility certification.

## 8. Legacy P0 containment

API60691 and its compiled files never changed. Re-inspected original compiled controller route/delegate and service function without constructing a service or making an original mutation request. POST `/api/v1/class-groups/:id/schedules/:scheduleId/generate` still reaches the immediate HTTP410 `LEGACY_SESSION_GENERATION_DISABLED` handler with no dependency access. Test-only historical generator is not a production import.

Actual HTTP410/no-session-write assertions passed on isolated API. **No legacy-generation POST was sent to original.** Proof: `original-api-containment-proof.json`; unchanged original runtime artifact hashes.

## 9. Final preservation

Post-activation and post-browser complete comparisons passed:

- All **28 original datasets**, every ID/column value/count/canonical SHA-256 preserved. No unexpected sessions, attendance, absences, credits or bookings.
- All **19 successful checksums /21 migration rows**, entire original schema and **47 enabled protection triggers** unchanged. No migration applied.
- Existing schedules/versions/pauses/assignments, historical policy associations, enrollments and unresolved enrollment discrepancy preserved without reconciliation/reclassification.
- All **1845 previously protected files** unchanged; all **931 retained current-runtime artifact files** unchanged; final candidate compiled/client hashes stable.
- All21 existing archives intact and fresh recovery archive retained;22 archive SHA-256 checks passed.
- Original API/client unchanged; only authorized web replaced. Both healthy, local administrative flags/tenant safeguards unchanged. Watcher remains paused; isolated listeners3447/4547 stopped.
- Original and restore enrollment/attendance integrity checks return zero violations.
- HEAD/source frozen hashes unchanged, no Git stage/commit/push, no original business write or public deployment.

Canonicalization: repeatable-read READ ONLY SQL with UTC/ISO serialization, rows ordered by primary key, sorted JSON keys, compact UTF-8 JSON plus newline and SHA-256. Full row equality checked in addition to hashes/counts. Per-dataset details: `preservation-digests.json`; summary/identity/restore/trigger/artifact evidence: `final-summary.json` and adjacent retained inventories.

## 10. Remaining limitations and decision

Existing backend conflict completeness, durable exactly-once idempotency, recurring scheduling and other ActivityOS selectors remain unchanged and separately scoped. Lost create responses still require checking Calendar rather than automatic retries. Existing mirror-synchronizing GET behavior remains conditional as described above. No public authentication/RBAC readiness claim.

No remaining local activation blocker. Broader historical PostgreSQL suites and whole-browser/screen-reader coverage were not represented as newly executed. No broader UX audit or recurring scheduling work began.

**Final GO: Stage8B.2D.0-C controlled local cutover completed and verified. Class Group and Instructor autocomplete are active in Schedule Class in the original local pilot. Stop after this report.**
