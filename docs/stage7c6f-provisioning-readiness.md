# Stage 7C.6F — Provisioning readiness

Documentation/read-only preview only. No provisioning, migration, deployment or
runtime changes authorized or executed.

## Current approval status

[Approval record](stage7c6e-administrator-approval-record.md) now preserves the Stage
7C.6E evidence state and appends the current Stage 7C.6F confirmation: administrator
approval of 3 same-group ALLOW / 33 DENY, no additional age/skill restrictions beyond
existing enrollment eligibility, and authority to approve, **as reported through the
ChatGPT conversation**. Identity/authority are not independently verified.

Administrator name and approval timestamp/timezone remain **PENDING**; none is
independently available. No signature, original transcript, permalink or approval
date was invented. The current restrictions state is explicitly “none additional,
as reported,” not “unspecified” and not a new age/skill validation capability.

Policy artifact: `docs/stage7c6c-compatibility-proposal.json`;
SHA-256 `33077667a80c1237f233b8cf4e6b72353ef20b2c03a6fbfd38e7f8abfb9f9adc`. Decision content matches the report; no administrator
signature or checksum attestation is claimed. All six group identities define the
same unchanged 36-direction matrix; remaining 33 directions remain DENY.

## Exact three directions and read-only preview

Organization: **Demo Dance Academy**, `e0fbc43b-b467-4927-9b94-eaf4f8150195`.
Target: **PostgreSQL 17.11, activityos.public**.

| Class group | Source ID → destination ID | Current preview |
|---|---|---|
| Bharatanatyam · Intermediate | `1c77a299-967f-4173-9876-4e2248135840` → `1c77a299-967f-4173-9876-4e2248135840` | INSERT_DIRECTION, not executed |
| Contemporary Dance | `78e76b7d-5f84-41f6-9f87-a1404eb577a3` → `78e76b7d-5f84-41f6-9f87-a1404eb577a3` | INSERT_DIRECTION, not executed |
| Bharatanatyam · Beginners | `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` → `815f0900-9075-4e87-b1cf-e23bc1ac0ef6` | INSERT_DIRECTION, not executed |

The three directions match the existing C6E plan exactly, with no new pair. Each
source/destination is ACTIVE and tenant-scoped. Current compatibility table is absent
because its approved migration is still pending; there are no existing rows to alter.

Revalidation command actually executed, **read-only**:

```sh
node scripts/stage7c-compatibility-plan.mjs docs/stage7c6f-provisioning-dry-run-input.json
```

Exit **0**. Input/output are retained as reviewable artifacts:

| Artifact | SHA-256 |
|---|---|
| [F input](stage7c6f-provisioning-dry-run-input.json) | `eefe32382eaeb839f87349d06cdc2ca2c81c64960171831955eb740bd82abd5c` |
| [F result](stage7c6f-provisioning-dry-run.json) | `b41daa387e58a50cdd3d65b2b3e12f2890537e6fa5a775f95b5a265be4651fc7` |

The input records the new reported approval/restriction status but sets
executionAllowed=false and mappingsAuthorized=0. The planner has no write/apply mode
and its transaction is READ ONLY. It returns dryRun=true, migrationRequired=true and
administratorApprovalRequired=true. That last generic field is the planner's
unchanged reminder that it does not confer approval; it does not independently
validate the new conversation report. mappingDecisionsRequired=false merely means
three explicit pairs were supplied. No insert/update/delete was executed.

## Other 33 directions: default DENY

Unchanged service code selects eligible sessions only through an enabled tenant-scoped
source→destination compatibility; confirmation rejects a missing enabled pair with
INCOMPATIBLE_CLASS. C1's prepare_make_up_booking trigger requires the same exact enabled
pair and rejects an absent/disabled/mismatched one. There is no implicit reverse,
same-group or allow-all default. After authorized schema deployment and provisioning,
only these three enabled rows should exist; all 30 cross-group and excluded three
same-group directions stay absent/disabled. Before schema deployment the foundation
is unavailable; do not call missing schema a configured permission.

