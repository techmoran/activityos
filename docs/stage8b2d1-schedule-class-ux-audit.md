# Stage 8B.2D.1 — Schedule Class UX audit

November13, 2026 · America/Los_Angeles. **Read-only assessment of the deployed application; no fixes implemented.**

## 1. Executive summary

Schedule Class has a sound basic flow: one shared dialog, one creation action, bounded single-field entity search, useful group/instructor defaults, local dates and a readable confirmation summary. All three entry points work. Keyboard selection, two-stage Escape, focus restoration and ID invalidation work. No new P0 UI blocker was observed.

It still needs refinement before being called a fast, accessible scheduling experience. The strongest live finding is that Instructor suggestions cover **both Cancel and Schedule Class at1024px and390px**. Search-placeholder contrast is below the normal-text minimum. Source inspection also identifies incomplete focus/error association after failed validation. Other friction comes from fixed past-time defaults, silent invalid drafts/ranges, premature assignment warnings and avoidable form density.

**Confirmed findings:11 total — P0:0, P1:3, P2:5, P3:3.** Severity is an audit prioritization, not a full accessibility-conformance certification. Two P1 findings are directly measured; the error-focus P1 is confirmed in code, with original submission deliberately untested.

**The under-30-second target is not established.** No human usability study or complete create operation was timed. Scripted pre-submit interaction counts are not scheduling completion times.

Recommended next milestone: **Stage8B.2D.2 — isolated Schedule Class accessibility and interaction refinements**, starting with the three P1 findings. Do not deploy or expand into recurrence/backend hardening under this audit.

## 2. Method, scope and evidence

Reviewed all six requested reference documents and their hashes, then inspected actual source and the current browser. Verified deployed source/artifact hashes against the last cutover rather than assuming the working tree was active.

Evidence labels used below:

- **O:** directly observed in original Chromium, including DOM/geometry/style measurements.
- **C:** confirmed by current source inspection.
- **T:** prior isolated test evidence; no new mutation tests run in this audit.
- **H:** hypothesis requiring additional testing; excluded from confirmed-finding counts.

Live profiles: desktop1440×1000, laptop1024×800, tablet768×1024 and mobile390×844. Tablet/mobile contexts advertise touch capability. Browser requests were restricted to GET/HEAD/OPTIONS; no final scheduling action was activated. Native date values were edited safely, not saved. Tested12 requested scenarios through combined scripted flows; measurements and screenshots retain the resulting state.

Private evidence:

`/Users/rrishiraj/ActivityOS-backups/stage8b2d1-readonly-audit-20261114T062746Z`

Key files: `browser-audit.json`, `contrast-metrics.json`, `references.json`, `preservation-digests.json`, `safety-results.json` and16 viewport screenshots. Screenshots are local, machine-specific evidence links, intentionally outside the repository. No backup archive was created or modified.

### Exact source inspected

- `apps/web/src/components/schedule-class-dialog.tsx`: defaults, instructor ownership, submit validation, error handling, summary and focus trap.
- `apps/web/src/components/entity-autocomplete.tsx`: request lifecycle, draft/ID state, keyboard and ARIA semantics.
- `apps/web/src/components/class-sessions-calendar.tsx`: toolbar/deep-link/slot creation, defaults and empty-slot affordances.
- `apps/web/src/components/class-group-management.tsx`: group launch/preselection and success navigation.
- `apps/web/src/components/lookup-select.tsx`: confirms unrelated selectors remain separate and unchanged.
- `apps/web/src/app/globals.css`: dialog heights, typography, popup/footer stacking, touch targets and slot visibility.
- `apps/web/src/lib/management-api.ts`: response/error contract.
- `apps/api/src/class-sessions/dto/create-class-session.dto.ts`: instructor/group/date/time requirements.
- `apps/api/src/class-sessions/class-sessions.service.ts`: one-time transaction, DST/error text and existing conflict limitations.
- `apps/api/src/class-groups/class-group-instructor-assignments.service.ts`: assignment dates and conditional mirror synchronization.
- Current dialog/autocomplete/Calendar/Class Group unit tests and focused Schedule Class/containment browser tests.

