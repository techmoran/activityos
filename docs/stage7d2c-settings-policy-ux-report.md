# Stage 7D.2C — Settings and organization policy UX

Date: 2026-11-13. Repository: `/Users/rrishiraj/activityos`. Branch `main`; starting HEAD `53ce38c142beffc99191a10cda0ff6fd0d3ee979`.

## Outcome and save-failure evidence

Implemented and verified in isolation. **Not deployed to the original application.**

The user reported that nothing happened and no error appeared. The previous organization form's `Create future policy version` action ran `review()`: it displayed a separate confirmation region farther down the page. It did not send a POST. Only `Confirm policy change` performed the write. The prior cutover's read-only browser evidence also recorded zero POSTs after the first action. This is a verified misleading first-action workflow, not evidence that the backend rejected a submitted valid policy. No failed user request, timestamp, payload or backend exception was available to prove an additional user-specific persistence failure.

The new modal has one `Create Policy` submission action. It validates local input, resolves the date/time using the backend's existing timezone utility, and calls the existing organization version-creation endpoint. It displays backend messages and field errors inside the still-open modal, preserves entered values on failure, and uses an in-flight lock and disabled controls to prevent duplicate submissions. A real browser recorded exactly one successful POST, then verified persistence after reload. Existing organization creation validation and mutation guards have not changed.

## Routes and UI

- `/settings`: six-card Settings Hub. Only **Absence & Make-up Policy** is a link. Organization Profile, Notifications, Payments, Users & Permissions and General Preferences are non-navigating **Coming Soon** cards.
- `/settings/absence-make-up-policy`: dedicated organization policy page; Settings sidebar highlighting and a return link are retained. Existing `/settings` links remain valid and now open the hub.
- Active Policy: current version, credits, notice hours, effective period, explicit Active badge and server observation time.
- Scheduled Policies: future versions, separate bounded pagination and Scheduled status.
- Policy History: closed previous versions, effective intervals, read-only rules and no edit/delete controls.
- `+ New Policy`: existing modal infrastructure, native calendar date and minute-resolution time inputs, organization timezone label, integer notice hours 0–8760, credits checkbox, Create and Cancel. Other supported rule defaults remain explicit: ABSENT/EXCUSED, one credit, 30 days/720 elapsed hours.
- Server-time-based refresh at the next effective boundary (at most 60 seconds), manual refresh and tab-return refresh. Timers/listeners/requests are cleaned up. Activation is a classification change, not a write. Browser verification captured identical complete policy-version responses before and after the effective-time transition.
- Existing explicit legacy-version approvals remain available in a separate collapsed advanced section; no historical rules are edited.
- Absence Management still links to Settings and does not contain a duplicate editable organization form. Class Group override/inheritance forms retain their existing review workflow. Class Session policy remains read-only; recorded absences retain their original policy.

## API additions and compatibility

No Prisma schema changes or migration were introduced in this stage.

1. `GET /api/v1/organization/credit-policy/effective-instant?date=YYYY-MM-DD&time=HH:mm[&resolution=EARLIER|LATER]`
   - Organization comes from existing context, timezone from its existing database field.
   - Reuses `resolveLocalDateTime` in `class-sessions/session-time.ts`; no independent frontend timezone arithmetic.
   - Returns server `asOf`, `timeZone`, and RESOLVED (instant), AMBIGUOUS (earlier/later), or NONEXISTENT.
   - Spring gaps cannot be submitted; folds require explicit Earlier/Later selection. Past effective instants are rejected by the UI and remain subject to existing authoritative POST validation.
2. Existing `GET /api/v1/organization/credit-policy` retains `asOf`, `current`, `upcoming`; adds `scheduled` and `history`, each `{items,pagination}`. Query: `scheduledPage`, `historyPage`, `pageSize` (10/25/50; default 25). Each bucket is filtered and counted before database pagination in one repeatable-read, READ ONLY transaction using one server timestamp. Stable effectiveFrom/id ordering. Current and paged versions include existing legacy approval information.
3. Existing `POST /api/v1/organization/credit-policy-versions` and its payload, organization locking, closure/append semantics and local development guard are unchanged. No authentication/RBAC claim is added.

A new future version may close the prior open interval through the already-approved lifecycle; it does not rewrite rule values or reassign historical absence references. The new page requires the extended read response, so API and web must be released together.

## Files changed in this stage

These are incremental changes over the existing uncommitted Stage 7D work; the broader working tree also contains preserved earlier changes.

API:
- `apps/api/src/credit-policies/policy.dto.ts`
- `apps/api/src/credit-policies/group-policy.controller.ts`
- `apps/api/src/credit-policies/group-policy.service.ts`
- `apps/api/test/organization-policy-ux.e2e-spec.ts` (new)

