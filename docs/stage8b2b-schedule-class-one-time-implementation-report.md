# Stage 8B.2B — Schedule Class: one-time scheduling

November 13, 2026 · America/Los_Angeles. **Implemented and verified in isolation. Not deployed.**

## Outcome and scope

One reusable `ScheduleClassDialog` replaces Calendar's embedded one-time creation form and is also used directly by Class Group details. Existing edit, cancellation, rescheduling, materialization, attendance, absence, credit and booking implementations remain unchanged. Recurring scheduling is visibly unavailable; the deployed Stage8B.2A-C bulk-generation containment remains intact.

**GO to prepare a separately authorized controlled local cutover of this frontend change. NO-GO to deploy under this task's authorization, enable recurring creation, or claim public-production readiness.** Known backend limitations below are unchanged and must accompany pilot acceptance.

## Files changed in this milestone

| File | Change |
|---|---|
| `apps/web/src/components/schedule-class-dialog.tsx` | New shared one-time dialog, local-date/time fields, date-effective assignment default, validation, summary, focus management and create request |
| `apps/web/src/components/schedule-class-dialog.test.tsx` | Focused dialog, DST/error, assignment-boundary, submission-lock, uncertain-outcome and accessibility tests |
| `apps/web/src/components/class-sessions-calendar.tsx` | Toolbar/slot/deep-link creation uses shared dialog; navigate to created date's week, clear hiding filters and refresh on success |
| `apps/web/src/components/class-sessions-calendar.test.tsx` | Preserve existing click-to-create and containment assertions with new accessible controls and authoritative assignment fixture |
| `apps/web/src/components/class-group-management.tsx` | Active group Schedule Class action, shared dialog with preselected group, refresh saved-session list and direct link to created class |
| `apps/web/src/components/class-group-management.test.tsx` | Group context, assignment, cancellation without mutation and launch-focus restoration |
| `apps/web/src/app/globals.css` | Scoped dialog styling, responsive time controls, compact type selector, readable summary and sticky action row |
| `apps/web/e2e/class-sessions.spec.ts` | Adapt existing creation selectors/time controls; retain edit, cancellation and reschedule tests |
| `apps/web/e2e/legacy-generation-containment-isolated.spec.ts` | Adapt one-time selectors while preserving all real-API containment/materialization assertions |
| `apps/web/e2e/schedule-class-isolated.spec.ts` | New four real-API browser cases covering entry points, validation, persistence, DST and mobile |
| `apps/web/playwright.schedule-class-isolated.config.ts` | Explicit isolated-only seven-test suite; never starts/reuses original runtimes |
| This report | Implementation, verification, preservation and cutover requirements |

No backend source, DTO, API contract, package dependency, Prisma schema or migration was changed. Pre-existing uncommitted API, containment tests, Calendar changes and earlier reports were preserved. Source hashes for the eleven implementation/test/configuration files are recorded with Git HEAD in the private evidence manifest.

## Three entry points

1. **Calendar toolbar — Schedule Class:** organization-local today, explicit 5:00–6:00PM default, no silently selected class group. Disabled until organization/calendar context is available. Existing `action=create` deep link opens this same dialog without altering unrelated URL parameters.
2. **Calendar empty date/time slot:** selected local date and clock time; end defaults to exactly one hour later on the same date. Date-header creation retains the existing 5:00PM default. Existing event clicks still open their details. Slots that would run beyond midnight remain unavailable.
3. **Class Group details — Schedule Class:** exact active group preselected, organization-local today, same component and endpoint. The group remains visibly selectable. Saved-session list refreshes, with a direct Calendar/session-details link even when the selected date lies outside the group's existing 90-day list window.

Creation success closes the dialog and confirms “Class scheduled successfully.” Calendar moves to the resulting date's week and clears filters that could hide the created class. Group creation refreshes only its saved-session read path, without an additional class-group reload/mirror synchronization.

## Exact API integration and instructor semantics

Reuses **POST `/api/v1/class-sessions`**, unchanged:

```json
{
  "classGroupId": "<selected same-organization active group>",
  "instructorId": "<selected same-organization active instructor>",
  "sessionDate": "2027-02-16",
  "startTime": "16:15",
  "endTime": "17:45"
}
```

Only an explicitly selected DST resolution adds `ambiguousTimeResolution: "EARLIER" | "LATER"`. No UTC timestamp, organization ID, recurring rule, version, anchor, source occurrence or assignment mutation is sent. The server derives organization context, enforces active entity ownership and uses existing transaction/locking/conflict validation. No new guard or authentication behavior was introduced.

Class-group and instructor selectors reuse the bounded searchable/paged `LookupSelect` with ACTIVE lookups. A selected group is retained beyond the first lookup page; search/load-more remain supported by the existing component. Real browser search for original-organization Bharatanatyam groups returned no choices in the isolated synthetic organization, then searching the synthetic class selected it successfully. Existing API regression tests cover foreign group/instructor rejection.

