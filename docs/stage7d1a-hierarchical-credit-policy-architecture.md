# Stage 7D.1A — Hierarchical Absence and Credit Policy Design

Status: architecture proposal; implementation and migration require separate approval.

## 1. Recommendation

Keep organization defaults in `OrganizationMakeUpPolicyVersion`. Add a separate, effective-dated `ClassGroupMakeUpPolicyVersion` timeline with explicit `OVERRIDE` and `INHERIT` modes. Overrides contain complete rules, not partial field overrides. An absent group timeline means inheritance. Returning to inheritance appends an `INHERIT` version; it never deletes an override.

Preserve the current policy-selection event: the server-recorded absence notice instant, not the session start. Resolve once when accepting an absence and retain the exact selected rule version. Sessions show a read-only, nonbinding preview of the policy that would apply if an absence were recorded now. Choosing session-start policy selection instead would be a separately approved business change, not a UI refactor.

The existing absence-to-credit foreign-key chain is organization-policy-specific. Supporting group rules requires extending that chain and the database credit-validation trigger, not just adding a policy picker. Enable overrides only after all readers, writers and triggers support both scopes.

## 2. Inspection evidence and current architecture

Repository inspected on branch `main`, HEAD `53ce38c142beffc99191a10cda0ff6fd0d3ee979`. Before this report, the working tree contained the untracked `docs/stage7c7-controlled-local-cutover-report.md`; it is preserved.

Primary files inspected:

- `prisma/schema.prisma`: Organization, ClassGroup, OrganizationMakeUpPolicyVersion, AbsenceRequest, MakeUpCredit, LegacyCreditPolicyApproval and ledger relationships.
- `prisma/migrations/20261109080000_absence_policy_foundation/migration.sql`: policy ranges, absence identity, scoped references and immutable source/history protections.
- `prisma/migrations/20261109110000_make_up_credit_foundation/migration.sql`: credit rule columns, legacy approval, credit source foreign keys and issuance trigger.
- `prisma/migrations/20261111010000_make_up_booking_foundation/migration.sql`: ledger/booking dependencies.
- `apps/api/src/absences/absence-policy.service.ts`, `absence-requests.service.ts`, `absence-occurrence.service.ts`, `absence-requests.controller.ts`, `dto/absence.dto.ts`.
- `apps/api/src/credits/credits.service.ts`, `credit-eligibility.service.ts`, `credit-lifecycle.ts`, `credits.controller.ts`, `credit.dto.ts`, `development-credit-admin.guard.ts`.
- `apps/api/src/bookings/make-up-bookings.service.ts`, `make-up-booking.domain.ts`, `booking-cancellation.service.ts`, `development-booking-admin.guard.ts`.
- Class-group services, occurrence resolver and organization controller under `apps/api/src/class-groups` and `apps/api/src/organization`.
- `apps/web/src/components/credit-policy-panel.tsx`, `absence-management.tsx`, `class-group-management.tsx`, `management-shell.tsx` and related credit UI components.
- Existing absence, credit issuance/lifecycle and booking integration tests under `apps/api/test`; absence/credit web tests and Playwright files.

These are source-code findings, not a new live database audit. No current database counts, runtime health or migration application status are asserted by this design task.

### Existing behavior

`AbsencePolicyService.current` selects `effectiveFrom <= recordedAt < effectiveTo`, with NULL end meaning infinity. If no policy has ever existed, the explicit absence-record command creates the initial default. GET does not create it. If policies exist but none covers the notice instant, the command rejects `NO_EFFECTIVE_POLICY`.

`append` accepts future instants, appends after the latest boundary, closes the open predecessor and creates a new version. Same-boundary identical requests return the existing row; conflicting payloads reject. Multiple future versions are possible only in increasing effective-time order. Insertion between pending versions and pending-version replacement are not supported.

The organization policy stores version, effective UTC instants, minimum notice, eligible attendance statuses, reserved JSON rules, creation provenance and nullable legacy credit configuration. New policies default to credits disabled; supported credit quantity is one and lifetime is 30 days, enforced as 720 elapsed hours. These are not general configurable amounts in Stage 7C.

