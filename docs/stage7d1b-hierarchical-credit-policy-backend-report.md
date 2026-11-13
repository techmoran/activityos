# Stage 7D.1B — Hierarchical Credit Policy Backend Report

## Outcome and deployment boundary

Backend implementation is complete and verified in isolation. Ready for Stage 7D.1C UI work; **not enabled or deployed in the original environment**. There is no session-level policy editor or override.

Original identity verified: PostgreSQL 17.11, database `activityos`, schema `public`, Demo Dance Academy organization `e0fbc43b-b467-4927-9b94-eaf4f8150195`. Branch `main`, starting HEAD `53ce38c142beffc99191a10cda0ff6fd0d3ee979`.

The complete Stage 7D.1A design and existing policy, absence, credit, booking and attendance paths were reviewed first. Its recommendations are implemented: notice-time selection, full overrides, future-tail appends, explicit INHERIT versions, dual scoped policy references, and disabled-by-default override writes. The known public authentication/RBAC gap is retained as a deployment blocker, not represented as resolved.

## Files changed

Existing tracked files:

- `prisma/schema.prisma`: new group policy mode/version/event models and relations; optional organization-policy reference plus nullable group-policy reference on absences and credits; complementary source relations/candidate key. Prisma formatting changes alignment only outside these additions.
- `apps/api/src/app.module.ts`: registers new controllers/service.
- `apps/api/src/absences/absence-requests.service.ts`: shared hierarchy resolution at recording time, immutable evidence, dual-scope history/review reads and normalized list/detail rules.
- `apps/api/src/credits/credit-eligibility.service.ts`: evaluates the recorded rule from either scope; legacy approvals remain organization-only.
- `apps/api/src/credits/credits.service.ts`: preserves the absence's exact scoped reference on issuance and returns normalized historical policy/source details.
- `apps/api/test/absence-requests.e2e-spec.ts`: a non-null TypeScript assertion for the existing organization-only fixture after the reference became nullable; all existing behavioral assertions retained.

New files:

- `prisma/migrations/20261113070000_hierarchical_credit_policy/migration.sql`.
- `apps/api/src/credit-policies/policy.dto.ts`.
- `apps/api/src/credit-policies/policy-resolver.ts`.
- `apps/api/src/credit-policies/policy-resolver.spec.ts`.
- `apps/api/src/credit-policies/group-policy.service.ts`.
- `apps/api/src/credit-policies/group-policy.controller.ts`.
- `apps/api/test/group-credit-policy.e2e-spec.ts`.
- This report.

No frontend files or dependencies changed. Pre-existing untracked `docs/stage7c7-controlled-local-cutover-report.md` and `docs/stage7d1a-hierarchical-credit-policy-architecture.md` were preserved. No applied migration was edited.

## Schema and migration

Migration: `20261113070000_hierarchical_credit_policy`.

Exact SQL SHA-256: `34d0c27e4cc2b93ccb89ae2e18c85aedca4667c44a8fbeffeb58cad300109977`.

The migration uses explicit BEGIN/COMMIT and a five-second lock timeout. It creates `ClassGroupPolicyMode` (OVERRIDE/INHERIT), `class_group_make_up_policy_versions` and `class_group_make_up_policy_events`; no existing application rows are updated/backfilled/deleted.

Each group version carries stable organization/group identity, revision, effective UTC range, full override rules or an empty inheritance selector, command key/fingerprint and server provenance. Events retain transition reason, previous/new version IDs and command identity. Existing groups inherit without requiring rows or inferred historical dates.

Protections include:

- Composite organization/group foreign keys and scoped policy candidate keys.
- GiST exclusion for overlapping group ranges, positive revisions and strictly ordered `[from,to)` endpoints.
- Complete mutually exclusive OVERRIDE/INHERIT configuration checks, non-null validated ABSENT/EXCUSED arrays without duplicates, notice 0–8760, fixed quantity one and lifetime 30 days.
- Immutable group configuration; one permitted open-range closure; closure cannot invalidate an attached absence notice. Group history and events cannot be deleted/truncated, and events cannot be updated.
- Existing organization immutability guard extended to reject closure that excludes an attached historical notice.
- Both existing `policy_version_id` columns become nullable, with compensating XOR checks requiring exactly one organization/group rule reference. Old rows keep their organization references unchanged; new group-reference columns remain NULL on old rows.
- Existing organization credit-to-absence FK retained; complementary group credit-to-absence composite FK ensures matching absence, organization, student, policy, enrollment and group. MATCH SIMPLE skips only the inactive reference branch; XOR ensures the other branch is populated.
- Group credits cannot carry organization legacy approvals. INHERIT selectors and out-of-range group policy references are rejected on absence insertion.