All requested reports were reviewed: Stage8B.1 UX spec and architecture; Stage8B.2B implementation; Stage8B.2B-C cutover; Stage8B.2D.0 implementation; Stage8B.2D.0-C cutover. Exact hashes/line counts are in `references.json`.

## 3. Product-principle assessment

| Principle | Assessment |
|---|---|
| One page, one primary action | Yes in the closed-list form; action buttons can be covered while Instructor suggestions are open |
| Minimal required fields | Underlying fields fit the existing API; the fixed schedule-type choice and six time selectors add presentation overhead |
| Smart defaults | Good slot/group/assignment context; fixed5PM toolbar/group default can already be in the past |
| Progressive disclosure | DST choice appears after server ambiguity; recurrence disabled; fixed type block could become a compact badge |
| One searchable field per entity | Achieved; no second entity dropdown |
| Human-readable terminology | Normal summary is clear; initial assignment warning and technical backend error details need refinement |
| Immediate feedback | Summary/search respond; invalid ranges and invalidated free text lack immediate visible error guidance |
| Keyboard/mouse consistency | Arrow/Enter/clear/Escape work; native date/time controls create a lengthy keyboard route |
| Accessibility/responsiveness | Focus containment and bounded layout work; contrast, error associations and popup/footer collision need attention |
| Safe/predictable behavior | Typed text does not become an ID; explicit defaults/submission lock retained; existing backend limitations remain separately documented |

## 4. Current flow and entry points

### A. Calendar toolbar

**O:** Schedule Class is clearly visible at the top right. One activation opens the usable form. Class Group starts blank rather than guessing a class. Date is organization-local today; time is5:00–6:00PM; instructor appears after selecting a group. One-time selected; Recurring disabled/Coming soon. One Schedule Class action and Cancel.

Scripted default-population path: open → fill class query → select result, **3 automation actions**, then cancel. This is not a human speed result and excludes saving, deliberate time changes and the physical click needed to focus a field.

**Friction:** initial focus lands on Close; the form reports missing assignment before a class is selected. At inspection after10PM PST, the default class time was already several hours past. Today stayed November13 while UTC was November14, confirming the displayed date follows the organization rather than UTC.

### B. Calendar empty slot

**O:** Empty hour slots are interactive buttons; date headers also expose +Add. Hover/focus reveals slot +Add; touch styling keeps it visible at reduced opacity. Clicking8AM opened the same dialog with the exact selected local date and8–9AM. Editing fields did not alter the date unexpectedly.

In the measured slot probe, window scroll position stayed **0→0** across opening. Focus returned to the launch slot on close. This verifies that one scenario, not every far-scrolled Calendar position/browser.

Scripted path: slot → fill class query → ArrowDown → Enter, **4 actions** to a populated review state. No creation. Hour slots are hourly, not arbitrary minute hit targets; non-hour times remain editable in the form.

### C. Class Group details

**O:** Schedule Class is visible in the compact group overview beside Edit Group. One activation opens the shared form with the exact group and applicable instructor. No class/instructor re-entry was needed for the default state. Changing group recalculated its instructor; an explicit teacher choice survived a date change beforehand.

Scripted default-population path: **1 activation** from an already open group detail page, excluding navigation and saving. It is the shortest existing path when defaults match the administrator's intention. The same fixed-time caveat applies.

## 5. Autocomplete assessment

**Works, O/C:** one labelled input per entity; readable options; case-insensitive whole-dataset server search; selected names retained; explicit mouse/keyboard selection; predictable clear and two-stage Escape; no automatic first-result selection. IDs clear immediately on text editing. Search is debounced180ms with immediate loading state, so “immediate filtering” means prompt feedback, not zero latency. Loading/status/empty/error strings and safe request ordering are supported in code and prior tests.

The current original organization has six instructor options; all six remained clickable in measured lists. Large-dataset paging/beyond25 and touch selection have prior isolated test evidence, not fresh original-dataset scale validation. The component stores/renders at most25 options per page and keeps selected values outside the first page.

**Issues:** the Instructor popup overlays action buttons on short/narrow profiles; an edited selected name looks like ordinary input although its ID is gone; placeholder contrast weakens the search cue. Option names currently distinguish the six instructors, but duplicate-name disambiguation has not been established for future data.

## 6. Instructor necessity and date/time UX

