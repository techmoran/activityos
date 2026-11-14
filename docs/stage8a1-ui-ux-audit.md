# Stage 8A.1 — Read-only UI/UX audit

November 13, 2026 · America/Los_Angeles. Repository `/Users/rrishiraj/activityos`; Git `f6ef68488b6787077119a6127d5f1b77035e4ae8`. **Inspection and recommendations only.**

## Executive summary

ActivityOS already has a coherent purple/neutral visual language, bounded searchable directories, a useful Class Group workspace, versioned policies, safe attendance autosave/submission states and explicit credit/booking history. A focused improvement program is appropriate; no frontend rewrite or new design-system dependency is justified.

The central problem is navigation and task continuity, not missing CRUD screens. Users must understand saved versus projected classes, notice acknowledgement versus credit issuance, policy inheritance and historical rules before discovering the next permitted action. The best first implementation target is **Absence detail → eligibility → credit handoff**, with navigation/copy corrections as a small preparatory slice. Do not redesign the recently verified Settings UI again before fixing this end-to-end confusion.

**Scope:** 25 surfaces = 19 actual page templates + six embedded views. 30 findings: **P0 1, P1 8, P2 17, P3 4**. Severity reflects impact/risk, not a claim that destructive journeys were executed. P0 legacy generation is a source-confirmed exposed semantic mismatch requiring containment review before broader pilot use.

## Method and evidence limits

Read Next.js routes, owning components, API call sites, `globals.css`, reusable controls, related services and existing component/Playwright tests. Did not run mutation suites. Current loopback app was available. Chromium inspected **13 real-data/empty page templates**, the persisted session popup and **two real not-found detail templates**. Student/Policy forms opened without submission. Four mobile screens were sampled at 390×844; desktop at 1440×1000. Browser captured 21 state records, plus modal, navigation and keyboard evidence. No timed novice study or automated full accessibility audit was performed; five-second clarity judgments are expert heuristics.

Original Instructor and Class Group directory/detail browser visits were avoided because their unchanged GET handlers synchronize instructor mirrors (`ClassGroupsService.list/getById`, `InstructorsService.list/getById`, assignment list). Their four page templates and five embedded group sections were source/test-inspected. The Calendar popup is the sixth embedded view. The audit does not mark those implemented screens nonexistent.

Original data contains no credits or bookings. Their empty lists and genuine not-found detail states were browser verified; populated eligibility, booking, cancellation and ledger behavior is **code/test-derived**, not a completed live journey. No fake rows were added. Loading/failure/financial mutation cases are source/test-derived except specifically identified visible states. No mutation was submitted, no attendance mark changed, no Initialize/Submit/Issue/Book/Generate action invoked.

Private local evidence: `/tmp/activityos-8a1-20261113T212328Z`. `browser-evidence.json` records routes/headings/actions, zero mutation attempts, zero unsafe GET attempts and zero page exceptions. Screenshots contain existing local business data; not copied into tracked documentation or uploaded. They are temporary local evidence, not durable backup archives.

Evidence references:

- [Overview screenshot](/tmp/activityos-8a1-20261113T212328Z/dashboard.png)
- [Mobile Calendar](/tmp/activityos-8a1-20261113T212328Z/calendar-mobile.png)
- [Absence detail](/tmp/activityos-8a1-20261113T212328Z/absence-details.png)
- [Student profile](/tmp/activityos-8a1-20261113T212328Z/student-details.png)
- [Settings Hub](/tmp/activityos-8a1-20261113T212328Z/settings.png)
- [Policy summary](/tmp/activityos-8a1-20261113T212328Z/policy.png)
- [Policy modal](/tmp/activityos-8a1-20261113T212328Z/policy-form.png)
- [Attendance sheet](/tmp/activityos-8a1-20261113T212328Z/attendance-sheet.png)
- [Reports](/tmp/activityos-8a1-20261113T212328Z/attendance-reports.png)
- [Keyboard observations](/tmp/activityos-8a1-20261113T212328Z/keyboard.json)