`AbsenceRequestsService.create` records server notice time, resolves the occurrence and historical enrollment, selects the policy at that notice time, and persists `policyVersionId` and `noticeEvaluation`. Retry returns the original request and policy. Acknowledgement reuses that policy. Claimed notice time does not replace server notice time for the deadline.

`CreditEligibilityService.evaluate` loads the recorded policy, not the current default. It also requires acknowledged absence, qualifying submitted attendance, ended/noncancelled valid source session, exact historical enrollment, permitted notice or reasoned override, and no prior credit. Recording/acknowledging an absence does not automatically issue a credit. Issuance is an explicit command.

`CreditsService.issue` and the database `validate_make_up_credit` trigger independently enforce the frozen policy/source chain. Credit timestamps and expiry are database-derived. Existing expiry, balance and cancellation operate on issued credit/ledger state; cancellation may post RESTORE plus EXPIRE atomically against original expiry. FORFEIT does not debit a second time. Hierarchical policy changes must not change these semantics.

### Existing constraints and UI

Organization policy exclusion constraint `absence_policy_no_overlap` prevents overlapping UTC ranges. `absence_policy_immutable` permits only one NULL-to-value end-boundary closure; configuration is immutable and deletion/truncation is blocked. The current closure guard does not itself implement the full proposed service-level future-boundary protocol.

Absences have a mandatory organization policy FK. Credits reference both that policy and the exact absence through `absence_credit_source_key`, including organization, student, enrollment and class group. `protect_absence_request` makes original policy/notice/source evidence immutable while allowing specified audited state changes.

Policy administration already exists inside `/absences`, through the collapsed `CreditPolicyPanel`; it is absent on an individual absence detail page. Organization Settings is currently a `/#settings` navigation placeholder. There is no class-group policy model or Policies workspace section. Existing policy mutation endpoints are local administration, not authenticated production administration.

## 3. Selection semantics and hierarchy

### Binding event

For a new absence, capture one trusted `recordedAt` after acquiring the organization lock and use it for both persistence and selection. Retain notice-time semantics. Prefer a database command clock for new implementation, with microsecond-safe comparisons; do not backfill or rewrite old application-clock timestamps. Do not use transaction-start time captured before waiting for locks. Clients cannot supply this clock or the binding policy ID.

At instant T:

1. Validate organization/group/occurrence and historical enrollment as today.
2. Find the group's version covering T using `[from,to)`.
3. If exactly one `OVERRIDE` exists, use its full configuration.
4. If no group version or one `INHERIT` exists, select the organization's rule version covering T.
5. Missing required organization rule or ambiguous matches is an explicit error; never choose the newest row arbitrarily. Overlap is also prevented in PostgreSQL.
6. Persist selected scope, canonical rule FK and immutable resolution evidence with the absence and audit event atomically.
7. Later review, eligibility and issuance load that exact rule; they never resolve hierarchy again for the old absence.

Existing lazy default creation remains restricted to the explicit organization-scoped absence command, under lock, until separately replaced by organization onboarding. Preview GET returns `UNCONFIGURED` rather than inventing a persisted policy. A valid explicit override can resolve independently of an organization default; inheritance cannot.

Example: organization version A applies until 18:00Z; B begins at 18:00Z. Notices recorded at 17:59:59Z bind A and at 18:00:00Z bind B, even for the same future class. An explicit group override C continues to apply across that boundary. After an INHERIT transition at 19:00Z, new notices use B. An old absence bound to A or C stays bound there.

### Session and timezone presentation

Effective instants are `TIMESTAMPTZ(6)` and UTC half-open ranges. Require ISO timestamps with explicit offset; display organization-local date/time and IANA zone with the corresponding offset. Reject invalid dates and unresolved local DST inputs; never guess during a fall-back ambiguity. Changing the organization timezone changes presentation, not stored policy boundaries.

A future or historical session's read-only panel must say “Policy for an absence recorded now” with `asOf` and source. It must not imply that viewing or scheduling a session locks in a policy. Historical absence panels show the actual recorded policy separately. Optional session-start previews must be explicitly labeled simulations and never used to rebind an absence. Rescheduling does not select a replacement policy for an existing notice.

## 4. Proposed persistence model

### ClassGroupMakeUpPolicyVersion sketch