This is verified by the inspected service/trigger source and retained isolated
regressions. No write-based default-DENY probe was made against the original.

## Final readiness and remaining authorization

| Gate | Conclusion |
|---|---|
| Policy confirmation | RECORDED AS REPORTED: 3 ALLOW / 33 DENY |
| No-additional-age/skill confirmation | RECORDED AS REPORTED, beyond existing enrollment eligibility |
| Independent identity/authority verification | NOT PERFORMED; administrator name/time pending |
| Three-direction dry-run | PASS, read-only; exact IDs/tenant/ACTIVE status match |
| Executable provisioning now | **NO-GO**: schema absent, no reviewed write executor or execution authorization |
| Original migrations/runtime/deployment | **NOT AUTHORIZED by this stage** |
| Public production | **NO-GO**: existing authentication/RBAC, privilege and development-security limitations remain |

The policy/restriction evidence has advanced from unspecified to explicitly reported
confirmation. Missing independent verification is disclosed, not fabricated. Before
execution, the approving project owner must explicitly accept reliance on that reported
confirmation for this controlled local scope, or supply independent evidence first.
No additional identity-verification requirement is silently imposed by this report.

**Exact remaining execution approval scope:**

- Authorize original provisioning only for organization
  `e0fbc43b-b467-4927-9b94-eaf4f8150195`, database activityos.public, and the exact three A→A
  pairs listed above, with 33 other directions kept denied.
- Name the reviewed input/hash and organization-first, sorted-group/pair locking
  transaction, approved expected prior rows, bounded timeouts, all-or-nothing assertions
  and audit/reversal plan. Reconfirm current IDs/status and no unexpected enabled pair.
- State that the conversation-reported policy/authority and no-additional-age/skill
  confirmation are accepted for this local pilot, without claiming independent identity
  verification, or require the missing evidence before writing.
- Require schema/migration/client readiness and a fresh unchanged recovery baseline.
  The three pending Stage 7C migrations and any original runtime/client cutover need
  **separate explicit authorization**; this documentation request does not supply it.
- Approve implementing/reviewing a narrow executor if needed. The existing script is
  a preview only. No general administration API, broad allow-all or destructive upsert.

From the expected empty post-migration table: three inserts, zero updates/deletes;
repeat of identical authorized desired state: three NOOPs. Any unexpected prior state
requires STOP and revised review, not silent mutation. Verify exactly three enabled
allowed pairs, zero enabled denied pairs, other tenant rows unchanged and protected
session/enrollment/attendance/ledger values preserved. Keep exact IDs/timestamps and
execution approval as audit evidence. Reversal requires separate expected-state
approval to disable only inserted IDs or restore prior enabled states; never delete
mapping history or silently change existing bookings/credits.

The existing C6E verification SQL and transaction/reversal plan remain the technical
reference; its old pending-restriction metadata is a historical snapshot superseded
by the F record/input for reporting, not overwritten as if it had been verified then.

## Source impact and preservation

- Only the E approval Markdown is appended; earlier bytes retained exactly.
- New artifacts: this report, F dry-run input and F dry-run output.
- E approval record SHA before: `66adb6fad7407eb3bd1b284f549ba92bfa77165e20e1f1133812779ca1e834c1`.
- E approval record SHA after: `ccfa635e5d3bbb98eeeb9919b4d92dedfe684596c9902dec9386b93bea4f8fc5`.
- The prior E manifest delta retains its historical hash; review this replacement
  record hash and the three new F artifacts in a new explicit manifest update.
  Do not silently modify either old delta or the frozen 294-file candidate.
- Administrator decisions do not authorize Git staging/commit/push or deployment.
- Original database queries/preview are READ ONLY. No backups, application source,
  migrations, old plan JSON, original Prisma client, API or watcher were changed.

External preview/closure evidence: `/tmp/activityos-c6f-evidence-20261112T072701Z`. Documentation timestamps identify this
technical session, not an administrator approval timestamp. No original writes,
provisioning, migrations, restarts, watcher resume, backup changes, Git staging/commit/push
or deployment occurred. STOP after documenting readiness.