## Current navigation map

```text
Overview /
├─ Students /students → /students/[id] → enrollments, credit balance, bookings
├─ Instructors /instructors → /instructors/[id] → class groups
├─ Class groups /class-groups → /class-groups/[id]
│  ├─ Students / enrollment history
│  ├─ Instructor assignments
│  ├─ Recurring schedules / versions / pauses
│  ├─ Policies / override / inheritance
│  └─ Sessions and history → Calendar session deep link
├─ Class Sessions /class-sessions (week/list calendar)
│  └─ session/projection popup → Attendance, Record absence, schedule
├─ Attendance /attendance ↔ Reports /attendance/reports
│  └─ /class-sessions/[id]/attendance
├─ Make-up credits /make-up-credits → /make-up-credits/[id]
├─ Make-up bookings /make-up-bookings → /make-up-bookings/[id]
└─ Settings /settings → /settings/absence-make-up-policy

Absences /absences → /absences/[id] exists through operational links,
not as a sidebar item; sidebar incorrectly selects Class Sessions.
Overview's separate shell also omits the shared Make-up bookings item.
```

Payments/notification inbox/users administration are not implemented destinations. Settings placeholders correctly do not navigate; recommendations must not suggest fake metrics/actions for them.

## Screen-by-screen assessment

[Screen inventory](stage8a1-screen-inventory.md) documents every route/surface, purpose, current primary/secondary actions, essential data, dependencies, issue IDs, proposed dominant action, progressive disclosure and next step. It is the authoritative 25-surface checklist; screen and route counts are intentionally separate.

## Journey friction analysis

Counts below are structural **source-derived estimates**, excluding typing, authentication, retries and repeated marks. A page means a distinct main screen, not a query-string change. Counts are not measured completion times. No write journey was completed.

| Journey | Current path and approximate decisions | Friction / simplification |
|---|---|---|
| A New student | Students → Add modal → Save → open profile → choose class → Add enrollment. 2 pages, 1 modal, approximately 6 navigation/command decisions plus fields. Browser inspected directory/form/profile; saves not run. | Save returns to directory, not enrollment. Offer a named enrollment next step; reuse StudentModal and EnrollmentManagement. Do not automatically enroll without confirmation. |
| B Class management | Class Groups → create modal → workspace → schedule modal → assignment section/form. 2 pages, 2 main setup modals plus inline assignment; roughly 9–13 decisions depending on creation/edit/history. Code/test-derived. | Group creation already requires initial instructor, later permanent changes use a different section. Show setup progress and current facts; disclose recurrence anchors/history, preserve explicit effective dates. |
| C Daily teaching | Calendar → popup → attendance → initialize if needed → mark roster → submit. 2 pages + popup, roughly 4–6 non-marking decisions plus N marks; projected class adds explicit materialization confirmation. Browser inspected popup/submitted sheet, not marks. | Workspace already provides a shorter entry. Promote Continue due attendance; keep explicit materialization/init, autosave feedback and final submission receipt. Never mark null as absent. |
| D Absence/credit | Calendar → popup → source-aware absence form → detail/review → attendance if needed → back to detail → Issue Credit. 3–4 distinct pages + popup; approximately 8–12 decisions plus roster marking. Read-only notice/detail inspected; commands code-derived. | Separate notice, attendance and policy stages are not summarized. Put current blocker and one permitted next task at top; preserve recorded policy, reasoned overrides and manual issuance. |
| E Make-up booking | Booking page → choose student → usable credit → eligible class → confirmation → receipt. 1 page + modal, ~5–6 decisions; 2 pages if starting from student profile. Actual source/test-derived; no original usable credit. | History filters lead the page; raw session UUID and multiple pagers obscure booking. Use existing components in a clear student/credit/class sequence, retain capacity recheck, expiry and credit-consumption confirmation. |
| F Policy | Settings → policy → New Policy modal → input → Create. 2 pages + modal, 4 navigation/command decisions plus date/time/notice/credits entry; no extra hidden confirmation. Browser opened/cancelled, creation not run. | This is now a good baseline. Compact Coming Soon cards/history, retain timezone/DST choice, scheduled-vs-active distinction and immutable history. |