Instructor ID is **required by the actual backend DTO**. It cannot safely be omitted. The field is useful for a one-class alternative instructor; a working assignment default removes the need to change it in ordinary flows. Do not describe this as optional backend assignment.

**O:** default instructor matches the selected group/date; explicit selection is preserved across date changes; switching Class Group resets to that group's assignment. The permanent instructor assignment is not edited. The initial “No single active assignment found” wording is premature when no group exists yet.

Date picker has a visible native calendar icon and date input. Values can be changed; actual OS-native picker navigation was not separately exercised. Chromium's keyboard route exposed four internal date focus positions. Both start/end use hour, minute and AM/PM selects: six controls total; minute precision is retained. Formatting is unambiguous12-hour display, but this feels more like a form than a two-field calendar time editor.

**O:** moving start from5PM to7PM leaves end6PM, preserving the user's end rather than shifting it. The result is a reversed range in the live summary with no pre-submit alert. Existing client/server validation rejects it on submission, C/T. Preserve deliberate end times; improve feedback rather than silently applying a new duration.

Timezone appears above time controls and in the summary. Date/time values remain local wall clocks; backend conversion is authoritative. DST gap/ambiguity and month/year boundary behavior are covered by C/T. No DST request was sent to original. Current fall-back error details contain ISO UTC instants, which are less approachable than the ordinary form.

## 7. Summary, validation and feedback

Normal summary includes class, full weekday/date,12-hour interval, timezone, instructor/“this class only”, and a one-class statement. It updates as fields change. It contains none of “materialization”, “resolver”, “DTO” or schedule/version IDs in the ordinary state.

The summary is useful error prevention, but its full repetition plus the type fieldset consumes substantial vertical space. A compact confirmation can retain every important fact.

**Directly observed:** reversed range produces no inline alert before submit. Nonempty unselected Class Group text has `validity.customError=true` while `aria-invalid=false`, zero visible alerts and summary “Choose a class group.” ID safety is working, but its visible state is unclear. Clearing removes selection and invalidates the required field.

**C/T only, not newly submitted:** required-field errors, structured backend field errors, save/loading disable state, duplicate-submit ref lock, value preservation on rejection, uncertain-response guidance and success refresh/navigation. The code sets errors and returns without error-summary/first-invalid focus. Time subcontrols do not reference their error text. Save is enabled for incomplete forms so validation can run; disabling alone would not fix discoverability.

Known-success behavior remains closing the dialog, confirmation, Calendar week/filter refresh and direct saved-class navigation from group context. Unknown transport outcomes disable repeat submission and instruct checking Calendar. This is useful recovery, not backend exactly-once idempotency.

## 8. Accessibility and responsive evidence

**Positive O:** labelled modal; two labelled ARIA comboboxes; listbox/options; expanded/controls/active-descendant states; ArrowUp/Down/Enter; Escape closes popup before modal; Tab dismisses without selecting; keyboard focus stays in the modal and restores to launch controls. Selected options are explicit, not inferred from typing. Visible purple focus indication and live statuses are present.

Observed keyboard route from a group-launched modal: Close → Class Group → Clear → One-time → native date's four internal positions → six time selects → Instructor → Cancel → Schedule Class → Close. An18-Tab probe remained contained. Exact native-date subnavigation varies by browser. Initial focus on Close is safe but adds a step before task entry.

### Measured responsive results

| Profile | Viewport | Initial modal height | Scroll content/client | Dialog/document horizontal overflow | Instructor popup/action centers |
|---|---|---:|---:|---|---|
| Desktop |1440×1000|737px|737/737|None|Cancel and Schedule Class reachable |
| Laptop |1024×800|720px|737/720|None|Both covered |
| Tablet |768×1024|737px|737/737|None|Both reachable |
| Mobile |390×844|793.4px|821/793|None|Both covered |

Time fields stack on mobile. Text wraps without horizontal overflow. Dialog/body scrolling is contained; sticky actions normally remain visible. Opening the241px Instructor popup changes the short-screen result:

- Laptop popup y496–737; action bar y684–738.
- Mobile popup y556.3–797.3; action bar y747.7–801.7.