Web:
- `apps/web/src/app/settings/page.tsx`
- `apps/web/src/app/settings/absence-make-up-policy/page.tsx` (new)
- `apps/web/src/components/settings-hub.tsx` (new)
- `apps/web/src/components/organization-policy-panel.tsx` (new)
- `apps/web/src/lib/organization-policy.ts` (new result types)
- `apps/web/src/components/credit-policy-panel.tsx` (compatible wrapper; group implementation retained)
- `apps/web/src/app/globals.css`
- `apps/web/src/components/organization-policy-panel.test.tsx` (new)
- `apps/web/src/components/credit-policy-panel.test.tsx`
- `apps/web/src/components/credit-issuance-panel.test.tsx`
- `apps/web/src/components/credit-management.test.tsx`
- `apps/web/e2e/settings-policy-isolated.spec.ts` (new)
- `apps/web/playwright.settings-isolated.config.ts` (new, no automatic runtime startup)
- `apps/web/e2e/credit-policy-isolated.spec.ts` (existing policy-browser scenarios updated for hub/modal; group, session and absence assertions retained)
- This report.

## Isolation and browser verification

Evidence directory: `/tmp/activityos-7d2c-20261113T081321Z` (local temporary evidence; retain/copy if durable archival is needed).

Fresh isolated PostgreSQL 17.11 database: `activityos_7d2c_test_20261113t081321z`. A consistent read-only source dump was restored with the previously verified procedure (preinstalled btree_gist; omit only duplicate public-schema creation). All original source rows matched before synthetic fixtures were created. No migration was required or applied in this task.

Builds, Prisma generation and tests ran in a separate copied workspace beneath that evidence directory. Integration suites used separate newly named, guarded test databases, never `activityos` or a retained recovery database. Retained inactive isolated templates supplied existing regression schemas; the new picker/browser suite used the fresh original clone. No original schema, client or process was replaced. Synthetic fixtures and their audit history were retained; audit triggers were not disabled or bypassed.

Isolated API bound to `127.0.0.1:4537`, isolated production web to `127.0.0.1:3437`. Browser tests reject access to protected ports 3000/4000. Responses were real HTTP/API/PostgreSQL responses, not mocked. Browser timezone Asia/Tokyo deliberately differed from organization America/Los_Angeles.

Four browser tests passed:
- Hub, five disabled Coming Soon destinations, dedicated navigation/direct reload, hidden-until-open modal, cancel, one-click successful save, exact organization-local-to-UTC payload and persistence.
- Real Scheduled → Active → History transition at server effective time, unchanged version rows during activation, inherited Class Group effective rules, no history edit/delete actions.
- Real HTTP 409 displayed in the form; spring-forward nonexistent time rejected; fall-back ambiguity explicitly resolved to the later UTC instant.
- Existing group override and return-to-inheritance workflow, future effective resolution, read-only session policy, unchanged recorded absence policy/rules and links.

The first browser run passed the time-boundary scenario but its second test selected Next.js's route-announcer alert as well as the form alert. The assertion was scoped to the modal; both tests then passed with a fresh synthetic organization. This was a test-selector correction, not suppressed application feedback. Existing policy browser scenarios also passed. Desktop and 390px mobile screenshots were visually inspected; tables remain horizontally scrollable where needed.

## Tests and builds

All executed against the isolated workspace/databases:

| Check | Result |
|---|---|
| Web unit suite | 19 files, 199 tests passed |
| API unit suite | 21 suites, 172 tests passed |
| New policy picker/state PostgreSQL integration | 9 passed |
| Existing hierarchical-policy PostgreSQL integration | 21 passed |
| Credit issuance / lifecycle PostgreSQL integration | 29 / 20 passed |
| Absence requests PostgreSQL integration | 24 passed |
| Booking cancellation / attendance / booking API PostgreSQL integration | 34 / 27 / 36 passed |
| Total selected PostgreSQL integration tests | 200 passed |
| Real API Chromium browser tests | 4 passed |
| Web TypeScript and ESLint | Passed |
| API lint / TypeScript | Passed |
| API production build | Passed |
| Web production build | Passed; both Settings routes included |
| Prisma validation | Passed, 6.19.3 |
| Git whitespace checks | Passed |

Integration logs include intentional synthetic failure/rollback exceptions in negative tests; the suites passed. This is selected relevant regression coverage, not a claim that every repository browser or PostgreSQL suite was run. The web production build used only the isolated API URL.

## Original environment preservation

Verified through read-only repeatable-read transactions:

- `activityos.public`, PostgreSQL **17.11**, organization Demo Dance Academy `e0fbc43b-b467-4927-9b94-eaf4f8150195`, America/Los_Angeles.
- All **28 application datasets** and all **21 migration-history rows** matched complete pre-task IDs and values. All **19 successful migration checksums** match repository files. No new migration, no pending deployment in this stage.
- Full catalog inventory (columns, constraints, indexes, functions, triggers) unchanged; **47 protection triggers enabled**.
- Original 32 sessions, 36 session-history records, 42 enrollments, 3 absences, 10 attendance sheets, 31 attendance records and 50 attendance events unchanged. Credit/booking tables remain empty. Organization policy remains its original disabled v1; group policy tables remain empty.
- All **254 captured Prisma client files** across repository and active release trees unchanged. All **18 captured backup archives** unchanged.
- Original API PID **27824** on port 4000 and web PID **27577** on port 3000 retained their start times and listeners. API health HTTP 200. Watcher **12355 remains paused (T)**.
- All cloned original rows also remain identical after isolated synthetic testing; only new fixture rows were added in that browser database.

