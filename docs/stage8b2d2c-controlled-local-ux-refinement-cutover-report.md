# Stage 8B.2D.2-C — Controlled local UX refinement cutover

November 16, 2026 · America/Los_Angeles

**COMPLETED — GO for the controlled local pilot. Stage 8B.2D.2 refinements are active at http://127.0.0.1:3000.**

## Authorization and scope

Executed the repository owner's explicit attached authorization for source/preflight verification, a fresh restore-verified recovery backup, isolated verification, local web-only activation, non-mutating original browser smoke tests and application-only rollback if necessary. No further approval was requested for these authorized operations.

No application source was changed by this cutover. This report is the only new repository file created by the cutover itself. Existing uncommitted implementation/tests and prior reports remain preserved. No migration, schema change, original business write, original Prisma client generation/replacement, API restart, watcher resume, public deployment, Git staging/commit/push or recurring scheduling work occurred.

Evidence and activated candidate:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d2c-cutover-20261116T200525Z`

The `candidate/` subdirectory is the activated complete workspace. Private snapshots/logs/manifests/recovery artifacts remain outside the repository.

## Approved source and deployment scope

Branch **main**, HEAD **329f36f76d61e177425a883e5439307fdf9660cc** unchanged. Revalidated the Stage 8B.2D.2 source-comparison manifest against exact current bytes and compared the full source/dependency inventory against the active D0-C release. Reviewed the implementation report, UX audit, D0-C, B-C and legacy-containment cutover reports and actual source/tests/artifacts.

The final source export contains **360 files**, with SHA-256 per entry and Git revision in `source-manifest.json`. Non-documentation drift from the previously active release is confined to these 15 reviewed implementation/test files:

- `apps/web/src/components/entity-autocomplete.tsx`
- `apps/web/src/components/entity-autocomplete.test.tsx`
- `apps/web/src/components/suggestion-placement.ts`
- `apps/web/src/components/suggestion-placement.test.ts`
- `apps/web/src/components/schedule-class-test-utils.ts`
- `apps/web/src/components/schedule-class-dialog.tsx`
- `apps/web/src/components/schedule-class-dialog.test.tsx`
- `apps/web/src/components/class-sessions-calendar.test.tsx`
- `apps/web/src/components/class-group-management.test.tsx`
- `apps/web/src/app/globals.css`
- `apps/web/e2e/class-sessions.spec.ts`
- `apps/web/e2e/legacy-generation-containment-isolated.spec.ts`
- `apps/web/e2e/schedule-class-isolated.spec.ts`
- `apps/web/e2e/schedule-class-refinements-isolated.spec.ts`
- `apps/web/playwright.schedule-class-isolated.config.ts`

Only four of these affect runtime UI: EntityAutocomplete, suggestion placement, ScheduleClassDialog and scoped CSS. Other drift is tests/configuration. Pre-existing D0 changes are dependencies of the accepted implementation and were not discarded. API source/contracts, shared packages, package manifests, lockfile, Prisma schema and all migration SQL are unchanged. No new library is required.

The export excludes root/API/web credential templates and docker-compose.yml as in the reviewed prior cutovers. No .env files, dumps, private-key files or temporary logs are included. A scoped secret-pattern check of all exported files found no private keys, credential-bearing PostgreSQL URLs or recognized secret-token patterns. This is a bounded review, not an assertion that automated scanning proves the absence of every possible secret. Complete export and final 588 compiled artifact hashes are retained.

Verified explicit selected IDs, bounded lookup pages, stale-request guards, mouse/touch/keyboard selection, instructor assignment/date defaults and required Instructor behavior. The one-time POST payload, tenant scoping, timezone/DST handling, recurring versions and attendance/absence/credit/booking behavior remain unchanged. No migration or original client generation is required.

## Original environment preflight

Confirmed running API connection in memory without printing credentials:

- PostgreSQL container **activityos-postgres**, server **17.11**.
- Database/schema **activityos.public**, loopback host and PostgreSQL **5432**.
- Cluster identifier **7703460644745400354**.
- Demo Dance Academy **e0fbc43b-b467-4927-9b94-eaf4f8150195**, America/Los_Angeles.
- All **28 application datasets** plus migration history match the latest trustworthy Stage 8B.2D.2 complete-value baseline exactly; no intervening unexplained or legitimate data drift required acceptance.
- **19 successful applied migrations**, **21 history rows** including two retained historical rolled-back rows. All 19 repository checksums match; migration-directory inventory equals the successful applied set, so no migration is pending.
- Full schema inventory unchanged and **47 protection triggers enabled**.
- Current state includes 32 sessions, 36 session-history rows, 42 enrollments, 27 students, 6 groups, 6 schedules, 6 schedule versions, 6 instructors, 7 assignments, 10 attendance sheets, 31 attendance records, 50 attendance events and 3 absences. Historical policy links, ledger and booking tables preserved; credit/booking tables remain empty.
- Original web **67971:3000** and API **60691:4000** healthy, with verified working directories/start times. Watcher **12355** remains paused (`T`).
- **2,524 protected files** covering existing clients/builds/backups match their prior hashes. Existing deployed runtime artifact hashes separately captured. Final archive inventory comprises **22 pre-existing dump archives plus this task's fresh archive**; all 23 hashes match afterward.

Existing group-detail/assignment GETs may conditionally synchronize compatibility mirrors. Read-only preflight and postflight checks found zero applicable assignment/mirror mismatches, so their conditional writes match no rows in this current state. Complete timestamps/row values remain identical after browser navigation. This is a current-state precondition, not a claim that these legacy services are universally read-only.

## Fresh recovery backup and restore

Archive:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d2c-cutover-20261116T200525Z/activityos-public-20261116T200543Z.dump`

