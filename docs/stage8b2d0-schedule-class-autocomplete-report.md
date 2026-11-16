# Stage 8B.2D.0 — Schedule Class entity autocomplete

November13, 2026 · America/Los_Angeles. **Implemented and verified in isolation. Original pilot unchanged.**

## Outcome and scope

Schedule Class now uses one editable autocomplete each for **Class Group** and **Instructor**, replacing the separate search textbox/native entity dropdown. All three existing launch points reuse the same updated dialog. No dependency, backend, API contract, schema, migration, recurrence or other directory selector was changed.

**GO for separately authorized controlled local cutover preparation. No deployment was performed or authorized by this implementation task.** Original port3000 continues serving the previously deployed Stage8B.2B-C UI.

## Files changed

| File | Change |
|---|---|
| `apps/web/src/components/entity-autocomplete.tsx` | New generic controlled-identity autocomplete with asynchronous bounded loaders, keyboard/touch/mouse handling and accessible state |
| `apps/web/src/components/entity-autocomplete.test.tsx` | Eleven tests for selection/identity, keyboard, lifecycle, paging, validity and state handling |
| `apps/web/src/components/schedule-class-dialog.tsx` | Replace only the two entity selectors, retain existing date/time/instructor rules and submit contract |
| `apps/web/src/components/schedule-class-dialog.test.tsx` | Adapt display-value assertions; add invalid free-text/stable-ID and explicit-instructor preservation tests |
| `apps/web/src/components/class-sessions-calendar.test.tsx` | Adapt existing creation helper to explicit autocomplete selection; preserve ID/payload/entry-point assertions |
| `apps/web/src/components/class-group-management.test.tsx` | Assert preselected display names in the shared dialog; preserve cancel/focus/no-write checks |
| `apps/web/src/app/globals.css` | Scoped autocomplete/input/list/status/paging/focus styling; no global selector replacement |
| `apps/web/e2e/schedule-class-isolated.spec.ts` | Adapt existing cases and add keyboard/free-text, touch and beyond-first25 real-lookup tests |
| `apps/web/e2e/legacy-generation-containment-isolated.spec.ts` | Adapt creation selectors; preserve HTTP410 and materialization assertions |
| `apps/web/e2e/class-sessions.spec.ts` | Adapt creation controls only; existing editing/cancellation/rescheduling assertions retained |
| This report | Design, verification, preservation and cutover requirements |

The existing `LookupSelect` is unchanged and remains in all unrelated workflows. Original repository was clean at inspection, on **main**, HEAD **`329f36f76d61e177425a883e5439307fdf9660cc`** (“Before fixing the dropdown text box”). This task makes no commit/staging changes and preserves that HEAD.

## Shared component design

`EntityAutocomplete<T extends { id: string }>` takes a controlled selected record, `onChange`, display-label function and a stable asynchronous `loadOptions(search, page, signal)` callback. It does not know class-group/instructor/student fields, endpoints, tenant IDs or assignment rules. Future callers can supply their own bounded loader and required/optional behavior without replacing existing selectors now.

- One text input displays the selected name or an unselected draft. Only a chosen API option produces a selected object/ID.
- Editing or clearing text immediately invokes `onChange(null)`. Matching the spelling of a name is not sufficient to establish identity.
- Suggestions open on focus/click or typing. No first result is selected automatically.
-180ms debounce, stable loader functions, AbortController, generation checks and timer cleanup avoid redundant keystroke requests and stale/abandoned responses.
- Exactly one page is stored/rendered. Request page size25; rendering also caps at25 defensively. Previous/Next suggestions and PageUp/PageDown access later pages. No unbounded fetch, full-directory local filtering or append-all option list.
- Loading, empty catalog, no matching results and remote errors have useful status messages. A new query or reopening retries safely.
- Preselected records display immediately without requiring a search or appearing on page1. Server search operates across the complete tenant-scoped dataset.
- Required fields expose ARIA/native required state and custom validity tied to a **selected record**, not nonempty text. Optional empty input stays valid. Schedule Class still performs its own selected-ID validation and uses `noValidate` to show its existing inline errors.

The loaders currently call the unchanged bounded APIs with `page`, `pageSize=25`, `status=ACTIVE`, optional `search`, and AbortSignal:

- GET `/api/v1/class-groups/lookup`
- GET `/api/v1/instructors/lookup`

Their existing backend case-insensitive search and organization scope are preserved; no client-supplied organization filter was added.

## Class Group behavior

Label **Class Group**, placeholder **Start typing a class name...**. Clicking/typing browses active same-organization suggestions. Mouse, touch or Arrow/Enter selection populates the name while retaining its stable ID in the dialog's selected group state. Editing that name invalidates the old ID immediately, clears its instructor context and requires an explicit selection again.