Instructor is **required by the existing DTO**. Default is the unique active assignment from the existing read-only GET `/class-groups/:id/instructor-assignments`, evaluated on the selected date using `[effectiveFrom, effectiveTo)`. It never defaults from `ClassGroup.instructorId`. Changing date recomputes the default; an explicit instructor selection remains the provider's choice for this class only. Missing/ambiguous/inactive assignments or a failed assignment read require explicit active instructor selection. No permanent assignment is changed.

## Timezone, duration and DST

- Use the existing organization timezone, not the browser timezone. Organization-local today comes from `Intl.DateTimeFormat` with an explicit timezone.
- Date-only values remain `YYYY-MM-DD`; display labels use UTC only to format that date without shifting it. They are never interpreted as a browser-local instant.
- Explicit 12-hour hour/minute/AM-PM controls preserve minute precision, including non-hour durations. No automatic end-time changes occur after the initial one-hour default.
- Same-day end must follow start. A late start whose one-hour default crosses midnight leaves end unselected; overnight scheduling is not invented.
- Local date and `HH:mm` values pass unchanged to the existing server resolver. The frontend performs **no local-to-UTC conversion** and never shifts a nonexistent clock time.
- The server's DST-gap field errors are shown inline. Fall-back ambiguity exposes an explicit Earlier/Later selector only when requested by the API. Changing date/time clears the old resolution. Exact candidate instants from the server remain visible in its explanatory error.
- Real API verification: February16 4:15–5:45PM Los Angeles stored February17 `00:15–01:45Z`; March14 2027 2:30AM was rejected without shifting; November7 2027 1:15AM LATER stored `09:15Z`.

Future timezone-version semantics for one-time creation are still those of the existing backend compatibility timezone path. This milestone does not change that behavior or claim the recurring resolver's future-version semantics apply to one-time creation.

## Validation, errors and submission safety

Required active group, valid calendar date, valid start/end order and active instructor are checked before submission. Field errors appear near the relevant inputs; backend error text and structured fields remain visible. The summary updates immediately from the selected group/date/time/instructor and states “One class session will be scheduled.” Recurring is a disabled option marked Coming soon; there is no recurring payload or request path.

A synchronous ref lock plus disabled saving controls prevents duplicate in-flight submissions, including rapid double activation. During save the action says “Scheduling…”, inputs remain intact and closing is disabled. Server rejection keeps the dialog open and allows correction. Transport/response-parsing failure is explicitly treated as **unknown outcome**: repeat submission is disabled in that dialog, and the provider is told to close it and check Calendar before retrying. This is not durable idempotency or a guarantee against a deliberately repeated command after reopening.

Existing edit/reschedule/cancel forms and business validations are retained rather than rewritten into this creation-only component.

## Accessibility and visual verification

Named modal, labelled inputs/fieldsets, disabled recurring radio, live summary, alert errors, keyboard Tab/Shift-Tab containment, safe Escape dismissal and launch-focus restoration are implemented. Background scrolling is locked while open and restored on unmount. Saving disables dismissal. Controls use existing styles and native inputs/selects; no modal dependency added.

Real Chromium verified keyboard focus wrapping, Escape and restoration, context controls, cancellation without POST, and mobile width at390px. Mobile screenshot was visually reviewed. Type choices were tightened after the first visual pass to avoid inherited student-form column styling. Sticky primary/Cancel controls remain visible while the longer mobile form scrolls. Final screenshot: `schedule-class-mobile.png` in the evidence directory.

## Verification results

| Verification | Final result |
|---|---|
| Full web unit suite | **210 passed**, 20 files |
| API unit suite | **173 passed**, 22 suites |
| PostgreSQL: containment / legacy characterization / materialization / session APIs | **4 / 6 / 28 / 13 passed** |
| PostgreSQL: credit issuance / lifecycle / absences | **29 / 20 / 24 passed** |
| PostgreSQL: booking cancellation / make-up attendance / booking APIs | **34 / 27 / 36 passed** |
| Total selected PostgreSQL regression tests | **221 passed** |
| Real-API Playwright | **7 passed**: existing3 containment cases + new4 Schedule Class cases |
| Web ESLint; API lint/type check | Passed |
| Web TypeScript check and production build | Passed |
| API production build | Passed |
| `git diff --check`, including new source/test/report whitespace review | Passed |

Browser tests use the real isolated API and PostgreSQL responses, not response mocks. They cover all three launch contexts, required/time-order validation, live summary, scoped search, recurring disabled, cancellation without writes, focus, one POST on double activation, group save/deep-link/reload, actual DST errors/resolution, desktop/mobile containment, and safe single-occurrence persistence with attendance GET. The seven focused cases passed twice; the second run includes the final visual/uncertain-outcome refinements. The pre-existing broad `class-sessions.spec.ts` suite was updated for the new controls but was **not separately executed**; its broader fixture/selector acceptance is not claimed. Attendance/absence/credit/booking mutation regressions were exercised in PostgreSQL suites, not claimed as new full browser workflows.

