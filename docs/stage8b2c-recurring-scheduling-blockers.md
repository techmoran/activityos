# Stage 8B.2C — Recurring scheduling architecture blockers

## Decision

**STOP before implementation. NO-GO for the new recurring creation API or activation.** The authorization explicitly requires stopping if durable idempotency needs schema changes. No migration, API, service or UI change has been made. See the [architecture checkpoint and preservation report](stage8b2c-recurring-scheduling-foundation-report.md).

## B1 — Blocking: no supported durable recurring-command receipt

Evidence:

- `prisma/schema.prisma`: RecurringSchedule (line122), RecurringScheduleVersion (line239), ClassSession (line309) have no command key/fingerprint/result receipt.
- `apps/api/src/class-groups/dto/recurring-schedule.dto.ts`: creation has no idempotency key, selected start/end dates or receipt contract.
- `apps/api/src/class-groups/class-groups.service.ts:createSchedule`: creates a fresh UUID series/initial version, returns the series, and treats P2002 as a duplicate error. It does not recover a committed operation after response loss.
- Existing command-key/fingerprint fields belong to credit transactions, booking/event and policy commands. They have domain-specific required references, checks and audit semantics, not general scheduling-command storage.

The legacy unique weekday/time tuple is not a request key. It neither distinguishes same-key/different-payload from a different command nor stores the original successful response. Source-occurrence uniqueness protects dates within an already identified series, not creation of the series itself. Row/advisory locks do not retain command outcomes after commit/restart.

Do not use in-memory maps, UUID/business-ID encoding as an undocumented receipt, audit JSON in unrelated tables, or credit/booking/policy rows as substitutes. Original version effectiveTo may later close during a valid transition; reconstructing the original normalized request from current mutable rows is not a reliable receipt contract.

### Smallest proposed additive design — not implemented

Add one dedicated **RecurringScheduleCreationCommand** table, mapped to `recurring_schedule_creation_commands`. Proposed columns:

| Column | Proposed rule |
|---|---|
| organization_id | UUID, tenant FK, NOT NULL |
| operation | Fixed `CREATE_RECURRING_SCHEDULE`, NOT NULL; version the request fingerprint format separately |
| idempotency_key | UUID, NOT NULL; unique with organization_id and operation |
| fingerprint_version | Small integer, initially1; NOT NULL |
| request_fingerprint | SHA-256 hex, NOT NULL; length/hex check |
| normalized_request | JSONB object, NOT NULL; server-normalized immutable request |
| class_group_id | UUID, NOT NULL |
| schedule_id | UUID, NOT NULL |
| initial_version_id | UUID, NOT NULL |
| result_payload | JSONB object, NOT NULL; frozen original success envelope |
| created_at | TIMESTAMPTZ, database default, NOT NULL |

Use `(organization_id, operation, idempotency_key)` as the primary/unique command key. Composite FK `(schedule_id, organization_id, class_group_id)` targets existing RecurringSchedule candidate key. Composite FK `(initial_version_id, schedule_id, organization_id, class_group_id)` targets existing RecurringScheduleVersion candidate key. Group/organization relationships remain tenant-scoped. Use RESTRICT, no cascades, no historical backfill. Keep receipt rows immutable through restricted service access and a reviewed database update/delete guard. Do not expire/recycle successful keys in this initial contract.

This is a design proposal, not migration SQL or approval to create these objects. Validate exact Prisma relation wiring, SQL constraints and privileges/triggers in a separately authorized isolated migration stage.

Completed-receipt-only transaction:

1. Validate request syntax and normalize explicitly supplied business dates/rule/clock times/ambiguity policy without using today's mutable defaults in the fingerprint. Use operation/fingerprint-version and deterministic canonical JSON; sort/deduplicate only fields where equivalent semantics are explicitly allowed. Reject duplicate weekdays under existing validation rather than silently changing invalid input.
2. Begin transaction; lock organization row first. Look up the scoped command before active-state/conflict checks that could have changed after its original success.
3. Existing key + identical normalized request/fingerprint → return frozen original receipt. Different request →409 `IDEMPOTENCY_KEY_REUSED`. Replays must retain tenant authorization and must not re-run creation/mirror synchronization.
4. For a new key, acquire established ordered group/schedule/instructor locks, resolve/validate inside this transaction, and check conflicts.
5. Insert stable schedule, its explicit initial version and completed command receipt in the same transaction. No ClassSession, history, roster, absence, policy, credit or booking insert.
6. Failure rolls everything back; no committed PENDING record is needed. Organization serialization plus database uniqueness handles concurrent workers; recheck the command after locks. A uniqueness-race retry must leave the aborted transaction before relookup. Response loss/process restart returns the committed receipt using the same key.

Approval needed: an isolated additive schema/migration implementation/rehearsal for this receipt, followed later by separately authorized original cutover. No existing migration should be edited.