Unselected/free text cannot create a class. The dialog displays exactly **“Select a class from the suggestions.”** Calendar toolbar and empty-slot context continue unchanged; launching from Class Group details preserves the exact preselected group without retyping.

## Instructor behavior and unchanged business rules

Label **Instructor**, placeholder **Start typing an instructor name...**. The same autocomplete displays the existing date-effective instructor default. The dialog's existing half-open assignment-date selection remains unchanged; it does not default from the legacy mirror.

- Without an explicit choice, changing date recalculates the default.
- An explicit selected instructor survives date/time changes, as before; it applies to this class only.
- Editing/clearing that instructor sets explicit selection to null and **does not silently restore** the assignment default. Select an active instructor before submitting.
- Editing/clearing/replacing Class Group invalidates that group ID and resets instructor context, matching the previous group-change reset behavior. The instructor field is remounted for the new group so unselected text from another context is not carried over.
- No permanent assignment is created or changed.

Actual existing DTO requires `instructorId`; there is no optional-instructor creation mode to invent. Both Schedule Class selectors remain required. The generic component itself also supports optional callers.

The existing instructor-assignment GET service can synchronize compatibility mirrors; that behavior predates this change and is untouched. All assignment/dialog tests ran against isolated data; no original dialog/assignment GET was invoked for this implementation's acceptance. Original preservation checks use SELECT-only queries.

## API and scheduling safety

POST `/api/v1/class-sessions` retains the same JSON fields: `classGroupId`, `instructorId`, `sessionDate`, `startTime`, `endTime`, and optional explicit DST resolution. The first two remain selected IDs, never textbox labels or arbitrary typed strings. Existing active/entity/tenant validation still occurs on the backend.

No changes to local-date handling,12-hour controls, same-day duration validation, backend timezone conversion/DST errors, live summary, in-flight ref lock, saving state, unknown-outcome warning, API-error preservation, successful refresh/navigation, cancellation or rescheduling. Recurring remains disabled/Coming soon. Legacy bulk generation remains HTTP410. Attendance, absence, credit and booking code is unchanged.

## Accessibility and responsive behavior

Labelled editable `role=combobox`, list autocomplete, `aria-expanded`, `aria-controls`, valid active-option IDs, `aria-activedescendant`, listbox/options, selected state, required/invalid/described-by attributes and live status messages are implemented. Field errors use alerts. Input retains focus while navigating/clicking suggestions.

ArrowUp/Down navigate; Enter selects the highlighted option and never accidentally submits the enclosing form. Escape closes suggestions first and stops that event from closing the modal; another Escape reaches the existing modal handler. Tab dismisses without selecting. PageUp/PageDown browse bounded pages; current page is announced. Clear is an accessible named button. Highlighted options scroll into view. Existing modal focus trap, launch-focus restoration and saving-time disabling remain intact.

Lists use the field's width, readable wrapping and a210px maximum scroll height. No portal/modal library was introduced. Actual Chromium mouse, keyboard and touch cases passed. Desktop open-list and mobile selected-state screenshots were visually reviewed; spacing and one-result status wording were refined before final verification.

## Verification results

| Check | Final result |
|---|---|
| Full web unit tests | **223 passed**,21 files |
| API unit tests | **173 passed**,22 suites |
| Isolated PostgreSQL regressions | **221 passed** |
| Focused real-API Playwright | **10 passed** |
| Web ESLint | Passed, no warnings |
| API lint/TypeScript and build | Passed |
| Web TypeScript and production build | Passed |
| Tracked/new-file whitespace checks | Passed |

PostgreSQL log counts: containment4, retired generator characterization6, safe materialization28, session APIs13, credit issuance29, credit lifecycle20, absence24, booking cancellation34, make-up attendance27, booking APIs36. Backend unchanged; suites retained to verify existing scheduling/attendance/absence/credit/booking behavior in isolation. Existing test-only historical generator remains excluded from production and normal legacy HTTP requests still receive410.

Generic component tests cover mouse/keyboard selection, no implicit selection, ID invalidation, clear/reload, Escape/Tab, loading/empty/no-results/error, required/optional validity, disabled state, aborted/out-of-order/unmounted responses and bounded pages. Dialog tests verify exact selected-ID payloads, rejecting free class text, date-effective defaults, explicit instructor preservation, required instructor after clearing, DST/conflict rejection, duplicate submission and unknown-response handling.

The ten real-API browser cases cover:

1. Desktop/mobile legacy-generation containment (two cases).
2. Existing one-time creation, isolated direct410/no extra sessions and safe idempotent materialization/attendance GET.
3. Toolbar and slot context, summary, validation, focus and no-write cancellation.
4. Group preselection, successful one-time save with exact IDs/local-time payload, deep-link and reload.
5. Real backend DST gap rejection and explicit fall-back LATER selection.
6. Responsive dialog and disabled recurring option.
7. Keyboard selection, invalid free text, clear identity and two-stage Escape.
8. Actual touch selection.
9. Bounded paging and case-insensitive searches finding group/instructor records beyond the first25; original-organization Bharatanatyam records absent from synthetic tenant results.