```prisma
// Proposed sketch, not an applied schema change.
enum ClassGroupPolicyMode {
  OVERRIDE
  INHERIT
}
model ClassGroupMakeUpPolicyVersion {
  id                      String @id @default(uuid()) @db.Uuid
  organizationId          String @db.Uuid
  classGroupId            String @db.Uuid
  version                 Int
  mode                    ClassGroupPolicyMode
  effectiveFrom           DateTime @db.Timestamptz(6)
  effectiveTo             DateTime? @db.Timestamptz(6)
  minimumNoticeHours      Int?
  eligibleAbsenceStatuses AttendanceStatus[]
  creditsEnabled          Boolean?
  creditQuantity          Int?
  creditLifetimeDays      Int?
  createdAt               DateTime @default(now()) @db.Timestamptz(6)
  createdByActorId         String? @db.Uuid
  commandKey              String @db.Uuid
  commandFingerprint      String
  // Full inverse relations to organization/group/absence/credit/event required.
  @@unique([id, organizationId, classGroupId])
  @@unique([organizationId, classGroupId, version])
  @@unique([organizationId, commandKey])
  @@index([organizationId, classGroupId, effectiveFrom])
  @@map("class_group_make_up_policy_versions")
}
```

Map columns to repository snake_case conventions in implementation. PostgreSQL arrays are not nullable here: INHERIT uses an empty statuses array; OVERRIDE requires a nonempty validated array. INHERIT contains no copied credit/notice configuration. Reserved unsupported future rules are not exposed as arbitrary policy inputs.

Required SQL protections:

- FK organization and composite `(class_group_id, organization_id)` to ClassGroup `(id, organization_id)`, RESTRICT deletion.
- Unique candidate key `(id, organization_id, class_group_id)` for resolved rule references.
- CHECK positive version and `effective_to IS NULL OR effective_to > effective_from`.
- GiST exclusion `(organization_id WITH =, class_group_id WITH =, tstzrange(effective_from,effective_to,'[)') WITH &&)` using existing `btree_gist` capability; verify extension/migration baseline before implementation.
- OVERRIDE CHECK: notice 0–8760, credits boolean not NULL, quantity exactly 1, lifetime exactly 30, statuses unique/non-null subset ABSENT/EXCUSED with cardinality 1–2.
- INHERIT CHECK: scalar rule columns all NULL and statuses empty. Use explicit `IS NOT NULL` predicates so SQL CHECK's UNKNOWN behavior cannot admit incomplete overrides.
- Immutable scope/configuration/provenance; only transactional closure of an open interval is permitted. Validate closure cannot invalidate an already bound absence. No UPDATE/DELETE/TRUNCATE of policy audit events.
- New append-only group policy events record creation/return-to-inheritance, prior/new IDs, command key, reason, trusted timestamp and server actor (NULL for current local administrator). Same-organization/group composite references for every event. Do not fabricate an authenticated actor.

No new group rows are needed for current groups: absence of configuration means inheritance, including for groups created later. No inferred historical effective dates or technical backfill policy versions.

### Extending absence and credit references

Recommend a discriminated reference while preserving all old values:

1. Add nullable `classGroupPolicyVersionId` to AbsenceRequest and MakeUpCredit.
2. Allow existing `policyVersionId` to be NULL **only for new group-override records**. Existing organization-policy IDs stay untouched.
3. CHECK exactly one rule reference is populated: `(policy_version_id IS NOT NULL) <> (class_group_policy_version_id IS NOT NULL)` on both tables.
4. Keep existing organization-policy FKs and candidate keys. Add group-policy composite FK `(class_group_policy_version_id, organization_id, class_group_id)`.
5. Add absence candidate key `(id, organization_id, student_id, class_group_policy_version_id, enrollment_id, class_group_id)` and corresponding credit-to-absence FK. This mirrors the existing organization-policy chain.
6. MATCH SIMPLE deliberately skips the inactive NULL branch; XOR checks and the active branch's complete composite FK are essential. Independent FKs without the credit-to-absence policy key would permit a credit to select a different policy.
7. Group override insert validation requires `mode=OVERRIDE`, correct group and notice instant inside the effective interval. INHERIT rows are selectors, never credit rule references. Group credits cannot reference legacy organization approvals.
8. Preserve existing absence immutability trigger behavior for the added fields. Update credit validation to compare nullable references with `IS DISTINCT FROM`, resolve one branch, and keep every current attendance/enrollment/source/notice/expiry guard.

