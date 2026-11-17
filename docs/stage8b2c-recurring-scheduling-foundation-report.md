# Stage 8B.2C — Recurring scheduling backend foundation

November16, 2026 · America/Los_Angeles

## Executive decision

**Architecture checkpoint completed. Implementation stopped before code changes. NO-GO for the new recurring-creation capability or activation.**

The existing recurrence model supports the requested weekly, every-two-weeks and monthly calculations. However, the mandatory durable create-command idempotency contract needs separately reviewed persistence. No supported scheduling command receipt exists. The task explicitly requires stopping rather than adding a migration or an in-memory substitute. A second activation blocker is incomplete version-aware cross-writer conflict validation.

Only this report and [the blockers/design proposal](stage8b2c-recurring-scheduling-blockers.md) were created in the repository. No API/service/DTO/schema/migration/test/UI source was changed. No partial endpoint was registered. Existing Class Group scheduling endpoints and the unavailable Recurring option in Schedule Class remain as deployed.

## Mandatory architecture checkpoint

| Required question | Actual implementation and conclusion |
|---|---|
| 1. Existing model | RecurringSchedule is the stable series and legacy weekday/time mirror; RecurringScheduleVersion owns structured rule, local effective dates/anchor, times, timezone-version reference and DST policy. OrganizationTimezoneVersion uses UTC intervals. ClassGroupInstructorAssignment owns local effective instructor assignment. RecurringSchedulePause suppresses local intervals. ClassSession stores dated state and source identity; history/dependent domains reference persisted facts. |
| 2. Supported patterns | WEEKLY/WEEKLY_DAYS supports mask of ISO weekdays1–7, interval1–52; interval2 is biweekly. MONTHLY interval1–12 supports day1–31, nth weekday1–5, last weekday and separate last day. Invalid mutually exclusive fields are rejected. No DAILY/count-end schema. |
| 3. Versions/effective dates | Stable schedule ID plus separate version IDs; DATE `[effectiveFrom,effectiveTo)`. Anchor survives version changes unless explicitly reset; inferred legacy anchors require confirmation. Existing append can close the last open version and insert another; it does not overwrite its recurrence payload. Initial creation currently uses local today as effectiveFrom/anchor and no end. |
| 4. Projection/persistence | Calendar resolves expected virtual dates read-only and merges persisted state before status/instructor filtering. Saved source identities win. Calendar does not create sessions on load. Recurring creation should save only series/version/receipt, not eager sessions. |
| 5. Materialization identity | `(organizationId,recurringScheduleId,sourceOccurrenceDate)` partial unique index; source date independent of edited sessionDate. Existing persisted identity is returned first, including cancelled/completed/edited/rescheduled sources. Expected version/timezone/assignment evidence is checked for a new occurrence. |
| 6. Conflicts | Resolver diagnoses projected overlaps within a group; materialization adds bounded related-group instructor checks. Ordinary one-time create/edit/reschedule and legacy initial-rule checks still consult representative legacy weekday/time and instructor mirrors. Same-group/different-instructor saved overlap is not universally enforced. Shared locks exist, but conflict predicates differ. |
| 7. Uniqueness | Legacy stable-series tuple `(classGroupId,dayOfWeek,startTime,endTime)`; scoped series/version FKs; non-overlapping version, assignment, timezone and active pause intervals; session schedule/date unique and partial stable occurrence identity; one direct reschedule replacement. No scheduling command-key/request-fingerprint/result uniqueness. |
| 8. Cancel/reschedule | Cancellation retains original row/history and suppresses its source projection. Reschedule creates a linked replacement, cancels original and appends history atomically; source identity remains on original. Attendance and booking guards/canonical chains constrain permitted changes. No automatic regeneration/reconciliation. |
| 9. Migration required? | Not for recurrence pattern representation or explicit first-version dates. **Yes for the recommended durable command receipt**, which is required by this task. Stop condition triggered. No migration implemented. |

Checkpoint is source-derived, corroborated by SELECT-only live schema/baseline inspection; no mutation experiment was used to reach it.

## Exact implementation evidence

Primary sources inspected:

- `prisma/schema.prisma`: RecurringSchedule line122; OrganizationTimezoneVersion line220; RecurringScheduleVersion line239; ClassGroupInstructorAssignment line273; RecurringSchedulePause line294; ClassSession line309; ClassSessionHistory line363. Existing credit, booking and policy command fields reviewed separately; these are not scheduling receipts.
- `prisma/migrations/20261103110000_scheduling_v2_database_foundation/migration.sql`: scoped composite FKs, effective-period ordering/exclusions, rule/time/provenance checks. Monthly extensions `20261103130000_scheduling_v2_monthly_last_weekday_enum` / `20261103130100_scheduling_v2_monthly_last_weekday_constraint` were inspected against the migration inventory.
- `prisma/migrations/20261104100000_class_session_occurrence_identity/migration.sql`: partial source identity index and historical verified mapping; not modified or rerun.
- Attendance, absence, credit, booking/make-up attendance and hierarchical policy migration definitions: tenant references, immutable audit and command-domain constraints reviewed where relevant to storage reuse/protection.
- `apps/api/src/class-groups/class-groups.controller.ts`: existing create/version/pause/materialization routes, no newly introduced guard/endpoint.
- `apps/api/src/class-groups/class-groups.service.ts`: createSchedule line196 (mirror synchronization before transaction, today-anchor, legacy conflict comparison); lock helpers line365 onward.
- `apps/api/src/class-groups/dto/recurring-schedule.dto.ts`: current creation fields; no start/end-date or command-key contract.
- `apps/api/src/class-groups/recurring-schedule-versions.service.ts`: create line129, organization/group/parent locks, preserved/confirmed anchor, latest-version rules and half-open closure.
- `apps/api/src/class-groups/recurrence-rule.ts`, `recurrence-calculator.ts`: normalization and deterministic cadence, range, time, DST/pause semantics.
- `apps/api/src/class-groups/occurrence-resolver.service.ts`: read-only batch line188 and transaction-aware line391; candidate timezone selection, assignment and diagnostics.
- `apps/api/src/class-sessions/class-sessions.service.ts`: listCalendar line97; createOneTime line375; update411; cancel460; reschedule489; materialize547; materialization conflicts630; retired generator; ordinary conflict helper1027; organization/group/instructor locks1079 onward.
- `apps/api/src/class-sessions/session-time.ts`: Temporal/IANA/local date handling, MAX_GENERATION_DAYS56 and distinct Calendar window bound.
- `apps/api/src/class-groups/class-group-instructor-assignments.service.ts`, `recurring-schedule-pauses.service.ts`, `apps/api/src/organization/organization-timezone.service.ts`, `apps/api/src/common/organization-row-lock.ts`: related lifecycle/locking behavior.
- `apps/api/src/main.ts`, `app.module.ts`, `common/demo-organization.service.ts`, development credit/booking guards: routing/strict validation/context and existing local-only security limitations. Scheduling has no production authenticated RBAC boundary.
- Existing source/tests for attendance/absence/credit/booking associations and session lifecycle; `apps/api/test/occurrence-materialization.e2e-spec.ts`, `occurrence-resolver.e2e-spec.ts`, `recurring-schedule-versions.e2e-spec.ts`, `recurring-schedule-pauses.e2e-spec.ts`, `class-sessions-api.e2e-spec.ts`, `class-sessions-schema.e2e-spec.ts`, `booking-cross-writer.e2e-spec.ts`, and recurrence calculator unit tests.
- Requested Stage8B.1 architecture/plan/UX and containment/B-C/D0-C/D2-C reports. Their historical statements about an active unsafe generator are superseded by the actual current unconditional410 implementation.

## Recurrence/date/time assessment

Existing schema can store an explicit inclusive start date as initial effectiveFrom and confirmed anchor; inclusive end maps to next local DATE as exclusive effectiveTo. That is calendar arithmetic, not adding24 elapsed hours. Initial creation needs DTO/service extension, not “create today then add a future version.” The latter would leave unwanted earlier dates and split failure outcomes.

