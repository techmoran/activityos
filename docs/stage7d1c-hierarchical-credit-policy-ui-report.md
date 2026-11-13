# Stage 7D.1C — Hierarchical Credit Policy UI Report

## Outcome

Implemented and verified in isolation. No original-environment deployment, migration, override enablement or runtime restart occurred. The original pilot continues serving its existing build until a separately authorized cutover.

Reviewed the complete Stage 7D.1A architecture and Stage 7D.1B backend report, existing UI/API contracts, routing, tests, `apps/web/AGENTS.md` and the installed Next.js client-component guide. Existing uncommitted Stage 7D.1B and Stage 7C work was preserved.

## Routes, components and navigation

New files:

- `apps/web/src/app/settings/page.tsx`: Organization Settings route at `/settings`.
- `apps/web/src/lib/policy-api.ts`: actual backend policy/result types, explicit-offset future-boundary validation and timezone display formatting.
- `apps/web/src/components/policy-summary.tsx`: shared source/rules/version/effective-date display.
- `apps/web/src/components/session-policy-preview.tsx`: read-only session/group preview.
- `apps/web/src/components/credit-policy-panel.test.tsx`: focused hierarchy/validation/error tests.
- `apps/web/e2e/credit-policy-isolated.spec.ts` and `apps/web/playwright.policy-isolated.config.ts`: guarded real-API browser verification; no protected-runtime webServer entries.
- This report.

Updated files:

- `management-shell.tsx`: Settings now points to `/settings`, with active navigation styling.
- `credit-policy-panel.tsx`: shared organization/group administration, review before writes, history, scheduled changes, explicit inheritance transitions, safe retries and refresh.
- `class-group-management.tsx`: collapsed Policies workspace section, lazy loaded only when expanded.
- `class-sessions-calendar.tsx`: read-only policy preview in persisted and projected details; existing actions preserved.
- `absence-management.tsx`: removes editable policy administration, links to Settings, displays the recorded policy and explicit review reason.
- `credit-management.tsx`: preserves operational Absences navigation and handles historical group-scoped credit policy display.
- `lib/absence-api.ts` and `lib/credit-api.ts`: nullable organization reference and tagged historical scope, matching Stage 7D.1B.
- `absence-management.test.tsx`: attached-policy and operational-navigation assertions.
- `credit-issuance-panel.test.tsx`: preserves existing coverage while requiring the new review confirmation before policy writes.
- `app/globals.css`: incremental panel, confirmation, form and responsive styling.

No backend source, schema, migrations or dependencies changed during Stage 7D.1C. Earlier Stage 7D.1B changes remain uncommitted and intact.

### Organization Settings

Navigation: sidebar **Settings → Absence & Make-up Policy**, local route `/settings` after cutover. The former `/#settings` placeholder is replaced.

Shows the current effective organization policy, source, credits enabled/disabled, notice hours, effective boundaries, version, timezone, server as-of timestamp, scheduled versions and paginated history. Future creation uses the existing organization API. An inline review captures the proposed values before confirmation; no write occurs merely by opening Settings or reviewing a change.

The same administration component is reused, rather than copied. Absences no longer contains the editable policy panel; its Settings link preserves discoverability. Explicit legacy approval remains available in Settings for applicable legacy versions, with a reason and review warning. Its reason field is hidden when no legacy version requires approval.

### Class Group Policies

Navigation: Class Group detail → **Policies**, anchor `#policies`.

No configuration is created when a group inherits. The panel reads the effective tagged source and history from the scoped backend. It clearly distinguishes Organization Default from Class Group Override. Full future overrides and effective-dated return-to-inheritance require review, a reason and an explicit timestamp. Return transitions do not copy organization rules.

Commands use the latest timeline ID, including pending versions, as the expected predecessor. Historical pagination does not accidentally use a historical page's last row for concurrency. The pending command retains its idempotency key after a failed response; duplicate confirmation is guarded. Refresh discards stale review state and reloads effective rules, including updated organization defaults for inheriting groups.

History and upcoming summaries are bounded; pagination provides the full timeline. Current values are explicitly as-of the server response. Refresh/reload re-evaluates the policy; there is no background mutation or activation job.

### Class Session details

Persisted sessions call `GET /class-sessions/:id/credit-policy`; projected occurrences use their existing group ID with the group preview endpoint. Both show source, credit enablement, notice hours and policy version/dates.

