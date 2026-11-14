# Stage 8B.1 — Schedule Class UX specification

November 13, 2026 · America/Los_Angeles. **Design only. Not implemented or deployed.** Read with the [architecture review](stage8b1-scheduling-architecture-review.md) and [implementation plan](stage8b1-scheduling-implementation-plan.md).

## Recommended experience

One dominant **Schedule Class** button replaces the two competing creation concepts in the Calendar. It opens one shared scheduling form, defaulting to **One-time**. Choosing **Recurring** reveals the repeat rule and end condition. It does not call the legacy bulk-generation endpoint under a different name.

Use a **modal on desktop/tablet**, full-height dialog on narrow screens, sharing the same form/controller. Existing Calendar and BookingConfirmDialog patterns can be improved/reused. A separate page is unnecessary for ordinary creation; complex existing-series change/reconciliation belongs in a separately scoped workflow. Avoid two independent implementations for a drawer and a modal.

This is a target specification, not a claim that every field is supported by today's creation DTO. Future start/end dates for new recurring schedules, authoritative assignment defaults and complete conflict coverage require backend work before the full recurring form can ship.

## Entry points and preserved context

| Entry | Initial context | Behavior |
|---|---|---|
| Calendar header: Schedule Class | Organization-local today; no invented group | One-time selected; choose class group. Retain Calendar week/view/filters on close. |
| Calendar empty time slot | Clicked local date and start time | One-time selected; end defaults one hour later only if it fits in the same local date. Group remains selectable; do not guess it from unrelated filters. |
| Calendar date header | Clicked local date | One-time selected; choose times or use clearly labelled existing default. |
| Class Group detail: Schedule Class | Exact group preselected | Same form; group name clearly visible. Use organization-local today unless a date was explicitly selected. Do not create a new group or change its instructor assignment. |
| Existing create deep link | Existing `action=create` plus safe date/group context | Preserve compatibility and unrelated URL parameters. Modal closure removes only its own action state, not filters or current week. |

A group-filter-derived preselection is acceptable only when the selected group is explicitly active, still eligible and displayed; a slot alone must never imply a hidden group. Stale/inactive selections require reselection, not automatic fallback.

## Form layout

1. Heading **Schedule Class**.
2. **Class group**, existing bounded searchable selector, including current selection beyond page 1.
3. **Schedule type:** One-time (default) / Recurring, keyboard-accessible radio group.
4. **Date** for One-time; **Start date** for Recurring, native date input.
5. **Start time / End time**, native time inputs with minute precision.
6. **Instructor**, with behavior below.
7. Conditional recurring section.
8. Live plain-language summary.
9. Secondary **Cancel** and dominant **Schedule Class** (busy: **Scheduling…**).

Display organization timezone near Date/Time. Do not add browser-time conversion or a per-group timezone selector: Class Group currently derives its timezone from the organization; no independent group timezone exists.

### One-time

Only group, date, start/end time and instructor are ordinary inputs. No repeat weekdays/frequency/end date/anchor fields, hidden recurring defaults or schedule IDs in the request. One successful command creates one saved class, not a RecurringSchedule.

Default instructor should be the authoritative assignment for the selected date/instant, not merely today's `ClassGroup.instructorId` mirror. Allow another active same-organization instructor because current one-time creation accepts an explicit instructor. Label this choice **Instructor for this class only**; it must not alter permanent ownership. If no assignment is available, permit explicit eligible instructor selection rather than silently guessing. Future-aware default resolution needs a read-only backend context path.

End must follow start on the same local date. A 23:30 start cannot silently become a next-day 00:30 end. Ask for a valid same-day end; overnight classes are outside current API support. A DST-ambiguous local start/end requires explicit occurrence choice; a nonexistent one-time local time cannot be saved.

### Recurring