Weekly single weekday anchored to the selected start yields seven-calendar-day cadence; interval2 yields14 days. Existing multi-weekday calculation uses the Monday-containing anchor week. Monthly cadence uses month difference from the anchor month. Nonexistent day29–31/fifth weekday is skipped; last-day/last-weekday are explicit separate patterns, not fallback/clamping.

Examples derived from the algorithm, **not newly executed tests**:

- Tuesday weekly from November17, 2026 through December1 inclusive → Nov17, Nov24, Dec1.
- Same interval2 → Nov17, Dec1, independent of changing UTC offset.
- Day31 anchored January2028 → Jan31, Mar31; no February date. A 56-day request window must be respected when querying these separately.
- Last-day February → Feb29 in2028 and Feb28 in2027.

The existing pure calculator/resolver caps each request at56 inclusive local dates; Calendar remains seven-day/date-range based. This is not a stored all-time series limit. Proposed initial safe new-command scope and occurrence-count caps are specified in the blockers proposal; no limit/endpoint was implemented. Wider lifetime/no-end conflict guarantees remain an explicit decision, not an assumption.

Time resolution reuses organization timezone versions using UTC candidate acceptance and authoritative date-effective instructor assignment, not compatibility mirrors. Spring-forward gaps are skipped/reported by current recurring calculation, fall ambiguity uses explicit EARLIER/LATER, and same-day local end must follow start with positive resolved duration. Pauses suppress `[startsOn,endsBefore)` without changing anchors/catch-up. Existing timezone ambiguity diagnostics are not treated as available time. No historical date/instant is reinterpreted.

## Conflict, transaction and idempotency conclusions

Established organization row locking is reusable across current session and schedule writers. Extend resolution only through `resolveOccurrencesWithinTransaction`, not the independent repeatable-read snapshot followed by an unrelated insert. Use half-open UTC overlap comparisons with same-group OR effective-instructor constraints, merge saved shadows first, and return scoped deterministic conflict diagnostics. Serialize and evaluate authoritative predicates inside the same transaction; do not confuse waiting on a lock with checking the correct recurrence.

Ordinary one-time/create/edit/reschedule still use legacy recurrence comparison. Version/assignment/pause-resume/timezone changes can also create later overlaps without a comprehensive occurrence check. No complete all-writer/global conflict guarantee can be claimed. A new creator must remain unexposed until an explicitly bounded cross-writer strategy is approved and race-tested in both orderings.

There is no supported durable scheduling request receipt. Existing source identity guarantees idempotent persistence of a known dated recurring occurrence, **not** idempotent creation of a new series. Existing credit/booking/policy command stores cannot be reused without fabricating unrelated domain facts. A same-weekday/time P2002 conflict is not a successful retry receipt. Memory/locks alone cannot resolve response loss across API workers/restarts.

Recommended additive receipt, exact field/key/FK proposal, transactional flow, retention and rollback semantics are in the blockers document. Receipt + stable schedule + first version must commit together; no historical backfill, no existing-session update, no original migration under this authorization. New creation should follow class-group assignments; it must not introduce a second permanent instructor source.

## Projection, exceptions and historical dependencies

Keep current series/date identity and materialization returning existing state first. The Calendar's saved-first merge prevents a cancelled/rescheduled source from reappearing. A rescheduled replacement occupies its actual new interval; the source's cancelled interval does not become ordinary availability by forgetting its source key. Keep unknown legacy identity conservative rather than guessing current sessionDate is its origin.

New initial rule saves no ClassSession or history. Attendance roster initialization remains explicit and uses persisted startsAt/historical exact Enrollment. Absence retains recorded source/version/timezone/policy facts. Credits, expiry/ledger and booking root/leaf/cancellation/attendance history remain untouched. Booking eligibility still uses persisted destinations; this task does not make every projection bookable or initialize attendance to create availability.

Existing row/key/FK/history restrictions are retained; no deletion, relabeling or cascading cleanup proposed. Version creation only affects its explicit future rule; no saved session reconciliation or rewriting old business dates.

## API/security status

**No API change.** Existing POST `/api/v1/class-groups/:id/schedules` remains its legacy-compatible versioned creation contract; version and single-occurrence materialization routes remain unchanged. No idempotency/start-date claims are added to it. No new production-capable recurring endpoint or UI toggle was introduced.

