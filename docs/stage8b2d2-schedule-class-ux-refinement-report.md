# Stage 8B.2D.2 — Schedule Class accessibility and interaction refinements

## Decision

**GO for isolated implementation acceptance. NO-GO for deployment under this task.** A separately authorized controlled local cutover is required. No recurring scheduling work was started.

Report completed for the November 16, 2026 client session. Evidence directories retain their creation timestamps; these are not administrator approval timestamps.

## Scope and audit findings

Reviewed the Stage 8B.2D.1 audit and screenshots, D0 autocomplete implementation/cutover reports, and the one-time scheduling implementation/cutover reports. Existing uncommitted D0 work was preserved. Main remains at `329f36f76d61e177425a883e5439307fdf9660cc`.

| Finding | Before | Implementation / result |
|---|---|---|
| UX01 / P1 | Placeholder contrast approximately 2.164:1 | Scoped Class Group/Instructor placeholder color `#64748b` on white, approximately 4.76:1. Browser tests measure computed placeholder and error contrast at all four widths. |
| UX02 / P1 | Errors lacked associations and first-invalid focus | Date, time subcontrols, entity inputs and DST resolution expose associated descriptions/invalid semantics. Submission focuses the first invalid field after rendering. Conditional API DST errors focus their resolution control; unknown API errors focus the error banner. Entered values remain intact. |
| UX03 / P1 | Instructor suggestions covered Cancel/Save at laptop/mobile sizes | Measured placement flips above when appropriate, otherwise constrains height. Only the option list scrolls; header/footer remain outside popup bounds. Placement responds to dialog/viewport scrolling, resizing and animation. |
| UX05 / P2 | Reversed time range surfaced only after submission | Early end-before-start feedback after time interaction, including an invalid summary and associated error. No silent time correction. |
| UX06 / P2 | Premature missing-assignment warning | Neutral class-selection guidance, assignment-loading feedback, then date-effective assignment guidance. |
| UX07 / P2 | Typed text without a selected ID had no accessible feedback | Feedback on blur/Tab or failed submission, without immediate errors while initially typing. Only explicit option selection supplies an identity. |
| UX08 / P2 | Redundant fixed-type controls and repeated instructions | Compact read-only One-time badge, unavailable Recurring label, shorter instructor guidance and summary. Existing six native time selectors remain. |
| UX09 / P3 | Small touch targets | Scoped coarse-pointer targets enlarged to at least 44 CSS pixels for controls, clear, close and suggestions. |
| UX11 / P3 | Initial focus landed on Close | Focus begins at Class Group, or Date when the group is preselected; launcher focus restores on close. |

UX04 remains: the existing 5 PM/6 PM default and backend past-time rules were not changed. UX10 remains: technical backend DST/conflict text is retained; no backend error-contract/copy redesign. UX08 is reduced rather than a replacement of the native time controls. No human timing study, screen-reader certification or claim of sub-30-second task performance is made.

The application currently supports a light visual theme. Tests also verify that an OS dark preference does not reduce its placeholder contrast; this does not introduce or certify a dark application theme.

## Components and files

Production changes for this stage:

- `apps/web/src/components/entity-autocomplete.tsx`: touched-state feedback, error association and bounded adaptive popup geometry. This component was already untracked D0 work; it was extended, not replaced with another selector.
- `apps/web/src/components/suggestion-placement.ts`: small deterministic geometry helper.
- `apps/web/src/components/schedule-class-dialog.tsx`: field/error semantics, first-invalid focus, early range feedback, initial focus and compact copy/type/summary.
- `apps/web/src/app/globals.css`: scoped contrast, popup layout, compact summary/type and touch-target rules.

Tests/support updated or added:

- `apps/web/src/components/entity-autocomplete.test.tsx`
- `apps/web/src/components/suggestion-placement.test.ts`
- `apps/web/src/components/schedule-class-test-utils.ts`
- `apps/web/src/components/schedule-class-dialog.test.tsx`
- `apps/web/src/components/class-sessions-calendar.test.tsx`
- `apps/web/e2e/schedule-class-refinements-isolated.spec.ts`
- `apps/web/e2e/schedule-class-isolated.spec.ts`
- `apps/web/e2e/class-sessions.spec.ts`
- `apps/web/e2e/legacy-generation-containment-isolated.spec.ts`
- `apps/web/playwright.schedule-class-isolated.config.ts`

The pre-existing Class Group test edits and D0/D0C/D1 documents remain present. Git status is not a stage-exclusive diff. No API, Prisma schema, migration, package dependency or lockfile change was made in this stage.

## Interaction and accessibility design

The popup stays inside the dialog DOM rather than using an out-of-dialog portal. Its geometry excludes modal heading and action areas, supports visualViewport changes, and translates measured coordinates into the animated dialog's local coordinates. Resize/scroll observers, requestAnimationFrame and animation callbacks are guarded/cleaned up. Active-option scrolling moves the option list, not the dialog.

Combobox/listbox relationships, explicit selection, Escape, arrows, Enter, Page Up/Down, bounded 25-result pages, abort/stale-request protection, mouse/touch and clear behavior remain. Paging buttons do not add intermediate Tab stops; keyboard paging remains available. Focus trapping ignores negative-tabindex elements. Suggestions never silently select the first match.

JSDOM has no real element geometry. A scoped test helper supplies dialog bounds in component tests; real browser geometry is not mocked. Original assertions were retained except assertions for the intentionally replaced fixed type radio controls.