The panel explicitly says the preview is the policy for an absence recorded now and an already-recorded absence retains its original version. It has no policy mutation controls. Attendance, absence, edit, cancel, reschedule and projection materialization entry points remain unchanged.

### Historical absences and credits

The display uses the absence/credit's attached `resolvedPolicy`, with scoped-reference fallbacks for compatible older organization-only responses. It does not fetch today's group default to substitute for history. Ineligible absences retain their existing eligibility explanation, and recorded review reasons are visible. Credit details support the newly nullable organization policy relation without crashing.

## Contracts and validation

All requests use the existing API client. No invented backend fields or session policy identities were introduced.

- Organization effective summary/history/create use `/organization/credit-policy` and `/organization/credit-policy-versions`.
- Group effective/history/create use `/class-groups/:id/credit-policy` and `.../credit-policy-versions`.
- Return uses `.../credit-policy-inheritance` with command metadata only.
- Group commands include `expectedLatestVersionId`, a UUID idempotency key, reason and explicit future boundary; organization creation retains its existing contract.
- Client validation rejects missing offsets, invalid calendar dates, past dates, sub-millisecond boundaries and invalid override notice hours. The backend remains authoritative. Returning to inheritance does not depend on unused override rule values.
- Effective timestamps display both the organization timezone and the original explicit instant. No independent recurrence or DST conversion logic was added.
- Errors preserve entered/reviewed values and never show success on failed writes. Authorization/foundation rejections disable further confirmation until refresh/review.

No client-side behavior bypasses local development guards or enables original override writes.

## Verification results

| Verification | Result |
| --- | --- |
| Full web unit suite | 18 files, 196 tests passed |
| Final focused policy/absence/issuance rerun | 3 files, 29 tests passed |
| API unit suite | 21 suites, 172 tests passed |
| Hierarchical policy PostgreSQL tests | 21 passed |
| Existing absence PostgreSQL tests | 24 passed |
| Existing credit issuance PostgreSQL tests | 29 passed |
| Existing credit lifecycle PostgreSQL tests | 20 passed |
| Existing booking API PostgreSQL tests | 36 passed |
| Existing cancellation PostgreSQL tests | 34 passed |
| Existing make-up attendance PostgreSQL tests | 27 passed |
| Total isolated PostgreSQL tests | 191 passed |
| Web TypeScript checks | Passed |
| Web lint | Passed, no remaining warnings |
| Web production build | Passed, including `/settings` |
| Focused real-API Playwright | Both scenarios passed |
| Final mobile/CSS/read-only browser recheck | Passed |
| Tracked/new-file whitespace checks | Passed |

Initial verification found eagerly mounted group policy requests colliding with unrelated test fixtures; the group panel now loads only on expansion, and malformed history responses show an error rather than crashing. Existing policy tests were updated to confirm review before POST, not weakened. An initial browser assertion incorrectly required a joined policy's effectiveTo to remain NULL: the approved lifecycle closes that boundary. The corrected assertion verifies the absence and every applied rule/association remain identical while allowing only that end-boundary closure. Final tests pass.

Regression setup initially encountered an already-used isolated schema-gate name and then an active-template database. No existing database was overwritten or disconnected. New unique databases were created from the inactive clean rehearsal template; booking regressions then passed. Induced failure logs in backend rollback tests are expected assertions, not unresolved errors.

## Real browser evidence and isolation

Evidence directory: `/tmp/activityos-7d1c-20261113T070046Z`.

- PostgreSQL: `activityos_7d1c_browser_20261113`, a new clone of the verified Stage 7D.1B rehearsal, not the original database.
- API: task-owned loopback port 4517, current compiled Stage 7D.1B module and isolated generated client, synthetic organization context and local write guards enabled only for that process.
- Web: task-owned production build on loopback port 3417, API URL compiled to 4517.
- Playwright has no default webServer startup and rejects any browser request to protected ports 3000/4000. It verifies the isolated launcher PID and fixture database identity before running.
- Real writes verified organization future-version creation, group override creation, return-to-inheritance, reload persistence and future resolution. No API responses were mocked in these browser tests.
- Read checks verified session policy with no editing controls, Attendance/Record absence entry points, attached historical absence policy, review reason, Settings navigation and booking navigation.
- Mobile screenshot and document-width assertion verified a 390-pixel layout without horizontal overflow. Screenshots `group-policies.png` and `settings-mobile.png` were visually reviewed; form spacing/checkbox alignment was refined and rechecked.
- The complete historical synthetic absence was unchanged except the related policy object's explicitly expected range closure. All copied original dataset rows in the browser clone were independently compared by ID and original columns and remain unchanged.
- Only task-owned isolated API/web processes were stopped after verification. Synthetic records, append-only audit history and isolated databases are retained; no audit cleanup or trigger disabling occurred.