Repeated-input opportunities: preserve selected student/group/date when navigating from context; don't make dashboard clicks re-find a session. Do not remove evidence fields by discarding historical values; move them into explicit Details. Do not combine acknowledgement, attendance submission, credit issuance and booking into an opaque automatic mutation.

## Visual and interaction consistency

- **Navigation:** consistent shared shell on most pages, separate older dashboard shell; no Absences item, misleading active state, hardcoded organization/user labels. Reuse one shell before adding more sections.
- **Hierarchy:** directories already have clear creation actions. Informational history pages need not invent a purple action. Task lists may legitimately have one repeated per-row contextual action. Dashboard should prioritize an actual next task.
- **Tables/filters:** shared URL pagination and bounded lookup are good foundations. Search+select duplication, raw identifiers and multiple always-present pagers increase density. Preserve server-side filtering, 25 default, 10/25/50 options, unique sorting and tenant scope.
- **Forms/validation:** good field/server errors and busy locks exist; new Policy modal is preferable to raw ISO entry. Student success copy still mentions dashboard regardless of host. Group/provider changes must preserve effective dates and history.
- **Dialogs:** read-only keyboard probe confirmed Student focus outside / Escape ineffective, Policy focus inside / Escape effective. BookingConfirmDialog already supplies focus trapping/return and Escape. Calendar focuses some forms but lacks the same comprehensive shared behavior. Consolidate incrementally, not by disabling safety confirmations.
- **Status/confirmation:** necessary financial consequences and submitted immutability are explicit. Enum casing and development mechanics leak into ordinary summaries; named confirmations should be consistent. Retain restore-vs-forfeit-vs-expired outcomes.
- **Notifications:** local inline success/error messages exist; there is no functional notification center. Do not propose simulated inbox counts. Use a shared message pattern with retry and clear completion, keeping critical conflicts visible.
- **Loading/empty/errors:** most screens have honest loading/empty/error states. Dashboard settled empty uses spinner; some empty tables devote much space to pagination. Genuine tenant-safe not-found screens were inspected, not populated detail substitutes.
- **Responsive:** four sampled pages had document width equal to 390px viewport; no global horizontal overflow. The week grid and some tables intentionally scroll within containers. Mobile Calendar week heading clips and grid is tall; prefer explicit orientation and alternative list mode. No claim that all layouts/viewports are verified.
- **Accessibility:** semantic labels/headings and status live regions exist; attendee status radiogroup has arrow-key logic in source. Do not test those keys on draft attendance because they autosave. Small-text contrast samples fail normal-text 4.5:1: #9393a5/white 3.02, #9898a9/white 2.84. Test actual combinations before declaring site-wide conformance. Focus, zoom, screen-reader announcements, color-only status and touch targets still need dedicated acceptance testing.

## Prioritized finding register

Evidence prefixes: browser verified where stated; otherwise current source/test-derived. All file paths below are under `apps/web/src/components/` unless qualified. Severity is risk prioritization; hypotheses about novice behavior require usability validation.

### F01 — P0 · S08/S13/S14 · Medium

- **Observed / evidence:** Generate Sessions remains available; `class-sessions.service.ts:694–795` resolves legacy schedule.dayOfWeek/time and compatibility timezone/instructor, whereas calendar uses the versioned resolver. `class-sessions-calendar.tsx:482–490` describes generation without a matching limitation. Source-verified; generation NOT invoked.
- **User impact:** A provider can request dates inconsistent with approved interval/monthly/pause/version projections; this is an exposed semantic mismatch, not a claim of an observed bad write.
- **Recommended improvement:** Contain the legacy operation behind explicit advanced disclosure/eligibility gating and explain affected rules before confirmation. Any resolver-backed generation implementation is a separately approved backend project, not an implicit UX rewrite.