For a future approved contract: organization comes from context; active group and instructor/assignment references must be scoped; request normalization and key validation must be strict; conflict and key-reuse responses distinct from validation/internal errors. Existing demo/local guards are not authenticated authorization. A new candidate-only operation must be disabled by default/denied in production pending an actual authorization boundary; do not silently expose it via the existing unguarded controller. Public readiness remains NO-GO.

Legacy `generateFromSchedule` continues throwing HTTP410 `LEGACY_SESSION_GENERATION_DISABLED` before organization/mirror access. It was not called on original data.

## Read-only original preservation verification

Current branch **main**, HEAD **1efc0ce2104715bbabc231d9a28b2e3ce7903e09**. Working tree was clean at entry (the owner committed prior work since the cutover); the historical cutover HEAD is not treated as current. No branch/commit operation performed.

Verified SELECT-only identity: **activityos.public**, PostgreSQL **17.11**, cluster **7703460644745400354**; Demo Dance Academy **e0fbc43b-b467-4927-9b94-eaf4f8150195**, America/Los_Angeles. Complete rows/schema match the latest accepted D2-C baseline, including all historical policy associations.

- All28 application datasets and migration history match full IDs/values/counts/hashes. Current data includes32 sessions,36 history records,42 enrollments,6 groups/schedules/versions/instructors,7 assignments,10 attendance sheets,31 records,50 attendance events,3 absences and empty credit/booking ledgers.
- All19 successful applied checksums match repository SQL;21 migration-history rows include the two retained rolled-back rows. All47 protection triggers remain enabled/unchanged.
- All2,524 previously protected files and all23 existing dump archives match their recorded hashes. Activated web artifacts are unchanged; no client generation or backup modification.
- Web **30411:3000** and API **60691:4000** remain in their recorded working directories/start identities, health200. Watcher **12355** paused T. No process restart or additional runtime.
- Only safe health/settings requests were made; no mirror-synchronizing Class Group/assignment API was invoked. SQL helper uses REPEATABLE READ READ ONLY with stable UTC/ISO serialization.

Private evidence:

`/Users/rrishiraj/ActivityOS-backups/stage8b2c-inspection-20261116T204248Z`

Includes summary, complete before-values/schema, primary-key-ordered canonical SHA-256 digests, source inventory, protected file/archive hashes and runtime evidence. This directory is new inspection evidence, not a new database backup; existing backups were not modified.

## Tests and files changed

No new implementation was made, so no unit/integration/browser mutation tests, build, migration rehearsal, package install or Prisma generation was run. **No test pass count is claimed for Stage8B.2C.** Existing test sources were inspected for reuse, not represented as newly passing. The prior D2-C233/173/45/18 counts are historical evidence only.

Executed: SELECT-only complete-value/schema comparisons, migration checksum verification, trigger/file/archive/runtime health checks, tracked source preservation and `git diff --check` plus new-document whitespace checks. No isolated write fixtures/database were necessary after the mandatory architecture stop.

Files added:

1. `docs/stage8b2c-recurring-scheduling-foundation-report.md`
2. `docs/stage8b2c-recurring-scheduling-blockers.md`

No application/test/schema/migration/configuration or previously tracked document changed. No staging/commit/push.

## Next approval and GO/NO-GO

Approve a separately scoped **isolated durable scheduling-command receipt foundation** (additive schema/migration, no original deployment), and the narrowly bounded cross-writer conflict validation described in the blockers proposal. Then implement/retest explicit-date initial recurring creation behind a local disabled-by-default boundary. Required future gates include restart/response-loss/same-key-different-request and concurrent-worker idempotency, both conflict race orders, rollback, recurrence/DST/timezone/anchor boundaries, historical references and existing one-time/UI/410 regressions.

**GO for review of this design proposal. NO-GO for Stage8B.2C implementation/activation under the current no-migration authorization.** Original pilot and its accepted one-time/autocomplete/accessibility features remain healthy and unchanged. No recurring UI activation, migration, public deployment or subsequent stage begun.
