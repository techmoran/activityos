# Azure UAT validation — December 13, 2026

**Result: local release checks pass; cloud activation is pending.** No Azure application/database resource exists. No deployment, Git staging/commit/push, local service restart, local package reinstall or accepted database mutation was performed.

## Executed checks

| Check | Result |
| --- | --- |
| Patched dependency audit, high/critical gate | Exit 0; 0 high, 0 critical, 6 moderate |
| API regression suite | 225 passed |
| Frontend regression suite, Vitest 4.1.12 | 373 passed after public-notice changes |
| Shared student-validation suite | 35 passed |
| Disposable PostgreSQL HTTP matrix | 107 passed across identity, setup/staff, parent, families and notifications |
| Environment, deployment and infrastructure tests | 22 passed, including owner-only approval cases |
| **Total tests** | **762 passed** |
| API TypeScript check / Nest production build | Exit 0 |
| Web production build, including TypeScript | Exit 0 |
| All four Bicep templates | Exit 0, no compile errors |
| Checkov 3.4.14 | Exit 0; 58 passed, 0 failed, 3 documented ACR Basic exceptions |
| Actionlint | Exit 0 |
| Gitleaks history and new deployment files | Exit 0; no leaks; two exact synthetic fixture/path exceptions |
| Both local ARM64 release-image Trivy scans | Exit 0; 0 high/critical, no ignore-unfixed bypass |
| Frozen-lockfile install / Prisma generation | Successful inside disposable Docker build stages only |
| Fresh PostgreSQL 17 migration matrix | All 38 migrations applied to disposable databases |
| Separate nonsuperuser migration rehearsal | All 38 applied after administrator precreated btree_gist |
| API/web quarter-vCPU, 512MiB smoke | HTTP 200; 30 read-only requests each, concurrency 5; no OOM |
| Smoke memory | API 103MiB; web 151MiB |
| Git whitespace / original HEAD / index | Clean whitespace; HEAD 143a28a unchanged; index empty |
| Existing localhost 3000/4000 services | HTTP 200; original API PID 85228 unchanged |
| Azure inventory | Zero running/provisioned resources |

The initial frontend test run inherited the container's build-time API URL and failed six mocked-URL assertions. Re-running with the suite's expected localhost URL passed all 367 tests; mocked fetches did not contact the local API. A Vitest mock callback type incompatibility was fixed in the existing lookup-select test helper. No application behavior was changed.

## Isolation and preservation

Mutating migrations/fixtures ran only on the owned `activityos-azure-resume-pg` disposable database container. Container build clients are Linux-isolated; no accepted Prisma client was generated. Original source application logic, local configuration/credentials and service flags are untouched. Package manifests/lockfile and one test helper are updated for security remediation, plus new infrastructure/pipeline files and ignore rules.

Against yesterday's 81-table baseline, 79 table-value digests remain identical. Two tables advanced while the existing local application kept running: BillingSettings and recurring_schedules. A read-only projection proves BillingSettings differs only by lastGeneratedOn advancing from December 12 to December 13. Six recurring schedule rows have midnight-Pacific updates and a new generation horizon, consistent with the existing rolling worker; the prior full row values were not retained, so exact field-only attribution is unverified. No attendance, credit, student or booking table changed. Do not describe this as an 81/81 unchanged comparison or silently revert these worker updates.

Temporary evidence is under `/tmp/activityos-pilot-readiness/resume-*`; it contains detailed test/scan logs. This location is temporary and not a backup guarantee.

## Cloud-only checks still required

Hosted Linux AMD64 CI/scans; protected main and owner-approved UAT environment; independent Clerk configuration; reviewed hosted test legal notices and approved owner emails; actual credit balance; first provisioning confirmation; private DNS/Key Vault references; hosted role/tenant tests and a restored-server recovery rehearsal. Outbound email starts paused.

The earlier Azure what-if preview reported 39 creates, no modifications/deletions, and no deployment. Re-run it against the final committed source before provisioning. Monthly estimate remains $95–$115, not a guaranteed ceiling; resource budget alerts do not stop spending.

## Generation self-check

- PASS: all Bicep templates compile; actual exit 0.
- PASS: Checkov actual output: `Passed checks: 58, Failed checks: 0, Skipped checks: 3`; exceptions documented in the infrastructure and security notes.
- PASS WITH DOCUMENTED EXCEPTION: private database/Key Vault, TLS and least-privilege identities; authenticated-public ACR Basic retained for budget.
- PASS: existing Azure/local resources were not recreated or modified.
- PASS: deployment definitions remain under infra/; application logic preserved.
- PENDING: cloud activation and its independent release/identity/recovery gates.

## Clerk and notices follow-up

The separate ActivityOS Azure UAT Development app is created and its issuer/key pairing is verified by an authenticated, read-only backend JWKS comparison. The original Clerk app and local keys were not modified; no Clerk users were created. New credentials remain outside the repository in a mode-0600 file. See CLERK-SETUP.md.

Public `/pilot/terms` and `/pilot/privacy` pages were built and browser-checked without sign-in or workspace context. Both return HTTP200 and version uat-2026-12-13; protected application paths retain authentication. The full frontend suite passes 373 tests, focused notice/workspace/proxy tests pass 11, and the web build/TypeScript checks pass. Owner-only deployment checks pass 10 tests, including rejection of an unrelated/additional approver. The notices are test-only drafts for owner review before publication. Nothing has been committed, pushed or deployed to Azure yet.