### F02 — P1 · S18/S19/navigation · Small

- **Observed / evidence:** `management-shell.tsx` has no Absences item; `absence-management.tsx:38` selects active="sessions". Browser absence-details screenshot highlights Class Sessions.
- **User impact:** Users cannot reliably discover or return to notice review and credit issuance.
- **Recommended improvement:** Add a clear Absences destination within the existing navigation and correct active state; preserve links/routes.

### F03 — P1 · S01 · Small

- **Observed / evidence:** Dashboard says “Payments and make-up tracking aren’t available yet” (`app/page.tsx`, `dashboard.png`); live credit and booking routes exist. Dashboard also duplicates an older shell omitting Make-up bookings.
- **User impact:** The home screen contradicts available functionality and hides its next step.
- **Recommended improvement:** Remove only the stale claim; share navigation and expose existing make-up routes. Keep payments labelled unavailable.

### F04 — P1 · S03/S18/S19/S20 · Medium

- **Observed / evidence:** Browser absence-details shows generic historical eligibility text and long audit/policy blocks before the authoritative credit blocker/disabled Issue Credit near the bottom. Balance states zero without a direct source-specific next step (`credit-issuance-panel.tsx`, `student-credit-balance.tsx`).
- **User impact:** Recorded/acknowledged absence can be mistaken for issued credit; users miss why zero is correct.
- **Recommended improvement:** Top-level absence → attendance verification → credit issued/blocked progress and one permitted next action. Show the current server blocker first, keep historical evaluation intact, link to relevant attendance or policy explanation without retroactive policy repair.

### F05 — P1 · S08 · Small

- **Observed / evidence:** `class-group-management.tsx:528–557` says calendar projection does not use versions yet. Current calendar already uses the unified resolver; legacy generator remains separate. Source-verified stale copy.
- **User impact:** Users are told their timetable edit does not affect a calendar that actually reads the versioned rules.
- **Recommended improvement:** Describe current projection behavior separately from persisted-session generation/reconciliation. Never imply existing sessions are rewritten.

### F06 — P1 · S03/S09 · Medium

- **Observed / evidence:** One `transferGroup`/selected option state is shared across every enrollment row in `enrollment-management.tsx`; each row renders that same value and Transfer acts on the clicked row. Source-verified; no transfer executed.
- **User impact:** Selecting a destination in one row also populates other rows and enables unrelated Transfer actions; wrong-student action risk.
- **Recommended improvement:** Use selected-row transfer dialog with local destination state and named student/from/to confirmation. Regression-test two simultaneous enrollment rows.

### F07 — P1 · S03/S09 · Medium

- **Observed / evidence:** Deactivate and Re-enroll call enrollment mutations immediately from row buttons; transfer has no final named confirmation (`enrollment-management.tsx`).
- **User impact:** Consequential historical enrollment changes are easier to trigger than less consequential policy form navigation.
- **Recommended improvement:** Add proportionate confirmation showing the student, class and period effect. Preserve periods; do not offer destructive history deletion or misleading undo.

### F08 — P1 · S10/S14/S19/S20/S21/S22/S23/S25 · Medium

- **Observed / evidence:** Calendar/policy use organization or stored timezone, while credit/booking timestamps explicitly use browser timezone; group override and claimed-notice inputs still ask for ISO offsets. Verified in source and policy/absence screenshots.
- **User impact:** An expiry/cutoff/effective date may appear on different local dates across adjacent screens.
- **Recommended improvement:** Use consistent organization-local display with explicit stored timezone where relevant; UTC/exact instant remains in details. Extend existing server-backed local-time resolver pattern to applicable forms without changing instant/elapsed-expiry semantics.

### F09 — P1 · S02/S04/S06/S08/dialogs · Medium

