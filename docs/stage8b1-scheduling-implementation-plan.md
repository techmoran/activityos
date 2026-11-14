# Stage 8B.1 — Schedule Class implementation plan

November 13, 2026 · America/Los_Angeles. **Plan only. No implementation authorization inferred.**

Inputs: [UX specification](stage8b1-schedule-class-ux-spec.md), [architecture review](stage8b1-scheduling-architecture-review.md), Stage 8A.1 findings F01/F05/F08/F09/F15/F23/F24. Existing APIs/constraints remain authoritative until a separately reviewed release changes them.

## Proposed phases and gates

### 0. Separate immediate generation-risk containment

Review explicit owner approval to remove/disable Generate Sessions in ordinary navigation, with a clear compatibility explanation and safe existing-session links. Review backend gating/deprecation too: hiding the button does not protect direct API callers.

- Frontend: `apps/web/src/components/class-sessions-calendar.tsx`; corresponding Calendar and generation UI tests.
- Backend, only if approved: `ClassGroupsController.generateSessions` and `ClassSessionsService.generateFromSchedule`; preserve historical data and callers' explicit unsupported response.
- Do not rename Generate and keep its old implementation as Schedule Class.
- Do not delete legacy fields/schedules, regenerate classes, reclassify provenance, or reconcile saved occurrences.
- A compatibility path, if retained, needs a narrowly tested equivalence gate. Multi-weekday/interval/monthly, pauses, effective version changes, timezone/assignment transitions and unknown source identity must not silently take that route.

This is the immediate P0 containment decision. It does not authorize completing a new bulk-generation engine. No containment was executed during this review.

### 1. Shared one-time creation experience (frontend-focused)

Introduce one proposed shared component `apps/web/src/components/schedule-class-dialog.tsx` and a typed form-state/controller helper only if needed. It is not an existing file. Reuse the API client, bounded lookups, existing style system and improved existing dialog primitive; no new dependency.

Wire Calendar header, empty slot/date and Class Group Schedule Class entry to it. Preserve `action=create`, selected week/view/filter query parameters and current navigation. Default One-time. Post only existing `CreateClassSessionDto` fields to `POST /class-sessions`. Alternative instructor is for that one class only. Preserve existing edit/cancel/reschedule dialogs until their reuse is separately validated.

Do not expose a recurring mode that pretends today's create DTO can honor arbitrary start/end dates. Keep recurring launch gated until phases 2–3 pass. Without the new date-aware context, explicitly select an eligible instructor rather than promising a future-effective default from today's mirror.

Creation in-flight lock and value-preserving errors can be frontend-only. Durable idempotency, full version-aware conflict checks and future-effective timezone selection are not solved by this phase. Describe current limitations and require their safety review before broad pilot acceptance.

### 2. Backend scheduling context, atomic rule dates and conflicts

No new recurrence algorithm. Extend the existing services/DTOs and extract narrowly shared validation where needed.

**A. Initial recurring creation contract** — extend existing `CreateRecurringScheduleDto`/`ClassGroupsService.createSchedule` to accept explicit validated local `effectiveFrom`, optional exclusive `effectiveTo` and confirmed `anchorLocalDate`. Preserve old callers' documented today/open defaults. New UI sends explicit intent. Keep stable schedule + initial version creation atomic; never create an interim today-rule then append/patch it.

Illustrative proposed payload, not accepted by today's DTO:

```json
{
  "effectiveFrom": "2026-11-16",
  "effectiveTo": "2027-03-01",
  "anchorLocalDate": "2026-11-16",
  "frequency": "WEEKLY",
  "weekdays": [1, 3],
  "intervalWeeks": 1,
  "startTime": "16:00",
  "endTime": "17:00",
  "ambiguousTimeResolution": "EARLIER"
}
```

Class group remains in the URL; organization is existing context. Do not add permanent instructor ownership to recurrence rows. Backend normalizes inclusive end-date UI to an exclusive local date and validates range/anchor without browser timezone arithmetic. Initial identity fields and legacy compatibility values must be consistent with existing unique keys. Reject a legacy-tuple collision truthfully; do not delete/reuse an unrelated series to make creation succeed.