Immutable resolution evidence should include rule scope/ID/revision, selectedAt, selection basis `NOTICE_RECORDED_AT`, full applied rule values, group ID, and INHERIT selector ID when present. Canonical rule identity is FK-enforced; selector provenance in JSON is supplementary evidence, not a substitute FK for the applied rule. New append-only policy events retain the inheritance transition history.

This is an expand-and-cutover design, **not a claim of strictly additive constraints**: dropping NOT NULL on the old FK columns is necessary in this option. Existing row values do not change. Stage 7D.1B must explicitly review and approve that relaxation plus compensating checks.

Alternative: extend the existing organization table with scope/group fields. This keeps the old FK non-null, but requires revising organization-wide version uniqueness/exclusion, every default/history query and table semantics. It risks leaking overrides into organization history/default selection. Separate models have clearer ownership and smaller default-query impact. Do not create fake organization policy snapshots for overrides. A common policy supertype is possible but adds more migration and reference backfill complexity than this milestone needs.

## 5. Proposed API contracts

Existing routes remain available under `/api/v1`:

- GET/POST `/organization/credit-policy-versions` and POST `/:id/legacy-approval`.
- GET/POST `/organization/absence-policy-versions` currently share the organization policy service; retain aliases or deprecate deliberately, never let them implement different resolution rules.
- Existing absence, eligibility and issuance operations keep historical semantics.

Proposed additions:

| Method/path | Purpose |
| --- | --- |
| GET `/organization/credit-policy` | Current default and bounded upcoming summary; read-only |
| GET `/class-groups/:id/credit-policy` | Effective hierarchy result at trusted now; optional validated `asOf` for explicitly labeled preview |
| GET `/class-groups/:id/credit-policy-versions?page=1&pageSize=25` | Group timeline/history, including INHERIT transitions |
| POST `/class-groups/:id/credit-policy-versions` | Full future-effective OVERRIDE |
| POST `/class-groups/:id/credit-policy-inheritance` | Future-effective INHERIT transition |
| GET `/class-sessions/:id/credit-policy` | Read-only group preview, session identity and selection explanation |

OVERRIDE body: `effectiveFrom`, complete supported rules, `reason`, `idempotencyKey`, `expectedLatestVersionId` (nullable for first transition). INHERIT body: same command metadata without rules. IDs/organization/actor supplied by trusted context, not client selection. History page sizes 10/25/50 with deterministic effectiveFrom/id sorting.

Effective response envelope example:

```json
{
  "data": {
    "classGroupId": "<group-id>",
    "asOf": "2026-12-01T18:00:00.000Z",
    "selectionBasis": "NOTICE_RECORDED_AT",
    "preview": true,
    "source": "ORGANIZATION",
    "selectionMode": "INHERIT",
    "groupSelectionVersionId": null,
    "resolvedPolicy": {
      "scope": "ORGANIZATION",
      "id": "<organization-policy-id>",
      "version": 2,
      "minimumNoticeHours": 24,
      "creditsEnabled": true,
      "creditQuantity": 1,
      "creditLifetimeDays": 30,
      "eligibleAbsenceStatuses": ["ABSENT", "EXCUSED"]
    }
  }
}
```

Expose pending boundaries separately; never treat the latest future row as current. Return 400 for invalid payload, 404 for unknown/cross-tenant group/session, 409 for stale predecessor, overlap, idempotency conflict or missing effective rules; stable codes and helpful messages. No automatic fallback from an invalid override to organization rules.

Old organization-only rows retain their response association. Add a tagged `resolvedPolicy` contract for new readers. Existing web code dereferences `detail.policyVersion.version`; it must be updated before any group-scoped absence can exist. Keep legacy fields for old rows but do not fabricate organization references for new rows. This is an explicit mixed-client compatibility boundary, not universal backward compatibility.

## 6. Concurrency, immutability and security