- Group and Start date remain visible.
- Weekly: repeat every 1–52 weeks, one or more weekdays. Provide familiar **Weekly** and **Every two weeks** presets; advanced interval is secondary.
- Monthly: repeat every 1–12 months; day 1–31, last day, ordinal weekday (first–fifth) or last weekday. Only fields for the selected pattern are submitted. A missing 29th–31st/fifth weekday is skipped; Last day is a distinct option.
- Initial rollout should **omit a native Daily option**. There is no DAILY engine frequency. A later explicitly approved “Every day” alias can map exactly to WEEKLY + all seven weekdays + interval 1. Do not claim support for arbitrary every-N-days cadence.
- End condition: **No end date** or **On date**. Do not show After N classes; it is unsupported.
- No end means an open recurring rule, not infinite saved sessions. Calendar still reads a bounded week; preview is at most 56 inclusive calendar days. No save/navigation action pre-generates every future class.
- On date is inclusive in provider language. Backend converts to the following **local calendar date** as exclusive effectiveTo; do not add 24 elapsed hours across DST. This cap applies to the initial rule. Later explicit version changes must preserve/review the series end and any already scheduled versions; no silent future extension.
- Recurring instructor is **Follows Class Group instructor assignment**, read-only. Show the first applicable instructor if resolvable and disclose upcoming changes. A selector that silently changes permanent ownership is forbidden. Use the existing separate assignment workflow for permanent changes.
- Starting a new series confirms the selected start as its recurrence anchor (week containing that date for weekly intervals; month containing it for monthly intervals). Explain “Repeats from the week/month of [date]” only when necessary; do not show internal provenance or IDs.
- Existing-series time-only edits preserve the original anchor. Anchor resets require explicit intent in advanced editing, never a side effect of reopening this creation form.

### DST and timezone explanation

Use existing server-side local-time resolution and versioned timezone semantics. Never infer UTC using the browser's timezone. For recurring clocks-forward gaps, show **This date is skipped because the local time does not exist** in bounded preview/results; no catch-up class. For repeated fall-back time, ask **Earlier occurrence / Later occurrence**, displaying both local offsets and exact date. Save the selected policy explicitly rather than concealing the schema's EARLIER default.

For future organization timezone changes, preview identifies affected dates and timezone clearly. Keep saved session timestamps and local dates unchanged. Do not pretend a fixed instructor/timezone summary applies to every date if the effective versions change.

## Live summary

One-time example (illustrative, not a record created by this audit):

> Bharatanatyam Beginners\
> Monday, November 16, 2026\
> 4:00 PM–5:00 PM · America/Los_Angeles\
> Instructor: [resolved instructor name] · this class only\
> **One class will be scheduled.**

Recurring example:

> Bharatanatyam Beginners\
> Every Monday and Wednesday\
> 4:00 PM–5:00 PM · America/Los_Angeles\
> Starts November 16, 2026 · Ends February 28, 2027\
> Instructor: follows the Class Group assignment\
> **Classes repeat according to this schedule.**

February 28 is an inclusive end boundary, not a promise that a Monday/Wednesday class occurs that Sunday. For no end: **Starts November 16, 2026 · No end date**. For biweekly: **Every two weeks on Monday and Wednesday**. Monthly: **Second Saturday every month**, **Day 31 every month; months without that date are skipped**, or **Last day every two months**.

Summary updates only from active fields; changing back to One-time clears/excludes recurrence payload. Keep display names separate from request IDs. Do not display “materialization,” “projected sessions,” engine/version IDs or generated-row counts in ordinary creation. Where users need the distinction, say **Recurring class** versus **Saved class**, with a short consequence: “Taking attendance saves this dated class.”

Show optional first upcoming dates and skipped/conflict count from a **read-only server preview**, clearly labelled “Next eight weeks” and its actual dates. Zero dates in a preview does not prove an interval-12-month schedule invalid. Do not invent an all-time count or promise all future conflicts were checked. A summary computed from form text is not an authoritative availability check.

## Interaction states