**B. Read-only context/preview** — proposed additional API, name to be finalized, such as `POST /scheduling/preview` with a structured draft body. This POST is a READ ONLY calculation, not a creation side effect. It returns normalized summary, applicable timezone/assignment, bounded occurrence dates, skips and structured conflicts/diagnostics. A simple date-aware context GET is also reasonable for default instructor; avoid a second inconsistent implementation. Do not expose arbitrary tenant IDs, trust client UTC instants or use mirror-synchronizing list/detail methods.

Reuse pure recurrence calculation plus resolver timezone/assignment/pause logic for an unsaved rule. Existing resolver loads saved schedules and its stored-version calculation endpoint is not a draft-preview API; extending its inputs or extracting shared resolution primitives is real backend work. Preview and persistence must use the same primitives, not copy their arithmetic into the frontend. Cap preview at 56 inclusive days; report the actual checked horizon. Calendar remains 7-day reads. No preview persistence, audit event, version or roster bootstrap.

**C. Write-time conflict validation** — replace dependence on legacy weekday rows in the ordinary session helper with reviewed version-aware checks. Cover persisted/proposed intervals for the same group and instructor, other groups sharing the instructor, paused dates, edited/cancelled shadows, effective timezone boundaries and unresolved candidates. Prefer the existing bounded transactional materialization checks as a foundation, extending group checks explicitly. Reuse organization → scoped group/schedule → sorted instructor lock ordering across writers. Re-resolve within the write transaction; advisory preview cannot guarantee availability.

Keep same-instructor overlap locks and scoped FKs. Do not broaden original business rules accidentally: explicitly decide which same-group overlaps are forbidden, then test rather than assuming room/capacity means the same thing as instructor availability.

**D. Provenance/default hardening** — use existing enum/columns for new one-time/replacement writes and manual-edit marker where appropriate. Preserve creation provenance on edits. Existing LEGACY_UNCLASSIFIED records stay untouched, including the 24 original recurring legacy candidates. Decide and test future timezone-version selection for new one-time classes instead of silently applying today's timezone mirror to every future date.

**E. Command uncertainty** — current create APIs lack durable request keys. UI must retain input and report unknown outcome after a lost response. If retry-safe command receipts are required for this milestone, explicitly design an additive command/idempotency store with tenant key/payload fingerprint and atomic response identity; that may require a migration and separate approval. Do not call a preview fingerprint or frontend busy lock durable idempotency.

### 3. Enable versioned recurring creation

After phase 2 contract tests pass, enable Recurring in the shared form:

- Weekly and every-two-week presets; advanced interval 1–52, multiple weekdays.
- Monthly interval 1–12 and existing separate patterns; mutually exclusive field payloads.
- No end / On date; no After N classes. Daily omitted initially; all-seven-weekdays alias only if separately approved and honestly mapped.
- Assigned instructor read-only and effective-date-aware; separate permanent assignment workflow.
- Server-backed preview and clear summary; skipped DST/nonexistent dates explained without inventing classes.
- Persist only recurring identity/version. Refresh Calendar; no POST to `/generate`, no eager infinite/56-day batch creation.

No-end rule does not certify all future conflicts. Interval/monthly schedules with no occurrence inside the bounded preview remain explainable rather than falsely invalid. If an end range contains no class dates, show an explicit warning/validation based on authoritative calculation, not guessed frontend dates.

### 4. Existing-series and occurrence editing (separately bounded)

Do not include broad saved-future-session reconciliation in the initial creation release.

- “This class only” uses existing persisted edit/reschedule rules; protected source identity, attendance and booking guards survive.
- Virtual-date mutation needs an explicit dated exception workflow; do not substitute manual creation at the same time or trigger attendance initialization to edit it.
- “Change recurring timetable from date” can append a future version after the latest valid boundary. Keep existing anchors by default, require legacy confirmation/reset intent, show future scheduled changes and saved exceptions. Explain that existing saved classes stay unchanged.
- “This and future saved classes” or “Entire series” requires a separate preview/reconciliation command: affected IDs, attendance/notices/credits/bookings, excluded protected records, provider confirmation and atomic audited outcome. Do not imply it exists.
- Series On-date changes need explicit handling of future scheduled versions; do not silently trim/extend them or archive the identity to hide history.