The complete existing `validate_make_up_credit` function is preserved with a scoped policy-selection branch, NULL-safe reference comparisons, recorded-interval validation and scoped issuance evidence. Attendance, source identity/rescheduling, enrollment, notice, acknowledgement, ledger and original-expiry protections remain enforced. No booking/cancellation/attendance functions are replaced. Issuance still requires its atomic ISSUE ledger entry.

Lock duration is bounded by transaction length and lock timeout; existing-table ALTERs/index validation take locks. Original deployment still requires its own maintenance/recovery approval. This is a schema expansion with a reviewed NOT NULL relaxation, not a strictly additive constraint-only change.

## API contracts

All paths use `/api/v1` and `{ data: ... }` envelopes.

| Method/path | Response/operation |
| --- | --- |
| GET `/organization/credit-policy` | Trusted asOf, effective default, up to 25 upcoming defaults |
| GET `/class-groups/:id/credit-policy?asOf=<optional-offset-instant>` | Read-only effective hierarchy preview |
| GET `/class-groups/:id/credit-policy-versions?page=1&pageSize=25` | Timeline/history plus events; page sizes 10/25/50 |
| POST `/class-groups/:id/credit-policy-versions` | Future-effective complete override |
| POST `/class-groups/:id/credit-policy-inheritance` | Future-effective return to default |
| GET `/class-sessions/:id/credit-policy?asOf=<optional-offset-instant>` | Same group preview, session ID, explicit nonbinding explanation |

Existing organization policy aliases and their mutation guard remain unchanged.

Override request example:

```json
{
  "effectiveFrom": "2035-01-01T00:00:00Z",
  "idempotencyKey": "<uuid>",
  "expectedLatestVersionId": null,
  "reason": "Reviewed class policy",
  "minimumNoticeHours": 24,
  "creditsEnabled": true,
  "creditQuantity": 1,
  "creditLifetimeDays": 30,
  "eligibleAbsenceStatuses": ["ABSENT", "EXCUSED"]
}
```

`expectedLatestVersionId` is explicitly NULL for the first transition and the latest timeline ID thereafter. INHERIT accepts only command metadata, effectiveFrom and predecessor expectation; rule fields are rejected. Commands return `{ version, duplicate }`.

Effective reads expose `classGroupId`, `asOf`, `selectionBasis: NOTICE_RECORDED_AT`, `preview: true`, `source: ORGANIZATION | CLASS_GROUP | UNCONFIGURED`, `selectionMode`, `groupSelectionVersionId` and tagged `resolvedPolicy`. No default is created on GET. Unknown/cross-tenant groups/sessions return 404; invalid DTOs 400; conflicts 409; an undeployed/disabled foundation returns an explicit 503 gate.

Absence and credit detail responses preserve organization fields on old rows and add `classGroupPolicyVersion`/`resolvedPolicy`. Group-scoped credit detail normalizes its exact source absence into `absenceRequest`. Existing clients that dereference mandatory `policyVersion` must be updated in 7D.1C before override commands are enabled.

## Resolution, clock and historical behavior

A new absence samples the database clock **after the organization lock**, using millisecond precision explicitly compatible with JavaScript Date and persisted notice evidence. New group-boundary DTOs reject sub-millisecond inputs instead of silently rounding them. Every command requires an explicit offset/UTC timestamp. Effective comparisons are `[from,to)` in UTC, with offset-equivalent inputs resolving identically. There is no new independent recurrence/timezone calculation.

At the recorded notice instant, an active OVERRIDE wins. An INHERIT selector or absent group configuration uses the effective organization default. Multiple matches reject; missing preview configuration is UNCONFIGURED. The existing explicit absence command may still bootstrap an initial disabled organization default when no default has ever existed; GET never does.

Absence creation persists exact canonical scope/FK and full resolution evidence. Retry retains the original association. Review and credit eligibility/issuance load that recorded policy directly, never the latest hierarchy. Organization changes affect inheriting groups only. Return-to-inheritance changes only notices recorded on/after its boundary.

Sessions show nonbinding policy previews at the query instant, not a new session policy snapshot. Rescheduling does not rebind historical notices. No old absence, policy, credit, expiry or ledger values are changed. Existing independent audited attendance/review/withdrawal actions retain their established behavior.

## Concurrency and security

Policy commands lock organization, then group advisory/row; existing absence/issuance paths already share the organization serialization point before selection. Predecessor closure, successor creation and policy event insertion are atomic. An induced event insertion failure proved predecessor closure rolls back.