| State | What appears | Primary / secondary | Validation, feedback and next step |
|---|---|---|---|
| Empty form | Group selector, One-time, organization-local date/time controls | Schedule Class disabled until required fields are valid; Cancel | Identify missing fields without showing recurrence settings. |
| Calendar-prefilled | Selected date/time highlighted in summary | Schedule Class / Cancel | One-hour default when same-day valid; user can change it. No write on opening. |
| Group-prefilled | Visible selected class group | Schedule Class / Cancel | Authoritative instructor context loads for chosen date; no automatic assignment write. |
| One-time | Five relevant inputs only | Schedule Class / Cancel | Same-group/instructor ownership, real calendar date, interval and DST constraints checked by server. |
| Recurring | Repeat, relevant weekday/month pattern, end condition | Schedule Class / Cancel | Server preview of bounded dates; rule validation and explicit DST policy as needed. |
| Validation error | Inline labelled field message plus focusable summary | Correct fields / Cancel | Preserve values; announce once; focus first invalid field. No backend write on invalid preview. |
| Scheduling conflict | Named class/instructor/date/time and bounded scope checked | Change time or instructor / Cancel | Do not auto-reassign, overlap or suppress a class. Missing assignment/timezone is not ordinary availability. |
| Save in progress | Scheduling…, busy state | Disabled primary; no duplicate command | Preserve modal and values. Prevent background dismissal/duplicate submissions; handle transport uncertainty honestly. |
| Success: One-time | Named class, date/time and instructor receipt | View class / Done | Close or transition to receipt; refresh Calendar and show exact saved session. No attendance/credit creation. |
| Success: Recurring | Named recurrence and effective period | View calendar / Done | Refresh appropriate date; next classes appear through read-only recurrence resolution. No bulk generation. |
| API failure | Plain error, values retained, safe recovery guidance | Retry only when outcome is known / Cancel | Current creation APIs lack durable command idempotency: a lost response is “Could not confirm whether it saved,” not definite failure. Refresh/review first; no blind automatic retry. |
| Existing schedule edit | Series identity and explicit effective date/scope, known future changes | Save timetable change / Cancel | Route to version editing; never POST a duplicate series. No “all saved future classes updated” promise. |
| Cancelled class / archived series | Read-only status and original/replacement links | View details / Close | Do not resurrect by scheduling the same source occurrence; new class requires explicit distinct intent. |
| Historical/submitted session | Preserved class and history; restriction explanation | View attendance/history / Close | No forced edit CTA. Current backend blocks changes based on status/attendance, not a blanket time-only historical rule; UX must not invent missing server enforcement. |

Raw errors remain in diagnostics, not user-facing success. Cancellation/destructive operations keep explicit named confirmation. If the user changes a field after preview, invalidate preview and recheck; previews cannot reserve seats or prevent concurrent changes.

## Editing scope promises

- **This class only:** existing persisted update/reschedule can be reused subject to attendance, status, conflict and booking guards. New workflow must preserve source identity and append history.
- **This and future classes:** do not offer as a blanket saved-session mutation. Initially label supported operation **Change recurring timetable from [date]**: append a valid future version, changing unsaved recurring dates only. Existing API cannot insert before the latest scheduled version start or edit same-day versions arbitrarily. Explain saved exceptions explicitly.
- **Entire series:** do not offer retroactive rewriting. Historical rules, attendance, notices, credits and bookings remain attached to their recorded facts. Reconciliation of saved future classes needs a separate impact preview/approval design.
- Virtual class edit/cancel currently lacks the unified mutation workflow; do not implement a one-off class as a substitute for cancelling its recurring source. Explicit dated exception support is a backend dependency.

## Accessibility and responsive requirements

Reuse and harden the existing dialog primitive: labelled dialog, focus enters, traps and restores to the actual launch button/slot; Escape equals Cancel only when safe; busy/dirty forms use a clear discard decision. Include native select controls in focus trapping if introduced—the current shared selector excludes select elements. No outside-click dismissal while saving.

Radio-based schedule type, associated input labels/errors, keyboard date/time editing and visible focus. Announce save/errors and meaningful preview changes without reading the full summary on every keystroke. Preserve entered values after rejection. Inline DST choices are labelled, never color-only. Test long group/instructor names, 200% zoom, tablet, 390px and screen-reader reading order.

Desktop: group/type/date/time/instructor then recurrence, summary beside or below. Mobile: full-height scrolling dialog, one-column fields, summary before stable action row; actions must not obscure errors or focused inputs. Keep Cancel accessible. No new UI framework is required.

## Approval boundary

This document specifies a future shared experience. No button was renamed, generation disabled, series created or backend behavior changed in Stage 8B.1. Full recurring launch is blocked on the architecture gaps and separately approved implementation/testing. Wait for Stage 8B.2 approval.