The full historical Playwright suite was not run. Browser coverage here is focused acceptance with real API responses, not a claim that all browser workflows were re-executed.

## Original environment preservation

Read-only original identity: `activityos.public`, PostgreSQL 17.11, Demo Dance Academy `e0fbc43b-b467-4927-9b94-eaf4f8150195`.

All 26 captured application datasets match pre-task primary-key inventories and complete canonical row values. All 20 migration-history rows are unchanged (18 successful plus two historical rolled-back rows); all 18 successful checksums match repository files. Original schema inventory, function bodies, constraint definitions and enabled trigger states match the pre-existing verified inventory. All 42 protection triggers remain enabled.

All 127 captured original generated-client files retain their hashes. Original API health remains HTTP 200. Original watcher PID 12355 remains paused (`T`). The original API/web were not restarted, the watcher was not resumed, original override writes were not enabled, and existing backups were not modified.

Canonical preservation hashes are recorded in `/tmp/activityos-7d1c-20261113T070046Z/original-preservation.json`; clone comparisons in `clone-original-row-preservation.json` and summary in `preservation-summary.json`. Serialization follows Stage 7D.1B: read-only repeatable-read UTC/ISO SQL row JSON ordered by primary key, sorted JSON object keys, UTF-8 compact serialization plus newline, SHA-256.

| Protected dataset | Unchanged count |
| --- | ---: |
| `absence_make_up_events` | 6 |
| `absence_requests` | 3 |
| `attendance_events` | 50 |
| `attendance_records` | 31 |
| `attendance_sheets` | 10 |
| `class_group_instructor_assignments` | 7 |
| `class_group_make_up_compatibilities` | 3 |
| `class_groups` | 6 |
| `class_session_history` | 36 |
| `class_sessions` | 32 |
| `credit_transactions` | 0 |
| `enrollments` | 42 |
| `instructors` | 6 |
| `legacy_credit_policy_approvals` | 0 |
| `make_up_attendance_events` | 0 |
| `make_up_attendance_records` | 0 |
| `make_up_booking_events` | 0 |
| `make_up_bookings` | 0 |
| `make_up_credits` | 0 |
| `organization_make_up_policy_versions` | 1 |
| `organization_timezone_versions` | 1 |
| `organizations` | 1 |
| `recurring_schedule_pauses` | 0 |
| `recurring_schedule_versions` | 6 |
| `recurring_schedules` | 6 |
| `students` | 27 |

No original policies, absences, students, attendance records, credits, ledger entries or bookings changed. Disabled historical policies were not enabled or rebound to make test absences eligible. No additional schema migration was created in this stage.

## Cutover requirements and recommendation

**GO for controlled local cutover preparation/review. NO-GO for executing the original cutover without separate authorization.**

Before making this UI live:

1. Authorize and verify the existing Stage 7D.1B migration on the original database using fresh backup/restore and preservation gates.
2. Coordinate a compatible Prisma client/API build and this web build; the current original API has not received these contracts. Do not deploy just the new UI and assume the original runtime supports group policy endpoints.
3. Keep `GROUP_CREDIT_POLICY_WRITES_ENABLED` off until both historical displays and all scoped backend readers/triggers are deployed and smoke-tested. Any enablement/restart/client replacement requires explicit original-environment approval.
4. Retain local-only mutation boundaries. Production authentication and administrator RBAC are still absent; this is not public production readiness.
5. Retain historical replay limitations and immutable history. Do not reset databases or rewrite existing migration files to simplify deployment.

Settings and policy panels refresh on explicit refresh/reload rather than polling. Supported rules remain one credit/720 elapsed hours and ABSENT/EXCUSED; no new policy domain, attendance behavior, booking rules or recurrence changes were implemented.

No Git staging, commit, push or public deployment occurred. Stage 7D.1C stops here.