Center hit-testing for **both** action buttons returns overlay content in those profiles; screenshots visibly confirm the coverage. All six suggestions themselves remained hittable. Escape/dismissal recovers, so this is not a permanent blocker.

Active placeholder foreground is **rgb(176,175,188)** on white, opacity1,11px: computed contrast **2.164:1**. This is below the4.5:1 normal-text threshold described by [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). It is not an inactive control exemption. No blanket contrast failure is asserted for the other text.

Measured Close30×30px, Clear30×32px, time selects76×39px, Cancel≈63×38px and primary≈111×39px. These exceed24px minimum dimensions for those controls; they fall short of44px enhanced comfort targets. Do not call that alone an AA failure: [W3C target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) distinguishes minimum dimensions/exceptions from enhanced44px targets.

Manual list selection and keyboard expectations were reviewed against the [W3C combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/). No NVDA/VoiceOver or full WCAG certification was performed.

## 9. Prioritized findings

| ID | Severity | Interaction | Confirmed finding | Evidence |
|---|---|---|---|---|
|UX01|P1|Entity search|Enabled placeholder text has2.16:1 contrast|O, computed styles/luminance |
|UX02|P1|Validation recovery|No first-invalid focus/error summary; time errors not programmatically linked|C, prior T |
|UX03|P1|Instructor options on laptop/mobile|Popup covers Cancel and Schedule Class|O, screenshots/geometry/hit testing |
|UX04|P2|Toolbar/group default|Fixed today5PM may already be past, without a cue|O/C |
|UX05|P2|Time editing|Reversed range displayed without pre-submit guidance|O/C/T |
|UX06|P2|Blank-class state|Missing-assignment warning appears before selecting a class|O/C |
|UX07|P2|Editing selected text|ID invalidated safely but no immediate visible invalid-state hint|O/C |
|UX08|P2|Form density|Repeated type/summary plus fragmented time controls adds scroll/focus overhead|O/C |
|UX09|P3|Touch controls|Targets are smaller than comfortable44px sizing|O; no AA target failure claimed |
|UX10|P3|DST/conflict errors|Technical ISO instants/IDs leak into provider error detail|C/T, not original submit |
|UX11|P3|Initial keyboard focus|Focus starts on Close instead of the next useful field|O/C |

### UX01 — P1: improve active search-placeholder contrast

- **Observed:**11px instructions use2.164:1 contrast; empty fields depend on this cue to communicate search.
- **Expected/impact:** readable instructions for low-vision users; sufficient normal-text contrast.
- **Recommendation:** use an existing darker text token meeting4.5:1; consider readable mobile typography without enlarging every desktop control.
- **Component/risk:** `globals.css`, `.student-modal input::placeholder` inheritance and scoped autocomplete rules. Low risk if scoped; guard against accidentally recoloring unrelated screens.

### UX02 — P1: make failed validation navigable and associated

- **Observed:** `ScheduleClassDialog` submit lines83–90 sets errors and returns; form is `noValidate`, so there is no native automatic first-invalid focus. `TimeField` lines29–36 has separate alert text but no invalid/described-by link on its three selects.
- **Expected/impact:** keyboard/screen-reader users can reach and understand the failed field, including when it is above the visible scrolled area.
- **Recommendation:** focus the first invalid control, optionally provide a linked compact error summary, and associate time/date errors with their controls. Preserve alert announcements and existing server messages.
- **Evidence/component/risk:** C plus prior required/error T; no original submission performed. `schedule-class-dialog.tsx`; medium risk to focus order/error clearing, requiring isolated keyboard/error tests. This is an implementation gap, not a claimed formal focus-rule conformance verdict.

### UX03 — P1: coordinate popup and sticky actions

- **Observed:** at1024×800 and390×844 the Instructor popup covers both action centers. Dismissing/choosing restores them; Close remains another escape route.
- **Expected/impact:** administrators can read/select options and intentionally cancel without guessing where obscured controls went or accidentally selecting an instructor over them.
- **Recommendation:** make popup height/placement aware of available modal space, with bounded scrolling or upward placement as appropriate. Coordinate footer/list stacking; simply raising the footer would instead hide options.
- **Component/risk:** `entity-autocomplete.tsx`, scoped popup/footer CSS in `globals.css`; medium/high interaction risk. Test option hit targets, Cancel hit target, focus and touch at all four profiles.