Initial verification found test-only selector/type issues from renamed modal controls; these were corrected without removing assertions. One cancellation regression harness used an overlong database name: PostgreSQL truncated it and the suite's identity guard rejected it **before fixtures**. The failed isolated database/log was retained. A fresh shorter isolated name passed all34 cancellation cases, then attendance/booking regressions passed. No application/backend change or protected-database operation was used to address that setup failure. Final suites have no failures.

## Isolation and original-environment preservation

Private evidence/workspace:

`/Users/rrishiraj/ActivityOS-backups/stage8b2b-isolated-20261114T044550Z`

Main isolated database: **`activityos_8b2a_schedule_20261114t044550z`**, cloned from the previously verified recovery database. The original before-state equals that recovery's source snapshot exactly. Separate uniquely named databases were used for session/materialization and domain regressions, respecting their existing identity guards. Fixtures and append-only audit history were retained; no audit protections disabled and no existing database overwritten or removed.

Candidate is a complete separate workspace. Dependencies installed once with `pnpm install --offline --ignore-scripts --frozen-lockfile`; explicit Prisma generation occurred **only in that candidate** with an asserted isolated connection. Candidate-local Node CLIs ran tests/builds; no implicit package installation or original client generation. No migration was necessary for this frontend milestone. Existing issuance regression setup applies its previously established migration chain only to its fresh historical test clone.

Original verification used SELECT-only repeatable-read transactions through the established connection configuration, without printing credentials. Confirmed original `activityos.public`, PostgreSQL17.11, Demo Dance Academy. Compared every original primary key and complete row value, and canonical SHA-256 digests across all28 application datasets. Canonical rows are primary-key ordered; JSON keys sorted; compact UTF-8 JSON plus one newline, stable UTC/PostgreSQL serialization retained in `query.sql`.

Final checks passed:

- **28 original application datasets unchanged**, including historical enrollment, policy/absence associations, session/history, attendance, credit and booking rows.
- **19 applied migration checksums /21 history rows unchanged**, full schema unchanged, all **47 protection triggers enabled**.
- Original **272 previously inventoried client files**, active prior candidate client files, **19 existing archives** and the retained fresh recovery archive unchanged. Combined protected-file comparison: **310 files**.
- Original API **60691:4000**, web **60700:3000**, their working directories and health unchanged. No restart/deployment or environment change.
- Original watcher **12355 remains paused T**.
- All copied original rows in the main test clone still match its recovery source after synthetic tests.
- No original POST/write-based acceptance, original migration, client replacement, backup overwrite, Git staging/commit/push or public deployment.

Isolated API/web4547/3447 were stopped after verification; original runtimes remain running. Evidence: `identity.json`, `original-before.json`, `preservation-summary.json`, `preservation-digests.json`, `schema-before.json`, unit/PG/browser/build logs and `source-manifest.json`.

## Known limitations and cutover prerequisites

1. Existing one-time conflict helper checks saved SCHEDULED intervals and **legacy** recurring weekday fields. It is not a complete version-/pause-/assignment-aware availability check and does not comprehensively prevent same-group overlap with different instructors. No “available” assurance or new preview is presented. This accepted backend limitation was not hidden or expanded into this frontend milestone.
2. One-time API has no durable request idempotency key. In-flight prevention and uncertain-outcome guidance reduce accidental duplicate creation but do not replace backend idempotency.
3. Existing one-time backend creation still omits explicit origin and defaults to LEGACY_UNCLASSIFIED. No historical origin or new-write provenance behavior was changed here.
4. Future effective organization timezone changes for one-time sessions continue using the existing API's timezone mirror. No new timezone-version resolution was added.
5. Recurring creation remains disabled; current recurring editing/projection/pause workflows are unchanged. Public authentication/RBAC readiness remains outside this local pilot milestone.

Before local activation: separately authorize frontend cutover; freeze/review the source manifest and existing containment changes; revalidate original identity/data/history/triggers/client/archive/process baselines; prepare the approved fresh recovery gate; build the verified web with **original API4000**, not isolated4547; restart only the necessary verified web runtime under a controlled write-free window; keep the watcher paused and existing API/client untouched; perform read-only UI smoke and final preservation comparison. Retain the current known-good web release for application-only rollback. No schema migration or backend restart is required by this implementation. Any later write acceptance uses isolated fixtures unless separately authorized.

**Final: implementation complete; isolated verification GO. Ready for controlled local cutover planning/authorization with the above limitations disclosed. Original pilot has not been updated. Stop before recurring scheduling or deployment.**