Canonical preservation serialization: query each complete row using PostgreSQL `to_jsonb`, order rows by primary-key ID under UTC/ISO read-only transaction settings; Python `json.dumps(rows, sort_keys=True, separators=(',', ':'), ensure_ascii=False) + '\n'`, UTF-8, SHA-256. NULL is JSON null. Both full JSON values and hashes were compared, not counts alone. Exact source SQL, before-values, per-table hashes and summary are retained in the evidence directory as `query.sql`, `original-before.json`, `original-preservation.json`, `schema-query.sql`, `schema-before.json`, `preservation-summary.json`, and `clone-preservation.json`.


### Before/after dataset hashes

Every count and hash below is identical before and after.

| Dataset | Before = after rows | Before = after SHA-256 |
|---|---:|---|
| `_prisma_migrations` | 21 | `971c126f3f2713aa296831e16d93c0f13bb57784c8886a146608d57ab92d37ba` |
| `absence_make_up_events` | 6 | `7105062dfc988c4bed0ade1b4be15d7ac6ce9c6bd17ce578879cc9d0d982591b` |
| `absence_requests` | 3 | `b430e776e9ec90b7fd6e7d2104f87519ed49e6b9c6b9c419fafdc97ea4075d36` |
| `attendance_events` | 50 | `88a68c44d9b605b876221ed1f53a2a0b43cd684ea74009bab00b9fa3c446a6e5` |
| `attendance_records` | 31 | `ddc232c44b5234a8b21e7b165069bd333b0d8c9b911134fc02d80bf729ff951a` |
| `attendance_sheets` | 10 | `a3b6c3df72f0e9235e672aff1c7b4750d42938ffae99d970523845524d6a3862` |
| `class_group_instructor_assignments` | 7 | `1ebfdb8175e401af97c206f8201c19eb006481155d21329fb0acfec179f04c9e` |
| `class_group_make_up_compatibilities` | 3 | `5da474b10f16b7b561d65395b667e70bed023eef34dfc078f19f51a21a11d9c5` |
| `class_group_make_up_policy_events` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `class_group_make_up_policy_versions` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `class_groups` | 6 | `0849a160103f9e4581204884503dbbf834821c7161b24f3b1b86615c66236419` |
| `class_session_history` | 36 | `0d40ee9f605b0aa3d2907e05d8c34ce8cfebb562936d513fa0b9ac578c24a815` |
| `class_sessions` | 32 | `a3ce42f4bfd0c6dd78cecad34c820f9b39bbdd61b78e5ba569482f68c557b0ee` |
| `credit_transactions` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `enrollments` | 42 | `aa5e9794b903ec8afbf98e23cf70684b094db3f407525ec3d7bd2c7565965547` |
| `instructors` | 6 | `3604bc77c77cc1c527aedfb63bf0689909001a41101a1dc3d07a93d242490ba1` |
| `legacy_credit_policy_approvals` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_events` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_records` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_booking_events` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_bookings` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_credits` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `organization_make_up_policy_versions` | 1 | `1e014ccaabf3956481b9c83540c5ac2e27f2c524988944ddcd42a52a0c863cff` |
| `organization_timezone_versions` | 1 | `77b510f84fb6bddf89a33807396dac8f27e14a6d600e3f90302855e25748f467` |
| `organizations` | 1 | `adb252335d187fa2a2c76a146fa818d6b9e964e5cb5b4fdd724789364d0280e3` |
| `recurring_schedule_pauses` | 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `recurring_schedule_versions` | 6 | `7c1f0c0513f99454fa80e04b9544314a7dedf8262c1577c782bba338eef849d9` |
| `recurring_schedules` | 6 | `7cd90b8f7c7a29426031d3214d976bc24a64bc2ab6fef2293c1e1ef946db4ec6` |
| `students` | 27 | `a85c5c9b9acb96b0e37d2b1f39a62d56f3e1803f592cb550d1a4ba2dad595210` |

## Local deployment requirements and remaining limits

Ready for review and a separately authorized local API/web release. Do not expect the original running app to show this UI yet: it continues serving the Stage 7D.2B frozen release.

A later cutover should capture a fresh baseline/backup, package the reviewed API and web changes together, build against the intended local API URL, use the established compatible Prisma client, restart only the intended runtimes in an authorized maintenance window, then verify GET state, hub/deep links and preservation. This stage needs **no migration** and no historical-data repair. Original policy creation must be an explicit administrator business action, not a smoke-test write.

Original Maya absence/policy associations have not changed. A future policy applies to newly recorded absences selected after that boundary; it cannot retroactively enable the earlier absence. Existing local-development mutation guards remain in effect and are not production authentication/RBAC. Five Settings destinations intentionally remain Coming Soon.

No staging, commit, push, original runtime restart, watcher resume, original Prisma replacement, original data write or deployment occurred. Existing uncommitted Stage 7D.1B/1C, migration SQL, cutover documentation and unrelated work were preserved. Stop after isolated verification.

Task-owned isolated API/web process groups were stopped after browser verification. Isolated databases and evidence were retained; original processes were not touched.