- **Observed / evidence:** Read-only keyboard probe: Student modal focus stays outside and Escape does not close. New Policy focus enters dialog and Escape closes. Source shows Student/Instructor/Group dialogs lack the shared trap/return behavior.
- **User impact:** Keyboard users can interact with background controls or lose context; interaction differs by form.
- **Recommended improvement:** Consolidate on an improved existing dialog primitive with focus trap/return, Escape, busy protection and accessible errors. Do not remove dirty-form warnings.

### F10 — P2 · S13/S15/mobile · Medium

- **Observed / evidence:** 390px Calendar screenshot shows a clipped week title and only part of the seven-day grid; horizontal scrolling exists and List remains available. All four sampled documents remain 390px wide.
- **User impact:** Dense week view requires orientation and scrolling; this is usability friction, not a proven inaccessible calendar.
- **Recommended improvement:** Readable week label; obvious horizontal-scroll cue and preserve position; offer a remembered list/day alternative for small screens.

### F11 — P2 · S01 · Small

- **Observed / evidence:** Add student is the global purple CTA; duplicated Quick action. Needs Your Attention repeats today’s schedule rather than a prioritized outstanding task (`app/page.tsx`).
- **User impact:** Dashboard asks an operational user to create people instead of continuing today’s work.
- **Recommended improvement:** Make next due attendance/notice review contextual and navigable only from real data. Keep add shortcuts secondary; do not invent pending-payment counts.

### F12 — P2 · Directories/lookup forms · Medium

- **Observed / evidence:** `LookupSelect` always renders search input plus separate native select and Load more; directory filters have different arrangements. Browser calendar/booking screenshots show the duplicated controls.
- **User impact:** Small-school users perform two interactions to choose a known option and face many controls before content.
- **Recommended improvement:** Incrementally improve shared bounded searchable selector, keeping keyboard labels, current selection and >25 search coverage. No unlimited fetch or client-only filtering.

### F13 — P2 · S02/Journey A · Small

- **Observed / evidence:** `student-modal.tsx` success says dashboard is updating; directory refresh closes modal but does not offer Enroll in class. Source/tests confirm creation and profile navigation are separate.
- **User impact:** Creating a student looks complete even when the intended enrollment task is unfinished.
- **Recommended improvement:** Success names the student and offers Open profile / Enroll in class, reusing existing enrollment component/API.

### F14 — P2 · S03 · Small

- **Observed / evidence:** Student profile puts booking links and full credit totals before EnrollmentManagement (`student-details.tsx`, browser).
- **User impact:** The common 25-student class-assignment task sits below less frequent credit administration.
- **Recommended improvement:** Show current class membership and contextual enrollment first; collapse detailed credit/history but keep usable balance visible.

### F15 — P2 · S07–S12 · Medium

- **Observed / evidence:** Group workspace has useful collapsible sections, but Students/Schedule start open with inline mutation forms and multiple primary buttons. Source-derived.
- **User impact:** Overview, roster, schedule and setup compete on one screen.
- **Recommended improvement:** Keep the workspace; select a contextual setup action and open row-specific forms on request. No whole-application rewrite.

### F16 — P2 · S18/S19 · Small

- **Observed / evidence:** Optional claimed timestamp is a raw ISO field; override/withdrawal and server-notice explanations are prominent (`absence-management.tsx`).
- **User impact:** Exceptional evidence entry appears as a routine prerequisite and can be mistaken for a way to change the actual deadline.
- **Recommended improvement:** Hide under Additional notice evidence with explicit retained semantics; keep server-recorded time/deadline and reasoned override safety visible when relevant.

### F17 — P2 · S22 · Small

- **Observed / evidence:** Booking filters include Session ID (optional) with UUID placeholder before booking setup (`make-up-booking-management.tsx`).
- **User impact:** Administrators must parse an implementation identifier unrelated to ordinary class selection.
- **Recommended improvement:** Move UUID filter into advanced diagnostics; default to student/class/date selection.

### F18 — P2 · S24/S25 · Small