| Item | Result |
|---|---|
| Timestamp | 2026-11-16 20:05:43 UTC / **12:05:43 PM PST** |
| Custom archive size | **258022 bytes** |
| SHA-256 | **00b98f7da05fe9da6641459df0960f6c80049fec10a50d8be35eae942b4cfd5f** |
| Exported snapshot | `00000006-00001511-1` |
| Dump / archive listing | Exit 0; valid listing |
| Newly created isolated restore database | `activityos_8b2d2c_restore_20261116t200543z` |
| Restore exit | **0**; no unhandled SQL errors |
| Application datasets / migration rows | All 28 datasets and 21 history rows match complete values and IDs |
| Schema / triggers | Match; all 47 protection triggers enabled |

Held a REPEATABLE READ **READ ONLY** transaction open, set UTC/ISO serialization and exported its snapshot. Verified captured rows/schema in that snapshot, then ran:

```text
docker exec activityos-postgres pg_dump -U activityos -d activityos -n public -Fc --no-owner --no-acl --snapshot=<exported-snapshot>
```

Output used a new exclusively created filename. No archive was overwritten. Restore created a uniquely named empty database, preinstalled `btree_gist`, retained its public schema and omitted **only** the duplicate public-schema creation TOC entry:

```text
docker exec -i activityos-postgres pg_restore -U activityos -d activityos_8b2d2c_restore_20261116t200543z --exit-on-error --verbose --no-owner --no-acl -L <reviewed-filtered-list>
```

Full constraints/indexes/functions/enums/trigger definitions and enabled states match. The previously documented `absence_policy_notice_check` equivalent AND-parenthesis deparser difference was explicitly verified/normalized for comparison; no other schema difference accepted. Enrollment duplication, enrollment metadata/transfer scope, attendance scope and unvalidated-constraint checks return zero violations on both original and restore. This does not reconcile the separately documented enrollment discrepancy.

Evidence: `backup-details.json`, archive/filtered TOC lists, snapshot/backup stderr, `restore.log`, `restore-normalization.json`, `integrity-results.json`. No existing database was reused, reset, dropped or restored over.

## Candidate verification

Built a new complete pnpm monorepo with real local node_modules roots; all symlinks resolve within the candidate. Offline frozen-lockfile install with scripts disabled avoids implicit dependency/client setup and the prior Turbopack workspace-root failure. No lockfile or Next configuration change.