## Verification

All commands ran in the isolated copied workspace, with original connection/preload variables excluded from unit-test invocation. Prisma generation was confined to the isolated workspace.

| Verification | Result |
|---|---|
| Full web unit suite | **233 passed**, 22 files |
| API unit suite | **173 passed**, 22 suites |
| Focused isolated PostgreSQL integration | **45 passed**: legacy generation containment 4, occurrence materialization 28, session APIs 13 |
| Focused Playwright, actual isolated API | **18 passed**, no skipped tests |
| Web ESLint | Passed |
| Web TypeScript | Passed |
| API TypeScript (repository API lint command) | Passed |
| API production build | Passed |
| Web production build | Passed, compiled against isolated API port 4547 |
| `git diff --check` and new-file whitespace review | Passed |

The full historical 221-test PostgreSQL suite was **not rerun**; it is not included in the 45-test claim. Existing historical results are not represented as new evidence.

Browser coverage includes toolbar, empty-slot and Class Group entry points; successful persisted scheduling/reload; unchanged API payload IDs; assignment default and explicit selection; real DST gap/ambiguity; legacy generator 410; bounded lookup paging/search beyond 25; cross-organization exclusion; mobile touch selection; cancellation without writes; error associations/first focus; blur feedback; active-option visibility; viewport resizing/scrolling; and keyboard-only completion.

Responsive profiles: desktop 1440×1000, laptop 1024×800, tablet 768×1024, mobile 390×844, plus a 390×620 → 768×740 resize case. Popup tests check footer nonintersection, action hit targets, internal scrolling and no horizontal overflow. Mobile suggestions and laptop error screenshots were visually inspected.

First browser run: 17 passed, one keyboard automation failure. Typing `0` into the native minute selector selected `01` by native type-ahead, so the summary correctly showed 2:01–3:01. Corrected the test to use Home for minute 00 and use Tab navigation through date/time controls. The targeted test passed, then all 18 passed against fresh synthetic fixtures. No production scheduling change was needed to make that test pass. The first-run log is retained.

## Isolation and evidence

Evidence directory:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d2-isolated-20261114T065642Z`

Main isolated database: `activityos_8b2a_schedule_d2_20261114t065642z`, cloned from the reviewed backup. Integration suites use additional guarded isolated clones. Synthetic organizations, 30 extra groups/instructors for lookup paging and newly scheduled sessions were created only in isolation. Fixtures and audit history are retained; no destructive cleanup was performed against the original or recovery database.

Evidence includes unit/build/lint/type/integration logs; `browser.log`, `browser-first-pass.log`, Playwright artifacts; `refined-*-suggestions.png` and `refined-*-error.png`; before-values/schema snapshots; protected artifact hashes; `preservation-digests.json`, `preservation-summary.json`; and a source comparison manifest. Snapshots contain business data and remain outside the repository. No credentials are included in this report.

## Original environment preservation

Read-only original identity: **activityos.public**, PostgreSQL **17.11**, cluster `7703460644745400354`; Demo Dance Academy organization `e0fbc43b-b467-4927-9b94-eaf4f8150195`, America/Los_Angeles.

Complete ordered row values, IDs/counts and SHA-256 digests match for all **28 application datasets**, plus the migration-history dataset. Current counts include 32 sessions, 36 session-history rows, 42 enrollments, 27 students, 6 groups, 6 instructors, 6 schedules/versions, 7 assignments, 10 attendance sheets, 31 attendance records and 50 attendance events. All three absences, historical policy links, three compatibility mappings and empty credit/booking ledgers are unchanged.

- 19 successful migration file checksums match; all 21 migration-history rows unchanged, including the two historical rolled-back rows.
- Schema inventory unchanged; all 47 protection triggers enabled and unchanged.
- 2,524 protected client/build/backup files have unchanged hashes.
- Original web PID 67971 / port 3000 and API PID 60691 / port 4000 retain their original start times and working directories; health reads succeed.
- Watcher PID 12355 remains paused. No original process was restarted.
- Copied original rows in the isolated clone also match their original before-values after fixture tests.
- Enrollment/attendance scope, transfer metadata, duplicate-active-enrollment and unvalidated-constraint checks return zero violations. This does not reconcile the previously documented enrollment discrepancy.
- No original writes, migrations, client regeneration, backup alteration, staging, commit or push occurred.

## Backend limits and cutover prerequisites

Backend contracts, timezone/DST semantics, assignment rules, generation containment and projection/materialization behavior are unchanged. Existing assignment/group-detail read paths may synchronize compatibility mirrors; mutation-capable paths were exercised only against isolated fixtures. This stage adds no conflict detection or server idempotency changes. Existing server errors remain authoritative; uncertain write outcomes retain the prior retry protections.

For a separately authorized local cutover: review/freeze the precise source and hashes (including pre-existing uncommitted work), rerun safety gates, take a fresh backup and verify isolated restoration, build a separate production candidate using the original intended API URL, and activate only the approved web runtime with a recovery plan. No database migration or original Prisma client regeneration is required by these UI changes. Preserve the API and paused watcher. Repeat read-only UI and preservation smoke checks; write acceptance remains isolated.

**Final: isolated verification GO; original activation awaits separate authorization.** No recurring scheduling implementation or public deployment is authorized or performed.