### UX04 — P2: make time defaults contextual and transparent

- **Observed:** at inspection after10PM PST, toolbar/group form still defaulted to today5–6PM. Local date itself was correct.
- **Expected/impact:** avoid inadvertent backdating when the administrator intends an upcoming class, without banning legitimate historical sessions.
- **Recommendation:** retain explicit slot context; show a clear past-date/time cue and agree on a future-oriented toolbar default or explicit time choice. Do not silently roll into another date or invent business hours.
- **Component/risk:** `schedule-class-dialog.tsx` and Calendar launch defaults; medium risk to date boundaries and accepted historical workflows. Default policy needs UX agreement before changing.

### UX05 — P2: explain invalid ranges while editing

- **Observed:** changing start to7PM retains end6PM; summary still says one class will be scheduled; no pre-submit alert. Existing validation will reject submission.
- **Expected/impact:** identify reversed time before a failed save and make the summary trustworthy.
- **Recommendation:** derive an inline order warning and appropriate summary state on edit/blur. Preserve intentional end values; do not silently shift them merely to make the range valid.
- **Component/risk:** `TimeField`/summary in `schedule-class-dialog.tsx`; medium risk around noon/midnight, minute precision and DST errors. No backend rule change required.

### UX06 — P2: avoid a premature instructor warning

- **Observed:** before Class Group selection, helper says “No single active assignment found for this date.”
- **Expected/impact:** a normal empty form should not imply a broken schedule or missing staff setup.
- **Recommendation:** initially say “Select a class to suggest its instructor.” Show assignment loading, then a specific missing/default message only for a selected class.
- **Component/risk:** instructor helper/state in `schedule-class-dialog.tsx`; low/medium risk. Preserve required instructor ID and explicit alternatives.

### UX07 — P2: distinguish typed draft from selected identity

- **Observed:** edited nonempty class text has `customError=true`, `aria-invalid=false`, no inline alert; the summary correctly resets to “Choose a class group.”
- **Expected/impact:** users understand that matching-looking text is not yet a selected class, rather than discovering it only at Save.
- **Recommendation:** retain immediate ID clearing; add a touched/blur hint and consistent invalid semantics for unselected text. Avoid showing every untouched required field as an error.
- **Component/risk:** `entity-autocomplete.tsx` and dialog field error integration; medium risk. Preserve controlled identity, explicit selection and no automatic first-result acceptance.

### UX08 — P2: reduce density while preserving confirmation

- **Observed:** fixed One-time/disabled Recurring block, six time selects and a fully repeated summary produce initial overflow17px on laptop and28px on mobile; open lists add more. Keyboard navigation traverses six time controls plus native date segments.
- **Expected/impact:** a compact calendar editor that keeps choices, summary and action in view with fewer unnecessary stops.
- **Recommendation:** make One-time a static badge, compact the confirmation and show timezone once prominently. Evaluate simpler editable12-hour time entry/common presets separately; retain arbitrary valid minute durations and the complete summary meaning.
- **Component/risk:** dialog layout/TimeField and scoped CSS; medium/high if time controls change. No recurrence or independent UTC conversion.

### UX09 — P3: enlarge mobile hit areas where space permits

- **Observed:** Close/Clear targets30px and main controls38–39px tall; actual isolated touch selection previously passed.
- **Expected/impact:** more comfortable operation for fingers/dexterity differences. Missed taps were not measured here.
- **Recommendation:** aim for44px hit areas on touch profiles without introducing overlapping targets or worsening popup collisions.
- **Component/risk:** scoped dialog/autocomplete CSS; low/medium layout risk. This is enhanced usability advice, not an asserted24px minimum failure.

### UX10 — P3: simplify rare technical error detail

- **Observed:** backend DST strings include enum names and ISO UTC alternatives; conflict field messages include internal schedule/session IDs. Ordinary summary is already plain language.
- **Expected/impact:** users can choose the first/second repeated occurrence or correct an overlap without interpreting support diagnostics.
- **Recommendation:** add plain-language contextual guidance while retaining raw server details for support; do not parse opaque strings into a new timezone algorithm. Structured backend error enhancement, if needed, is a separately scoped dependency.
- **Evidence/component/risk:** C/T, not reproduced through an original submit. Dialog error presentation and existing service error contract; medium risk of hiding useful server information.