Same-key same-fingerprint retries return the original committed version; changed commands reject. Fingerprints include organization/group, mode, normalized boundary, complete sorted rules, reason and expected predecessor. Concurrent distinct commands sharing a stale predecessor yield one success and one conflict. Multiple future versions append after the latest pending boundary; insertion between versions/edit/delete of pending versions is not implemented.

New mutations reuse `DevelopmentBookingAdminGuard`: explicit development/test mode, `MAKE_UP_BOOKING_ADMIN_ENABLED=true` and loopback request. They additionally require `GROUP_CREDIT_POLICY_WRITES_ENABLED=true`, which defaults off. The latter is a cutover guard, not authentication. No client actor/organization field is accepted; local actor remains NULL. Public authentication/RBAC remains absent and production mutations remain blocked.

## Isolation and migration rehearsal

Evidence root: `/tmp/activityos-7d1b-20261113T063435Z` (retained local temporary artifacts; not committed).

- New original-consistent read-only custom dump: `original-read-only.dump`, SHA-256 `09c28a67c55b6a282cc4f64d4c8b0559877a919182ad9cc9a5e115f`.
- Primary new clone: `activityos_7d1b_clone_20261113t063435z` (PostgreSQL 17.11).
- Clean deployment rehearsal: `activityos_7d1b_rehearsal_11130634`, restored from the captured original dump and verified before deployment.
- Rehearsal `prisma migrate deploy` applied exactly this one new migration, preserving every existing migration-history row and adding one successful row. Prisma status then reported up to date (19 successful migrations there).
- Untouched restore comparison database: `activityos_7d1b_baseline_11130634`.
- Separate regression databases use existing suites' required isolated name prefixes; names/logs are retained in the evidence root. Legacy-credit fixtures were created before applying the credit migration on a new clone of a retained pre-credit test database, not by disabling immutable audit protections.
- Dependency installation, Prisma generation, compilation and testing ran in `/tmp/activityos-7d1b-20261113T063435Z/workspace`. No generation/build ran against the original runtime's dependency/client files.

The clean empty-install historical occurrence-identity replay limitation is unchanged. Successful existing-database clone upgrade does not establish clean-install replay support.

## Verification results

| Check | Final result |
| --- | --- |
| Prisma format/validation | Passed in isolated workspace; formatted schema copied to repository |
| Prisma client generation | Passed, Prisma 6.19.3, isolated dependencies only |
| API unit tests | 21 suites, 172 tests passed |
| New PostgreSQL hierarchy integration | 21 passed |
| Existing absence integration | 24 passed |
| Existing credit issuance integration | 29 passed |
| Existing credit lifecycle integration | 20 passed |
| Existing booking API integration | 36 passed |
| Existing cancellation integration | 34 passed |
| Existing make-up attendance integration | 27 passed |
| Total isolated PostgreSQL integration | 191 passed, 0 final failures |
| Web unit regression | 17 files, 179 tests passed |
| API lint/TypeScript and production build | Passed in isolated workspace |
| Web lint | Passed |
| Original API health | HTTP 200; no restart |
| Git diff whitespace checks | Passed |

Initial test setup issues were resolved transparently: a new unit test lacked its independent reflect-metadata import; a restored legacy fixture did not cover the suite's synthetic notice date. Final reruns passed without weakening assertions. Expected induced ledger/RESTORE/CONSUME failure logs are rollback test evidence, not outstanding application failures.

No browser acceptance or web production build was run for this backend-only milestone. The web tests use mocks and do not establish the forthcoming group-policy UI contract.

## Historical and original-environment preservation

All 26 captured application datasets matched by complete primary-key inventory and every pre-existing column before/after the isolated clean migration and again on the original. Original `_prisma_migrations` rows also matched exactly; all 18 successful checksums match repository files. The new migration remains pending on the original.

Canonicalization: a repeatable-read READ ONLY transaction uses UTC, ISO DateStyle and extra_float_digits=3; SQL `to_jsonb` includes every existing column and JSON null, arrays ordered by primary key; Python JSON serialization uses sorted object keys, UTF-8, ensure_ascii=False, compact comma/colon separators and one trailing newline. SHA-256 is computed per dataset. New nullable columns are excluded only for the isolated post-migration pre-existing-column comparison. Snapshot/query/manifests are retained in the evidence root.