Use existing write order: organization row first; then required student row; sorted group advisory/row locks; sessions; absence; attendance/credit locks as existing operations require. Policy commands need organization then group only and must not acquire student/session locks afterward. Absence selection and org/group policy append share the organization serialization point. Acquire locks before sampling notice time or checking latest version. Close predecessor, insert successor and append event in one transaction; failure rolls everything back.

Retain append-after-latest semantics for both scopes. Multiple pending versions are supported sequentially. Reject insertion between them, editing/deleting a pending version, or an end before start. An initial future override leaves the earlier period inherited. Return-to-inheritance is a later version, not removal. No background activation or compatibility-mirror writes are required.

Idempotency fingerprint includes normalized UTC boundary, target group, operation, complete canonical rules and reason. Persist command key/fingerprint with the committed transition. Same key/same command returns the original result before stale-version checks; changed payload rejects. Organization row locking serializes concurrent distinct keys; expected predecessor prevents accidental second append from a stale UI. Database exclusions remain the final overlap defense. Bound lock timeouts and map conflicts; do not silently retry changed business commands.

Existing policies' rule payloads and old absence references never change. Closing an open policy interval is the sole permitted structural history update. New closure guards should reject intervals that would exclude an already attached notice. Later policy changes alone must not change an old absence's eligibility or credit decisions. Attendance submission, audited notice overrides, withdrawal and explicit legacy approvals are existing independent business actions that can affect eligibility; do not promise to freeze those workflows.

Current `DevelopmentCreditAdminGuard` only blocks production mutations; it is not identity verification or RBAC. Keep local-only pilot restrictions and trusted organization context; do not accept actor IDs. For new policy administration prefer the stricter explicitly enabled loopback development boundary already demonstrated by booking administration, with regression review for existing local callers. Public availability remains blocked until authenticated organization membership, administrator authorization and audit identity exist. UI hiding is not authorization. Tenant composite FKs complement mandatory scoped queries.

## 7. UI integration

- Add a genuine Organization Settings route with an Absence & Make-up Credit Policy section. Reuse/extract `CreditPolicyPanel` and shared validation rather than duplicate forms. Keep existing `/absences` entry link during transition.
- Show effective default, pending changes and paginated history. Future form exposes credit enablement and notice hours; quantity/lifetime remain clearly fixed. Explicit success only after transaction commits.
- Add a compact Class Group workspace Policies section: source badge, effective rules, upcoming transitions, history, Create override and Return to organization default. Display complete override and confirmation that later organization changes do not affect it.
- On session details show read-only preview with selection-time explanation and link to group settings. No session override controls and no writes on opening a panel.
- Historical absence and credit details show the applied scope/version/rules, not current preview. Do not offer “apply new policy” to Maya's historical absence. Test enabled policies with newly recorded eligible synthetic absences instead.
- Provide loading, empty/unconfigured, validation, stale-data and authorization states; preserve existing navigation, calendar actions and paginated selectors.

## 8. Migration and rollout strategy

Stage 7D.1B should first implement the dual-scope foundation and resolver with override writes disabled. Before any original deployment, capture fresh reproducible IDs/full-row hashes, schema/migration/trigger inventories and verified restorable backup. Use current live counts, not old historical totals. Include all current policies, absences, credits, transactions, bookings and attendance as protected datasets.

An additive new migration creates group timeline/events, nullable references, candidate indexes, new constraints and updated supporting trigger functions. No historical migration edits. Existing row IDs/values and organization-policy associations remain identical. No attendance, session, enrollment, credit or policy-rule backfill. New absence/credit columns are NULL on old rows. Validate constraints against a fresh isolated clone before applying anywhere original.

Deploy compatible generated client/services/UI before enabling new group records; verify all policy consumers and raw SQL functions. Feature flag remains off until preservation and historical regression checks pass. Do not silently replace a running pinned Prisma client or restart pilot runtimes as part of architecture work.

After new scoped absences exist, old binaries expecting mandatory organization policy IDs cannot safely resume. Recovery should prefer disabling new override commands and rolling forward with dual-scope readers. Do not drop new tables/columns, reassign policy references or delete audit history. Backup restoration requires a separately authorized write-free window and explicit accounting for loss of post-backup writes.