### 5. Persisted availability for make-up booking

Current booking eligibility lists persisted future leaf sessions only. A Calendar rule alone therefore does not make every displayed date bookable. Replacing Generate must include this disclosed dependency before claiming end-to-end make-up availability.

Separately choose a bounded, resolver-backed “make this class bookable” or booking-attempt persistence path. Reuse canonical single-occurrence identity and transactional materialization; no attendance side effect. Define how an eligible virtual date becomes a canonical persisted destination before atomic capacity/credit consumption. Do not bulk-generate all future classes or bypass current compatibility/policy/credit checks. This is backend work, not a button copy fix.

## Exact affected files and APIs

Existing files likely touched in separately approved implementation:

- `apps/web/src/components/class-sessions-calendar.tsx`
- `apps/web/src/components/class-group-management.tsx`
- `apps/web/src/components/booking-confirm-dialog.tsx` (focusable selectors, busy/dirty dismissal)
- `apps/web/src/lib/management-api.ts` and applicable request/result types
- `apps/web/src/app/globals.css`
- `apps/api/src/class-groups/dto/recurring-schedule.dto.ts`
- `apps/api/src/class-groups/class-groups.controller.ts` / `class-groups.service.ts`
- `apps/api/src/class-groups/recurring-schedule-versions.service.ts`
- `apps/api/src/class-groups/occurrence-resolver.service.ts`, `recurrence-calculator.ts`, `recurrence-rule.ts` only to reuse/extend authoritative primitives, not create competing rules
- `apps/api/src/class-sessions/class-sessions.service.ts` / DTO/controller only for reviewed provenance/conflict/context changes
- `apps/api/src/bookings/make-up-bookings.service.ts` only in a separately approved persisted-availability phase
- Proposed new shared form/context/preview DTO/controller files, whose final names require implementation review.

Unchanged by default: enrollment/attendance/absence/credit policy and ledger business logic; applied migrations; source identities; organization assignment ownership. No session-level recurring instructor or policy override fields.

Frontend-only: label/layout/entry-point reuse, conditional fields, form state, accessible dialog and human-readable summary of known fields. Backend-required: selectable initial business dates, authoritative future defaults/preview, complete conflict validation, retry semantics and booking persistence availability. Any schema proposal must be separated from application-only changes.

## Required test matrix for later implementation

Use isolated PostgreSQL databases and synthetic organizations. Inspect each existing integration/browser harness before running it; many suites mutate data.

| Area | Required cases |
|---|---|
| Entry points | Header/slot/date/group all use one form; exact group/date/time; one-hour same-day limit; cancel restores focus/week/filter state; old create deep link works |
| One-time | Only five relevant fields; no recurrence payload; scoped active alternative instructor; assignment not changed; explicit new provenance; known and uncertain request outcomes |
| Recurrence | Weekly/multiple days/2-week/52-week; monthly 1–12; date31/leap-year/fifth weekday/last-day; explicit start/end, inclusive end conversion; stable anchor across version changes |
| Unsupported | No DAILY enum request, no every-N-days/after-N promise, no bulk entire-series mutation; legacy Generate never called by new creation |
| Time | Browser timezone differs from org; date-only parsing, same-day end, spring gap skip/block distinction, EARLIER/LATER fold, UTC candidate timezone-version boundary, missing/ambiguous assignment |
| Conflicts | One-time vs saved and resolved recurrence; same group/different instructor; other group/same instructor; biweekly off-week and pauses not falsely blocked; unresolved candidates reported; concurrent writers/rollback |
| Identity | Source key unchanged on moved class; cancelled/completed/rescheduled/edited/legacy shadows remain authoritative; partial unique + schedule/date index retained; no artificial source identity on manual classes |
| History | Initial atomic failure leaves no stable row/version; historical versions/24 legacy sessions not relabelled; existing attendance/history/enrollment IDs/values unchanged |
| Dependent workflows | Roster uses saved startsAt enrollment interval; no roster-on-load; absence retains original policy/source; persisted booking root/leaf/capacity and credit ISSUE/CONSUME/RESTORE/FORFEIT/EXPIRE/REVOKE preserved |
| UX/errors | Summary relevant to type; one visible primary; first invalid field focus; duplicate-click lock; explicit conflict refresh; no blind retry after transport uncertainty |
| Accessibility | Modal trap/return includes select, radio and date/time inputs; Escape/Cancel/dirty/busy; error live regions; 390px/tablet/desktop/200% zoom; no hidden action behind sticky footer |