The beyond25 fixture creates30 extra synthetic groups/instructors in the isolated organization only. The suggestion list remains at most25 records on each page. No production mock records were introduced.

Initial verification found a test-only status query that also matched the harness's HTML output, and an overly broad browser count that included the native time selectors' options. Both assertions were scoped to their actual component/listbox; no production limit or existing test was weakened. A hooks lint warning was removed by relying on the existing AbortController cleanup rather than modifying the generation ref there. Final suites/lint/build pass. The final ten-browser run passed after all source changes; a previous ten-case run also passed before final wording/spacing refinements. Failed diagnostics were retained privately.

The old broad `class-sessions.spec.ts` was adapted but **not independently executed**. No whole-browser-suite or original write-workflow acceptance is claimed. No original UI browser mutation tests were run.

## Isolation and original preservation

Evidence, candidate, logs, screenshots and manifest:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d0-isolated-20261114T055020Z`

Main isolated database:

`activityos_8b2a_schedule_d0_20261114t055020z`

New clone from the last verified restore, whose complete source rows match the original preflight exactly. Existing identity-guarded PostgreSQL suites use additional newly named isolated databases. Fixtures and append-only audit histories are retained; no original/recovery reset, seed, delete, cleanup, migration or audit-trigger disabling occurred. The established historical issuance regression applies its old migration chain only to its own newly created historical test clone.

Candidate has its own complete pnpm workspace/dependencies. Installed offline/frozen with scripts disabled. Explicit Prisma client generation occurred only there against the verified isolated connection. All tests/builds use candidate-local CLIs. Original dependency installations/clients were untouched. Web production build uses isolated API4547; it is **not an original-deployment artifact**. Isolated API/web4547/3447 were stopped after testing.

Verified original `activityos.public`, PostgreSQL17.11, cluster7703460644745400354. Complete original baseline matches the latest cutover snapshot. Final SELECT-only comparisons confirm:

- All **28 application datasets**, every ID/value/count/canonical SHA-256 unchanged, including32 sessions,36 history rows and42 enrollments. Existing unresolved enrollment-origin discrepancy was not reconciled or relabelled.
- All **19 successful migration checksums**,21 history rows and full schema unchanged; all **47 protection triggers enabled**.
- Historical policy/absence associations, schedules/versions/assignments/pauses, attendance, credit ledger and bookings unchanged.
- **1845 protected existing files** unchanged, including original/retained clients, compiled runtime artifacts and existing backup archives. No archive was overwritten, removed or modified.
- Original web **64059:3000**, API **60691:4000**, their start times/cwds and health unchanged; watcher **12355 remains paused T**.
- Backend source, Prisma files, shared package and dependencies unchanged; HEAD unchanged; no Git stage/commit/push.
- Copied original rows in the main isolated database still match every original ID/value after synthetic tests. Original enrollment/attendance integrity checks all zero.

Canonical comparison: primary-key ordered rows from the retained read-only SQL, stable UTC/ISO PostgreSQL values, sorted-key compact UTF-8 JSON plus newline and SHA-256. Private `preservation-digests.json` contains per-table counts/hashes; `preservation-summary.json`, `identity.json`, `runtime-before.json` and source manifest contain the other evidence. No original runtime restart, client regeneration, policy write, session creation or deployment occurred.

## Limitations and local cutover prerequisites

This is a custom, focused ARIA combobox, tested in Chromium and with semantic/unit assertions; it is not a claim of a full assistive-technology/browser certification. Future callers should supply stable loaders and validate selected IDs in their domain forms. Reopening intentionally refreshes suggestions; no persistent cross-dialog result cache is introduced. Each request/render remains bounded; later matches are accessible by server search or paging.

Existing one-time conflict completeness, durable idempotency, compatibility-timezone/provenance and assignment-GET mirror behavior remain unchanged. No new scheduling guarantees or public authentication/RBAC readiness are claimed.

Before any local cutover: obtain separate explicit deployment authorization; review/freeze the recorded ten-file source delta against HEAD and the deployed Stage8B.2B-C release; revalidate original data/history/triggers/clients/processes; complete the approved fresh backup/restore gate; build the verified web for original API4000 rather than isolated4547; restart only the affected web runtime with rollback artifacts retained; leave API/client/watcher unchanged; perform non-mutating original acceptance and final preservation. Do not infer deployment permission from this isolated implementation.

**Final recommendation: GO for separately authorized controlled local cutover preparation. Implementation complete and isolated gates passed; original pilot unchanged. Stop before deployment or recurring scheduling.**