Explicit Prisma generation and validation ran only inside the inactive isolated candidate with an asserted isolated database connection. Generated schema bytes equal the unchanged approved schema; client hashes remained stable. The original API/client was never regenerated or replaced. Although the web release contains its own isolated-tested dependency tree, the API continues using its existing process/client.

Unit invocation excludes DATABASE_URL and build API URL/preload overrides. Candidate-local Node CLIs ran repository script commands. Isolated web build targeted API4547. After testing and stopping only the isolated 3447/4547 listeners, final web production build targeted **http://127.0.0.1:4000/api/v1**. Compiled JavaScript contains the intended API URL and no isolated4547 URL.

| Gate rerun for this cutover | Result |
|---|---|
| Full web unit suite | **233 passed**, 22 files |
| API unit suite | **173 passed**, 22 suites |
| PostgreSQL containment | **4 passed** |
| PostgreSQL occurrence materialization | **28 passed** |
| PostgreSQL session APIs | **13 passed** |
| Relevant PostgreSQL total | **45 passed** |
| Focused real-API Playwright | **18 passed**, no skipped cases |
| Web ESLint, web TypeScript | Passed |
| API lint/TypeScript, API build | Passed |
| Isolated web and final production web builds | Passed |
| Prisma validation, whitespace review | Passed |

All required gates passed without changing tests or source during this cutover. Prior implementation test failures remain historical evidence; they are not failures in this rerun. The historical full 221-test PostgreSQL suite and entire browser suite were not rerun; only the counts above are claimed.

Main isolated database: `activityos_8b2a_schedule_cutover_20261116t200525z`, cloned from the fresh verified restore. Separate newly named materialization/session databases use the existing isolation guards. Tests created synthetic organizations, 30 extra groups/instructors for paging and one-time sessions only in isolation. Fixtures and append-only histories are retained; no cleanup against original/recovery data.

The 18 browser cases exercise three entry points, successful one-time save/reload and exact IDs, instructor defaults, free-text invalidation, clear/reselect, mouse/touch/keyboard, page/search beyond25 with tenant isolation, live summary, DST gap/ambiguity, safe materialization, legacy410, contrast/errors, first-invalid focus, active-option visibility, placement/internal scroll, four widths and viewport resizing.

## Activation and application rollback

Activated only the affected web runtime:

| Runtime | Before | After | Outcome |
|---|---|---|---|
| Web, loopback3000 | PID **67971**, retained D0-C release | PID **30411**, new candidate | Healthy200 |
| API, loopback4000 | PID **60691** | **60691**, same start time/cwd/artifacts | Healthy200; not restarted |
| Watcher | **12355**, paused T | **12355**, paused T | Not resumed |

New web start: **2026-11-16 20:07:54 UTC / 12:07:54 PM PST**.

Command: candidate-local `node <candidate>/apps/web/node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000`, cwd `<candidate>/apps/web`. Build ID **8drm2F6_Tbc1Yfzlure2J**. Sole listener/cwd verified. Existing legitimate web NODE_OPTIONS retained; no connection credentials printed or embedded by this operation.

Immediately before SIGTERM, source/data/schema/client/archive/recovery/test/process gates passed, and other original database client connections were idle with no open transactions. Only old web PID67971 received SIGTERM. Verified port3000 free before startup. PostgreSQL, API and other services were not stopped. All 588 final artifact hashes still match after smoke tests.