| Dataset | Before/after count | Matching SHA-256 |
| --- | ---: | --- |
| `absence_make_up_events` | 6 / 6 | `7105062dfc988c4bed0ade1b4be15d7ac6ce9c6bd17ce578879cc9d0d982591b` |
| `absence_requests` | 3 / 3 | `24c7ce06660538397700d07de0579a6d87c9edb76f1e9a0ee34571bd81c0c325` |
| `attendance_events` | 50 / 50 | `88a68c44d9b605b876221ed1f53a2a0b43cd684ea74009bab00b9fa3c446a6e5` |
| `attendance_records` | 31 / 31 | `ddc232c44b5234a8b21e7b165069bd333b0d8c9b911134fc02d80bf729ff951a` |
| `attendance_sheets` | 10 / 10 | `a3b6c3df72f0e9235e672aff1c7b4750d42938ffae99d970523845524d6a3862` |
| `class_group_instructor_assignments` | 7 / 7 | `1ebfdb8175e401af97c206f8201c19eb006481155d21329fb0acfec179f04c9e` |
| `class_group_make_up_compatibilities` | 3 / 3 | `5da474b10f16b7b561d65395b667e70bed023eef34dfc078f19f51a21a11d9c5` |
| `class_groups` | 6 / 6 | `0849a160103f9e4581204884503dbbf834821c7161b24f3b1b86615c66236419` |
| `class_session_history` | 36 / 36 | `0d40ee9f605b0aa3d2907e05d8c34ce8cfebb562936d513fa0b9ac578c24a815` |
| `class_sessions` | 32 / 32 | `a3ce42f4bfd0c6dd78cecad34c820f9b39bbdd61b78e5ba569482f68c557b0ee` |
| `credit_transactions` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `enrollments` | 42 / 42 | `aa5e9794b903ec8afbf98e23cf70684b094db3f407525ec3d7bd2c7565965547` |
| `instructors` | 6 / 6 | `3604bc77c77cc1c527aedfb63bf0689909001a41101a1dc3d07a93d242490ba1` |
| `legacy_credit_policy_approvals` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_events` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_attendance_records` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_booking_events` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_bookings` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `make_up_credits` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `organization_make_up_policy_versions` | 1 / 1 | `1e014ccaabf3956481b9c83540c5ac2e27f2c524988944ddcd42a52a0c863cff` |
| `organization_timezone_versions` | 1 / 1 | `77b510f84fb6bddf89a33807396dac8f27e14a6d600e3f90302855e25748f467` |
| `organizations` | 1 / 1 | `adb252335d187fa2a2c76a146fa818d6b9e964e5cb5b4fdd724789364d0280e3` |
| `recurring_schedule_pauses` | 0 / 0 | `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` |
| `recurring_schedule_versions` | 6 / 6 | `7c1f0c0513f99454fa80e04b9544314a7dedf8262c1577c782bba338eef849d9` |
| `recurring_schedules` | 6 / 6 | `7cd90b8f7c7a29426031d3214d976bc24a64bc2ab6fef2293c1e1ef946db4ec6` |
| `students` | 27 / 27 | `a85c5c9b9acb96b0e37d2b1f39a62d56f3e1803f592cb550d1a4ba2dad595210` |

Schema comparison against the untouched restored dump found exactly one serialization-only difference: `absence_policy_notice_check` rendered `((A AND B) AND C)` on the original and `(A AND B AND C)` after restore, with the same three predicates and validated status. This was explicitly compared and recorded in `schema-restore-normalization.json`; all other columns, constraints, indexes, functions, enum values and trigger definitions/states matched. No schema repair occurred.

All 42 original protection triggers remain enabled. All 127 captured original generated-client files match their pre-task SHA-256 hashes. The original API remained served and its watcher PID 12355 remained paused (`T`). No original runtime restart, watcher resume, client replacement, migration, record write, compatibility provisioning or backup alteration was performed. All newly created isolated databases and their synthetic/audit fixtures are retained; no existing database or recovery archive was deleted or overwritten.

## Remaining limitations and next step

- Stage 7D.1C must implement dual-scope historical displays and policy controls before setting the override-write flag in an original environment.
- Original deployment requires separate explicit migration, backup/recovery and runtime/client cutover approval. Do not run root client generation against the live runtime casually; the isolated generated client was intentional.
- This is local pilot authorization only; no authenticated administrator identity or public RBAC was added.
- Future pending versions cannot be inserted/replaced/cancelled in this milestone. Append a later transition; do not rewrite immutable payloads.
- Original schema migrations remain unapplied by this task; running API continues Stage 7C behavior. No UI functionality is claimed for new routes until later cutover.
- Regressions were targeted to absence/credit/booking/cancellation/attendance plus full unit suites, not every historical PostgreSQL suite or browser suite.

Ready for Stage 7D.1C development. No Stage 7D.1C implementation, original deployment, Git staging, commit or push was performed.