Existing coverage to reuse/extend:

- API: `apps/api/test/class-sessions-api.e2e-spec.ts`, `class-sessions-generation.e2e-spec.ts`, `class-sessions-schema.e2e-spec.ts`, `occurrence-materialization.e2e-spec.ts`, `occurrence-resolver.e2e-spec.ts`, `recurring-schedule-versions.e2e-spec.ts`, `recurring-schedule-pauses.e2e-spec.ts`, attendance/absence/booking cross-writer and cancellation suites.
- Pure calculation: `apps/api/src/class-groups/recurrence-calculator.spec.ts`, recurrence/version/timezone service tests.
- Web: `class-sessions-calendar.test.tsx`, `class-group-management.test.tsx`, `class-session-attendance.test.tsx`, booking tests.
- Playwright: `apps/web/e2e/calendar-click-to-create.spec.ts`, `class-sessions.spec.ts`, `class-sessions-calendar-projection.spec.ts`, `recurring-attendance.spec.ts`, `make-up-bookings-isolated.spec.ts`, `instructor-class-management.spec.ts`.

No existing test was removed, rewritten or executed as a mutation suite during Stage 8B.1. Test-source review is not a new passing execution claim.

## Migration decision

**Initial recommendation: application/DTO changes without schema migration** for shared UI, atomic first-version date fields and weekly/monthly rules. Existing effective dates/anchors/source/provenance columns suffice. Validate existing constraints and representative legacy unique tuple behavior on a fresh isolated clone before confirming no migration.

Durable command idempotency, native daily interval/count-end, explicit persisted exception/reconciliation state or a global series-end contract may need additive schema. Defer until approved, not hidden in the UX refactor. Never rewrite 19 applied migration SQL/checksums or the historical occurrence backfill to ease clean installs. Existing historical empty-install replay limitation stays documented.

## Local cutover considerations

This stage has no deployment. Any later release must:

1. Freeze reviewed source and API contract, distinguish frontend-only from combined API/web build requirements.
2. Capture fresh original read-only row/schema/history/trigger/client/process/archive baseline; protect all 28 datasets, 19 checksums, 47 triggers and existing backups.
3. Use isolated build/client/test context; unit-test API URL defaults must not inherit production-build overrides (Stage 7D.2D lesson).
4. Create fresh backup and isolated restore gate under explicit cutover authorization. No original mutation tests.
5. If a migration becomes necessary, stop for its separate approval. No automatic db push/reset/generate/deploy commands.
6. Restart only affected loopback runtimes when authorized; preserve compatible Prisma client if schema unchanged; keep watcher paused and old release available.
7. Read-only original smoke opens/cancels form and validates summary without Schedule/Generate/attendance/absence/credit/booking writes. Avoid mirror-synchronizing Group/Instructor reads; use safe pure APIs or isolated full workflows and disclose coverage limits.
8. Compare complete original IDs/values/hashes, schema/history/triggers, policies/ledger/bookings and archives. Any unexplained drift stops work; no automatic database restore.

## Decisions requiring approval before Stage 8B.2

- Contain accessible legacy Generate, including direct API callers; do not treat mere renaming as remediation.
- Implement shared One-time first, then enable Recurring only with atomic date/context/conflict contracts.
- Initially omit Daily and After N classes; retain structured weekly/monthly support.
- Recurring instructor follows assignment; alternative instructor applies only to one-time classes.
- No bulk saved-future-session reconciliation; explicit future timetable changes disclose protected saved records.
- Decide whether durable command idempotency and projected make-up availability belong to this release or separate milestones, with corresponding schema/deployment implications.

**GO for design review and separately scoped implementation planning. NO-GO to relabel legacy generation as Schedule Class or claim full recurring creation is frontend-only.** No Stage 8B.2 work has started.