**No rollback was needed.** Previous complete D0-C runtime/client/artifacts remain retained at:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d0c-cutover-20261114T061005Z/candidate`

Application-only rollback procedure: verify the failed release's exact listener PID/cwd, stop only that web process, wait for port3000 to be free, start the retained previous candidate with its recorded environment and the same local Next command, then verify web/API health and preservation. Preserve diagnostics. Do not restore the original database automatically; no database rollback is needed for these UI-only changes. Startup/health/preservation failure handling was included in the activation launcher.

## Actual local browser acceptance

Real Chromium against original web3000/API4000: **14 grouped checks, 71 successful API responses, zero mutation attempts, zero page errors and no unexpected API error responses**. A browser request guard aborts every non-GET/HEAD/OPTIONS request. No valid scheduling form was submitted.

- **Toolbar:** two single-field autocompletes, explicit mouse/keyboard selection and clear/reselect, validity and live summary; explicit instructor survives date change; cancel restores focus.
- **Empty slot:** exact date and8AM–9AM context; early invalid-time feedback; suggestions avoid actions; arrows/Enter, clear, two-stage Escape and launch-focus restoration.
- **Class Group:** correct preselection and date-effective instructor, invalidated free text, blur feedback/first-invalid focus, changed-group instructor, combobox/listbox association, Tab and modal focus wrap; cancellation only.
- **1440×1000, 1024×800, 768×1024, 390×844:** computed placeholder contrast ≥4.5:1, distinct selected text, action hit testing, popup/footer nonintersection, active option, readable associated error alerts, first-invalid focus, preserved valid values, no horizontal overflow and reachable cancel/actions.
- Existing Calendar cards and group recurring schedules render. Attendance, Absences, Credits, Bookings, Students, Settings Hub and read-only Active Policy load successfully. Group-detail requests also load schedules/policies through existing UI.
- Generate Sessions action remains absent. Original compiled controller delegates to the unchanged `ClassSessionsService.generateFromSchedule`, whose body throws Gone / `LEGACY_SESSION_GENERATION_DISABLED` before any dependency access. No original legacy POST was sent. Actual410/no-write behavior tested only in isolation.

Evidence: `original-browser-results.json`, original desktop/laptop/tablet/mobile popup screenshots, `original-autocomplete.png`, `legacy-containment-proof.json`, isolated screenshots and Playwright logs. Original mobile popup was visually inspected: suggestions appear above Instructor and both footer actions remain exposed.

Original responsive tests resize a desktop browser; real touch selection/coarse-pointer layout and full successful mutation/DST tests ran only in isolation. ARIA relationships, alert roles and focus are verified; actual screen-reader speech and full assistive-technology certification were not tested. Original forms exercised only invalid client-side submissions (no network mutation), selections and cancellation.

## Final preservation

Final comparison after all original navigation:

- All **28 application datasets**, every existing ID/column value/count and canonical SHA-256 unchanged. Migration-history dataset also unchanged.
- All **19 successful migration checksums**, **21 migration-history rows** and full schema unchanged; no migration executed or pending.
- All **47 protection triggers enabled** and definitions unchanged.
- Sessions/schedule versions, attendance/history, absences/historical policy associations, enrollments, instructor assignments, credits/ledger/bookings and organization/group policies unchanged.
- All **2,524 protected original/retained files** unchanged, including original clients and prior runtime artifacts. New candidate client hashes stable.
- All **23 archive hashes** unchanged (22 prior archives preserved, fresh recovery archive retained); restore still matches original baseline.
- Original API healthy and unchanged; new web healthy; watcher paused. No duplicate intended listeners.
- Git branch/HEAD and pre-existing source preserved; no staging, commit or push. Only this report added by the cutover itself.

Canonical dataset hashes/counts are in `preservation-digests.json`; algorithm is SHA-256 of each query's primary-key-ordered complete row array serialized using Python JSON with sorted keys, UTF-8, compact separators, ensure_ascii=False, plus a final newline. SQL sets stable UTC/ISO timestamp serialization. Complete snapshots and exact query are retained outside Git for reproducibility.

## Remaining limitations / final decision

Unchanged: existing time defaults, technical backend error messages, native time-control density, backend conflict-detection/exactly-once limitations and public authentication/RBAC readiness. No recurring scheduling or unrelated autocomplete work was added. The under-30-second scheduling target remains unproven without human usability testing. The historical empty-install replay limitation is not repaired by this UI cutover; no historical migration was edited.

**Final GO: Stage 8B.2D.2-C controlled local cutover completed and verified. The refinements are active in the original local pilot. No remaining cutover blocker, no rollback required. No public deployment or later milestone begun.**