- **Observed / evidence:** Settings has six equally sized cards but five are Coming Soon. Policy page always shows empty Scheduled and History panels. Browser verified.
- **User impact:** Unimplemented choices visually outweigh the one working task.
- **Recommended improvement:** Keep placeholders honest but compact Future settings; preserve prominent current rules and collapse empty history.

### F19 — P2 · Detail pages, reports, policies · Medium

- **Observed / evidence:** Raw UUIDs, UTC+IANA suffixes, revision/provenance, “immutable ledger,” “720 elapsed hours” and audit mechanics appear throughout source and absence/policy screens.
- **User impact:** Operational next steps compete with valuable but uncommon forensic information.
- **Recommended improvement:** Plain summaries (30 elapsed days with exact expiry), separate Details/History; never hide blockers, cancellation outcomes, financial loss or original policy source.

### F20 — P2 · S20–S23/error recovery · Small

- **Observed / evidence:** Error handling differs: some views have Retry and some only refresh/navigation. Not-found credit/booking states are honest but generic; bounded credit-name hydration silently tolerates failed student reads (`credit-management.tsx`).
- **User impact:** Partial data can be difficult to distinguish from a filter/no-data condition; recovery is inconsistent.
- **Recommended improvement:** Shared recoverable error/empty/partial states with one useful action; preserve tenant-safe wording and do not invent missing names.

### F21 — P2 · S01 · Small

- **Observed / evidence:** `DashboardState` renders a spinning LoaderCircle for non-error states, including final “No classes” empty messages. Observed dashboard screenshot.
- **User impact:** A completed empty response looks like unfinished loading.
- **Recommended improvement:** Use separate loading and settled-empty visuals; give a real calendar shortcut without implying work is pending.

### F22 — P2 · S17/S20/S22/S25 · Small

- **Observed / evidence:** Shared DirectoryPagination renders page 1, page-size and Previous/Next even for empty/one-page results; policy has two instances. Browser empty pages verified.
- **User impact:** Controls occupy more attention than the absence of results, especially on mobile.
- **Recommended improvement:** Hide unnecessary page-number navigation when totalPages ≤1 while retaining count and sensible page-size affordance when useful.

### F23 — P2 · S01/S12/S13 · Medium

- **Observed / evidence:** Dashboard activity links point generically to `/class-sessions` rather than entry date/session ID (`app/page.tsx`); group links already demonstrate exact deep links.
- **User impact:** Users must locate a class twice and can land on the wrong week.
- **Recommended improvement:** Use persisted session deep links and explicit projection identity/date navigation, without materializing merely to navigate.

### F24 — P2 · S13/S14 · Small

- **Observed / evidence:** Calendar list rows expose Edit/Cancel on persisted records while projections expose Schedule details (`class-sessions-calendar.tsx:540`).
- **User impact:** Finding a class and changing it have inconsistent click targets and emphasis.
- **Recommended improvement:** Default every row to details; contextual Take/Continue attendance; Edit/Cancel secondary. Preserve all existing actions and status restrictions.

### F25 — P2 · Shared shell/S01 · Medium

- **Observed / evidence:** `ManagementShell` hardcodes Demo Dance Academy, Dance Admin and support link; dashboard implements a different shell/nav. Browser confirms destination mismatch.
- **User impact:** Provider-neutral product identity and location cues cannot stay consistent as organizations expand.
- **Recommended improvement:** Use existing organization context and one shared shell; avoid pretending a decorative organization switcher is functional. No new auth/organization-switch feature implied.

### F26 — P2 · Shared styling/accessibility · Small

- **Observed / evidence:** CSS uses #9393a5 and #9898a9 for small text on white: calculated contrasts 3.02:1 and 2.84:1. #77778d is 4.37:1. Screenshot/source sampling, not a complete accessibility certification.
- **User impact:** Small descriptions and navigation can be hard to read for low-vision users.
- **Recommended improvement:** Audit actual text/background combinations and meet 4.5:1 for normal text; increase supporting-text size and touch targets selectively.