## B2 — Blocking activation: conflict checks are not shared authoritative write validation

Evidence:

- Ordinary create/edit/reschedule use `ClassSessionsService.assertNoSessionConflict` (line1027). It checks legacy weekday/time and ClassGroup.instructorId plus overlapping saved SCHEDULED sessions for the instructor. It does not universally evaluate versioned cadence/pauses/assignments or same-group/different-instructor saved overlaps.
- `ClassGroupsService.createSchedule` (line196) uses today's mirror and legacy weekly comparisons; monthly day/last-day conservatively compares every weekday.
- `RecurringScheduleVersionsService.create` serializes version append but does not perform organization-wide occurrence availability validation.
- Materialization has transaction-aware resolver and saved-shadow handling, but its saved overlap query is instructor-focused; do not represent it as complete group occupancy enforcement.
- Assignment changes, pause resume/cancellation and timezone changes can introduce future actual overlaps even when initial creation was conflict-free.

Organization-first row locking already serializes several relevant application writers. **Serialization alone does not repair an incomplete predicate.** A later one-time write can wait for a new monthly series then miss its actual recurrence by examining a representative legacy weekday. Conversely legacy checks can falsely reject a paused/off-cycle date.

Separately approve a narrowly shared transactional occurrence/conflict validator and its integration with one-time create/update/reschedule, materialization, schedule create/version append, and relevant assignment/pause/timezone changes. Inventory all affected writers, use organization → sorted scoped groups/rows → schedules → sorted instructors consistently, and test both race orderings. Keep capacity/student/booking protocols intact. Raw SQL writers bypassing the service protocol remain outside any application-level guarantee unless separately constrained.

Proposed comparisons: same tenant only; overlap `a.start < b.end && b.start < a.end`; same class group OR same effective instructor; merge persisted sources/replacements before filtering cancelled state; unresolved candidate configuration blocks rather than implies availability. Stable structured409 diagnostics should identify type, local date/time/timezone, safe group/instructor and occurrence identity. Never partially save/skip conflicting dates.

No complete global conflict guarantee can be claimed today. A bounded initial creator alone cannot protect against a later unvalidated writer. Resolve this before activation; no unprotected partial endpoint was added.

## B3 — API work needed: explicit initial dates and instructor semantics

Existing columns faithfully represent weekly/biweekly/monthly rules, but creation anchors/effectively starts at organization-local today and leaves its first version open. Additive DTO/service work can fix this **without a recurrence migration**, once B1 is approved.

Proposed contract: explicit inclusive local startDate/endDate, existing structured rule and HH:mm times, explicit EARLIER/LATER policy, and request key. Convert inclusive end to the next local calendar DATE, not +24 elapsed hours. Stable series + first version are one transaction. Recurring instructor follows effective ClassGroupInstructorAssignment; an alternative permanent assignment is a separate workflow. Do not add instructor identity to RecurringScheduleVersion or silently use a selected instructor for the whole series.

Proposed first bounded release: finite range at most56 inclusive local dates, at most56 candidate dates per single-series command (current calculation ceiling), no eager sessions; wider/no-end lifetime checks require separately agreed guarantees/chunking. Report zero dates/skips explicitly. These are proposed API limits, not implemented product behavior or a claim of unlimited future conflict safety.

## B4 — Compatibility and security decisions

- Legacy unique `(class_group_id, day_of_week, start_time, end_time)` includes archived identities and can reject non-overlapping periods/different structured cadences. Initially fail closed with an explicit series-key collision; do not delete/reuse history or silently relax the constraint. Relaxation, if needed, requires separate migration approval.
- Current scheduling controllers use DemoOrganizationService context and lack authenticated RBAC. Existing credit/booking development guards are not production authentication. A new isolated recurring endpoint should be disabled by default, denied in production, and enabled only by explicit local/test configuration using a narrowly scoped development guard. Public readiness remains NO-GO. Preserve old APIs; any new opt-in contract must avoid imposing unsupported required fields on their existing callers.
- Initial rule's selected weekday should match its intended start semantics: weekly same weekday and interval2 yields exact14-day dates; existing multi-weekday cadence uses Monday-containing anchor weeks. Monthly missing29–31/fifth dates skip, never clamp; Last day remains a separate rule.

## Recommended separately approvable follow-up

1. Approve receipt schema and isolated migration/restart/race/rollback tests; no original deployment.
2. Approve scoped cross-writer conflict hardening and bounded-horizon semantics, using existing calculator/resolver inside caller transactions.
3. Implement atomic explicit-date recurring creation behind a disabled-by-default local guard; reuse stored series/version/assignment/timezone logic.
4. Run all requested isolated regression/concurrency/preservation gates. Keep UI Recurring unavailable and legacy Generate410.
5. Review activation separately only after all blockers pass. Public deployment/authentication remains a distinct milestone.