Historical empty-install migration replay has a separately documented occurrence-identity backfill limitation. This design does not repair or conceal it. Test both clone upgrade and clean-install feasibility; report replay blockers separately instead of modifying applied migrations.

## 9. Isolated verification plan

Do not run write tests against `activityos` or retained recovery databases. Use a newly named isolated PostgreSQL 17 database, verify identity before fixture setup, and preserve audit triggers.

- Unit: inheritance with no group rows; full override independent of changed default; INHERIT transition; exact half-open boundary; missing and ambiguous rules; deterministic source metadata; unsupported field combinations.
- Time: notice before/at/after transition; session date different from recording date; historical/future preview labels; explicit offset/DST ambiguity; timezone change leaves UTC selection unchanged; lock-wait command samples clock afterward.
- Lifecycle: multiple ordered pending versions; reject insertion between pending rows; stale predecessor; concurrent override/inheritance/default commands; same-key replay/different-payload rejection; induced failure after predecessor closure rolls back all writes/events.
- Database: cross-tenant/group FK rejection, overlap exclusion, XOR reference checks, NULL-branch FK behavior, mismatched credit/absence policy rejection, INHERIT-as-rule rejection, malformed arrays, forbidden payload updates/deletes/truncates and closure that invalidates a bound notice.
- Historical: old organization policies, legacy NULL configurations and explicit legacy approvals still work; old absences retain exact values/snapshots; disabled historical policies stay disabled after enabling a new default; no automatic issuance.
- Credits/bookings: original expiry stays 720 hours; ISSUE/CONSUME/RESTORE/FORFEIT/EXPIRE/REVOKE and all balance readers agree; cancellation at expiry remains atomic; compatibility directions, capacity, roster eligibility and attendance submission unchanged.
- Read-only: all new GETs and Settings/group/session navigation leave full table hashes unchanged; no lazy policy creation, mirror synchronization or session materialization.
- UI: inherited/override badges, current versus pending history, explicit future boundaries, return confirmation, errors, no session policy editor, historical applied-policy display, local/production guards and old entry links.
- Run existing absence/credit/booking suites plus focused new tests, Prisma validation/client generation, API/web types/lint/build and diff checks during implementation. Existing tests inspected already cover frozen evaluations, overlap rejection, tenant FKs, no GET bootstrap, credit issuance idempotency and expiry precision; they do not prove the new hierarchy.

No tests were executed for this documentation-only task; inspected tests are evidence of current coverage, not new passing results.

## 10. Risks, approvals and implementation order

Decisions proposed for approval:

1. Notice-recording instant remains authoritative. If “sessions automatically use policy” means session-start selection, stop and approve a different business cutover first.
2. Full overrides, not partial merging; absent configuration and explicit INHERIT both inherit.
3. Future-tail append only; pending-version correction/cancellation is deferred rather than implemented through deletion.
4. Dual policy FK branches require reviewed NOT NULL relaxation and coordinated client/trigger cutover. This is the principal migration risk.
5. Keep fixed one-credit/720-hour rules and reserved future rules unsupported. New hierarchy must not expand cancellation/compatibility policy scope.
6. Public administrator identity/RBAC is still missing; local pilot design does not establish public production readiness.

Recommended sequence:

- **7D.1B foundation/API:** finalize these decisions; implement migration, constraints, audit events, shared typed PolicyResolver, dual-scope historical readers/issuance trigger and guarded APIs. Preserve legacy endpoint aliases; prove clone upgrade and isolated regressions with override writes disabled by default. Obtain separate original migration/runtime authorization.
- **7D.1C UI:** reuse policy forms in Settings, add group Policies/history/return workflow and session read-only preview; update all historical policy displays to tagged results. Prove browser behavior on isolated data, then explicitly authorize feature enablement.

GO for separately approved implementation planning using this design. NO-GO for enabling group overrides on the current organization-only reference chain or public deployment without the missing authorization boundary. No original deployment is authorized by this report.

## 11. Preservation statement

Only this requested architecture document was created. No application source, Prisma schema, migration, existing incident report, database record, runtime, watcher, backup, Git index or commit was modified. No database connection, migration, write-based test, restart, staging, commit, push or deployment was performed.