### F27 — P3 · Cross-screen statuses · Small

- **Observed / evidence:** Raw ACTIVE, acknowledged, CANCELLED_RESTORED, legacy and title-case statuses differ across components. Source/browser verified.
- **User impact:** Administrators must learn technical enums and inconsistent state vocabulary.
- **Recommended improvement:** Shared provider-facing status labels with stable machine codes preserved internally; distinguish notice, attendance, credit and booking state.

### F28 — P3 · S02 · Small

- **Observed / evidence:** Students repeats Add student in header and directory panel (`student-directory.tsx:75,81`).
- **User impact:** Minor duplicated visual action.
- **Recommended improvement:** Keep one dominant header creation action; retain contextual empty-state action only when appropriate.

### F29 — P3 · S04/S15/S17/S20/S22/S25 · Small

- **Observed / evidence:** Refresh controls, clear filters and navigation often sit at similar emphasis; wording varies by domain.
- **User impact:** Small unnecessary decisions and visual noise.
- **Recommended improvement:** Standardize quiet refresh/retry placement and clear-filter treatment; never remove useful manual recovery.

### F30 — P3 · Forms/confirmations · Small

- **Observed / evidence:** Save session, Create replacement, Add enrollment, Confirm policy change and generic Cancel have inconsistent object/context clarity. Source verified.
- **User impact:** Users mentally reconstruct the object and consequence at the last step.
- **Recommended improvement:** Use concise outcome-specific labels and named confirmation summaries; retain explicit financial/destructive confirmation.

## Top 10 and quick wins

Priority order: F01 legacy generation mismatch; F02 Absences navigation; F03 false capability/navigation copy; F04 absence-to-credit next step; F05 stale schedule copy; F06 transfer row scope; F07 consequential enrollment confirmation; F09 modal keyboard behavior; F08 timezone consistency; F11 contextual dashboard task.

Quick wins for a separately approved implementation: F02/F03/F05, corrected Student success language (F13), distinct dashboard empty icon (F21), one Add student CTA (F28), compact empty pagination/history (F22) and readable contrast tokens (F26). F01 needs a reviewed containment decision; do not pretend changing button text completes recurrence-generation architecture. F06/F07 need behavior-level tests, not cosmetic-only acceptance.

## Design guardrails

1. Name the current task and object in the heading; show one understandable next step.
2. Use the most important contextual action, not an arbitrary creation CTA; avoid manufacturing actions on read-only history.
3. Show current facts first; keep history, uncommon settings and technical provenance accessible by disclosure.
4. Preserve safety: pending saves, changed rosters, disabled policy, expiry, forfeit and irreversible consequences must remain visible.
5. Consistent organization-local display, exact underlying instants and explicit effective boundaries; never rewrite history for visual consistency.
6. Reuse existing components/routes/APIs; retain bounded search and tenant validation. Proposed UX does not authorize backend semantic cutover.
7. Validate with a representative small-provider administrator; domain-neutral wording such as class/group/instructor, not hardcoded dance-program assumptions.

## Roadmap and next approval

See [prioritized implementation roadmap](stage8a1-ux-improvement-roadmap.md). Recommended first substantive screen: **Absence detail**, focused on a top-level next-action/eligibility summary. Precede it with a small navigation/copy slice and review F01 containment before broader pilot generation use. Request separate implementation authorization; no Stage 8A.2/8B work started.

## Preservation

Final before/after read-only comparison passed for all 28 application datasets and the complete captured schema; all pre-existing repository file hashes and runtime PIDs also match. Only the three requested audit Markdown reports are created. No application source/configuration, database, clients, backups or processes changed. The pre-existing Stage 7D.2D untracked report is preserved. Exact final evidence is retained in `preservation.json` in the evidence directory. No migration/test write, dependency install, service restart, watcher resume, deployment or Git stage/commit/push occurred.