### UX11 — P3: focus the next useful task field

- **Observed:** all profiles start on Close; keyboard users must Tab to class entry.
- **Expected/impact:** faster keyboard start while retaining a clear escape route.
- **Recommendation:** focus Class Group for a blank context, or Date/first necessary field for a preselected group. Resolve popup bounds first because focusing a combobox opens suggestions.
- **Component/risk:** dialog mount focus effect; low/medium risk to restoration, asynchronous defaults and native picker behavior.

## 10. Scenario counts and the30-second target

These are **scripted UI observations**, not participant timings. Typing a whole query is one automation action; real clicking/typing costs more. No successful original save was attempted. No task-completion time or under30-second success rate is reported.

| Requested scenario | Evidence and interaction assessment |
|---|---|
|1. Toolbar |1 activation opens;3 scripted actions populate known class/default instructor; saving excluded |
|2. Empty slot |1 activation;4 scripted actions including ArrowDown/Enter select class; exact date/hour and60-minute duration retained |
|3. Group details |1 activation populates known group/instructor; navigation and saving excluded |
|4. Search/select Class Group |Fill + option activation observed; typically2–3 intentional operations including focus, estimated |
|5. Search/select Instructor |Fill + explicit result activation observed; typically2–3 operations including focus, estimated |
|6. Change class after choosing teacher |Fill/select another class resets default; no teacher re-entry required when assignment resolves |
|7. Change start |One or more of three start subcontrols;1–3 control edits estimated; end unchanged |
|8. Invalid end range |Observed by moving start beyond end; no visible pre-submit order warning; actual failed save not invoked |
|9. Clear class |1 clear activation; field and ID invalidated; reselection needs additional search/choice |
|10. Keyboard-only |Enter opens from restored launcher;18-Tab probe stays inside; native date uses four internal stops in Chromium |
|11. Cancel |1 activation when accessible; input/popup Escape first dismisses suggestions, another Escape closes; focus restored |
|12. Narrow screen |390px no horizontal overflow; internal scrolling and popup/footer collision recorded |

Required next evidence for a speed claim: representative administrators complete the three end-to-end tasks against isolated synthetic data, measuring from launch to successful confirmation, including errors/retries and date/time adjustments. Record median, slower-tail times and success/error rate. Do not infer human speed from fast Playwright execution or the fewest possible clicks.

## 11. Screenshots and supporting artifacts

Representative local evidence:

- [Desktop initial](/Users/rrishiraj/ActivityOS-backups/stage8b2d1-readonly-audit-20261114T062746Z/desktop-initial.png)
- [Laptop Instructor popup covering actions](/Users/rrishiraj/ActivityOS-backups/stage8b2d1-readonly-audit-20261114T062746Z/laptop-instructor-options.png)
- [Tablet Instructor popup](/Users/rrishiraj/ActivityOS-backups/stage8b2d1-readonly-audit-20261114T062746Z/tablet-instructor-options.png)
- [Mobile Instructor popup covering actions](/Users/rrishiraj/ActivityOS-backups/stage8b2d1-readonly-audit-20261114T062746Z/mobile-instructor-options.png)
- [Reversed interval without pre-submit alert](/Users/rrishiraj/ActivityOS-backups/stage8b2d1-readonly-audit-20261114T062746Z/desktop-invalid-range.png)

Each width also has class-list and initial/invalid-range captures. `browser-audit.json` includes popup/action geometry, element-center hit tests, styles/fonts/targets, summary/helper text, scroll/focus and scenario records. `contrast-metrics.json` records the sRGB relative-luminance calculation. Audit automation was scoped to modal options to avoid matching Calendar filter options; the first Escape on an open popup is deliberately consumed. Those probe adjustments are not product defects.

## 12. Proposed simplified layout — recommendation only

1. Header **Schedule Class**, compact read-only **One-time** badge; no competing actionable recurrence choice.
2. **Class Group autocomplete**; focus here for a blank launch.
3. **Date**, preserving clicked date/context and native picker.
4. **Start and end**, clear12-hour entry; contextual timezone and visible range/past-time guidance.
5. **Instructor autocomplete**, resolved default with concise “This class only” explanation; required if unresolved, preserving existing API semantics.
6. **Short live confirmation**, retaining class/date/interval/instructor and one-time meaning without repeating every instruction.
7. **Cancel / Schedule Class** action bar that stays reachable while suggestions are open.

Keep server timezone/DST resolution, selected IDs, supported minute durations, explicit instructor overrides and unknown-response protection. Do not remove instructor ownership, invent recurrence, make historical dates invalid, or promise conflict-free availability.

## 13. Top five improvements and isolated implementation sequence

Top priorities:

1. Correct active placeholder contrast and readable input cues.
2. Add first-invalid focus, associated field errors and usable error recovery.
3. Keep popup options and Cancel/Schedule actions jointly reachable on laptop/mobile.
4. Make reversed ranges/unselected drafts clear before final submission.
5. Simplify empty/default context: neutral instructor helper, compact One-time/summary and transparent past-time cue.

Recommended **Stage8B.2D.2** sequence:

- **A — Accessibility and popup correctness:** UX01–03, without business-rule changes. Test real pointer hit targets with lists open, four widths, keyboard/clear/Escape, error focus/associations and contrast.
- **B — State clarity and compact layout:** UX04–08/11. Agree default-time behavior first; preserve user-selected times and IDs. Add no-submit draft/range feedback and contextual helper. Any new time editor must pass noon/midnight/minute precision/DST/date-boundary regressions.
- **C — Comfort/copy and human validation:** UX09–10, touch/real-device/screen-reader checks, then isolated timed administrator scenarios. Compare speed/error rates before claiming the target.

Use isolated records for every mutation test. Preserve containment, attendance/absence/credit/booking workflows and current backend contracts. Any deployment remains a separately authorized cutover; this audit requests none.

## 14. Hypotheses and coverage limits

Excluded from confirmed counts:

- **H1:** six separate time controls may materially slow real administrators; control count is known, human time penalty is not measured.
- **H2:**11px text fields may cause iOS Safari zoom/virtual-keyboard issues; Chromium touch emulation cannot establish that. Real-device testing required.
- **H3:** future duplicate instructor names may be hard to distinguish when suggestions show names only; current six names were distinguishable, duplicate fixtures not exercised in this read-only audit.
- Screen-reader announcements, voice input,200% zoom/reflow, native OS picker navigation and other browsers were not certified. Mobile emulation did not expose a real on-screen keyboard.
- Error focus/associations and rare server text are source/prior-test findings, not newly submitted original errors. No new mutation tests, build or lint suite were necessary/performed for this read-only assessment.
- Known backend conflict completeness, durable idempotency and mirror-synchronizing GET behavior remain unchanged. No new P0 UI finding is not a whole-product safety or production-readiness clearance.

## 15. Read-only safety verification

Verified original `activityos.public`, PostgreSQL17.11, cluster7703460644745400354. Mirror mismatch precondition was zero before browser inspection and rechecked afterward. Existing authorized local session was used; no authentication/security bypass.

Before/after complete SELECT-only row snapshots and canonical SHA-256 comparisons confirm all28 datasets unchanged, including sessions/history,42 enrollments and their unresolved discrepancy, schedules/versions/assignments, attendance/absences, policies/historical associations, ledger and bookings. All19 successful migration checksums/21 history rows, full schema and47 enabled protection triggers unchanged.

Original web **67971:3000**, API **60691:4000**, their client/artifact files and health unchanged; watcher **12355 remains paused**. Existing backup archives and retained clients/artifacts unchanged. Source/reference hashes and Git HEAD remain unchanged; no staging/commit/push, migration, client generation, seed/reset, runtime restart or deployment. Only this authorized audit report was added to the repository; screenshots/scripts/JSON are in the new private evidence directory.

Final browser record: **zero mutation attempts, zero unexpected API failures, zero page exceptions**. No Schedule Class form was submitted in original. Prior stage tests are cited as prior evidence, not rerun results. `safety-results.json` and `preservation-digests.json` retain final proof.

**Conclusion: proceed to a narrowly scoped isolated UX refinement milestone, starting with the three P1 findings. The current experience works, but the30-second goal is unproven. No fixes or deployment performed.**
