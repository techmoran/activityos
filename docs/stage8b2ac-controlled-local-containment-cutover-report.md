# Stage 8B.2A-C — Controlled local containment cutover

November 13, 2026 · America/Los_Angeles. **FINAL: controlled local cutover completed — GO.**

**The P0 containment is now active in the original local pilot.** The owner authorized repair/resumption after the stopped attempt. The initial incident record below is preserved; its NO-GO and inactive-runtime statements describe that earlier attempt and are superseded by the completed-resumption record at the end.

## 1. Authorization and boundaries

The owner authorized verifying the Stage 8B.2A containment, a fresh recovery backup and isolated restore, necessary API/web activation, read-only preservation/browser smoke and application-runtime rollback if activation failed. The instruction explicitly requires stopping on a failed verification gate. It does not authorize original mutation tests, migrations, destructive recovery, public deployment, watcher resume, Git staging/commit/push or later Schedule Class development.

Private evidence directory:

`/Users/rrishiraj/ActivityOS-backups/stage8b2ac-cutover-20261113T232428Z`

The authorization, source manifest, fresh dump/restore logs, test logs and failed isolated build diagnostics are retained. Existing archives/recovery databases were not overwritten or deleted.

## 2. Source and deployment scope

Repository `/Users/rrishiraj/activityos`, branch main, HEAD `f6ef68488b6787077119a6127d5f1b77035e4ae8`. Existing six modified tracked containment files and untracked tests/reports were preserved; no staging or commit occurred.

All **12 reviewed Stage 8B.2A file hashes** match the isolated acceptance artifact. Compared the prior Stage 7D.2D source inventory: differences are the approved containment overlay, not unexplained application drift. A **343-entry** source/config/test/document inventory with sizes and SHA-256 was captured in `source-manifest.json`. Environment templates and credential-bearing Docker configuration are excluded from release copying.

Only two application files change behavior:

- `apps/api/src/class-sessions/class-sessions.service.ts`: immediate HTTP410 Gone before any organization, Prisma, mirror or resolver access; reason `LEGACY_SESSION_GENERATION_DISABLED`.
- `apps/web/src/components/class-sessions-calendar.tsx`: bulk Generate action/form/state/request removed; one collapsed explanation; existing One-time Session remains.

Reviewed tests/configuration/report files: API containment unit and integration tests, historical generator fixture/characterization suite, materialization expectation update, Calendar unit/general browser expectation update, dedicated isolated Playwright suite/config and Stage8B.2A report. The historical unsafe body remains test-only; production tsconfig excludes it and application code has no import.

Both API and web need the compatible containment release. No new dependency, Prisma schema change or migration is required. The initial candidate release copied the current matching generated client instead of regenerating it. Production schema/lockfile matched the active release exactly.

## 3. Original preflight and preservation baseline

Verified actual running connection without printing credentials:

- PostgreSQL **17.11**, database **activityos**, schema **public**, localhost/127.0.0.1:5432, container `activityos-postgres`, cluster `7703460644745400354`.
- Demo Dance Academy `e0fbc43b-b467-4927-9b94-eaf4f8150195`, America/Los_Angeles.
- All **28 application datasets** match the latest Stage8B.2A baseline by ID and complete row values.
- **19 successful applied migrations**, two historical rolled-back rows, **21 total migration rows**. All19 file checksums match; no pending migration.
- Full captured schema unchanged; all **47 protection triggers enabled**.
- Organization policy versions, original absence-policy links/notice evidence, attendance, enrollment, session/history, credit ledger and booking records unchanged.
- **19 existing backup archives** and **272 captured existing generated-client/package files** match recorded hashes.
- Original API **47046**, supervisor **47036**, port4000; web **47065**, supervisor **47055**, port3000. Both healthy200 and loopback-bound, running the retained Stage7D.2D release.
- Watcher **12355 paused T**; never resumed.

Fresh preflight snapshots and counts are in `preflight-rows.json`, `schema-before.json`, `identity.json`, process/client/archive inventories. No unexplained intervening business-data drift was accepted.

## 4. Fresh recovery baseline — PASSED

A consistent READ ONLY exported snapshot captured complete source rows/schema and supplied pg_dump while the original application remained running. Source values in that snapshot matched the fresh preflight. No maintenance shutdown or database setting change was needed for this backup.

- Backup: `/Users/rrishiraj/ActivityOS-backups/stage8b2ac-cutover-20261113T232428Z/activityos-public-20261113T232512Z.dump`
- Timestamp: **November 13, 2026, 3:25:12 PM America/Los_Angeles** (`2026-11-13T23:25:12Z`).
- Size: **258022 bytes**.
- SHA-256: **`92e6b65d882e5d4d3451d05a6c02331db2720b6fba3a5807a224a45b1f1817e8`**.
- Snapshot `0000000C-000017F2-1`; dump exit0; archive listing valid.
- New isolated restore: **`activityos_8b2ac_restore_20261113t232512z`**.
- Restore exit **0**, `--exit-on-error --verbose --no-owner --no-acl`, btree_gist preinstalled; omit only duplicate `SCHEMA - public` TOC creation.
- All28 datasets and21 migration rows matched complete IDs/values; schema objects, constraints/indexes/functions/enums and47 triggers matched. Only the previously proven equivalent AND-parenthesis deparser representation in `absence_policy_notice_check` was normalized; no material difference was ignored.

The restore remains retained and unchanged. Mutation tests used separate derived clones, not this recovery copy. The fresh dump checksum and restored rows were verified again after the failed browser-build gate.

## 5. Verification completed before the blocker

All commands ran from the new inactive release or new isolated databases; none ran mutation tests against original or retained recovery data. Unit-test environments removed DATABASE_URL and NEXT_PUBLIC_API_URL; only the intended web production build received `http://127.0.0.1:4000/api/v1`.

| Gate | Result |
|---|---|
| Frozen offline dependency install, scripts disabled | Passed |
| Full web unit suite | **19 files / 200 tests passed** |
| API unit suite | **22 suites / 173 tests passed** |
| API lint / TypeScript | Passed |
| Web lint / TypeScript | Passed |
| API production build | Passed |
| Intended port4000 web production build | Passed |
| New PostgreSQL containment/risk suite | 4 passed |
| Retired generator test-only characterization | 6 passed |
| Occurrence materialization | 28 passed |
| Session API | 13 passed |
| Credit issuance / lifecycle | 29 /20 passed |
| Absences | 24 passed |
| Booking cancellation / make-up attendance / booking API | 34 /27 /36 passed |
| Total selected PostgreSQL tests | **221 passed** |
| Fresh isolated browser web build | **FAILED — STOP** |
| Three browser tests during this task | **NOT RUN**; setup failed first |
| Original browser acceptance / runtime activation | **NOT STARTED** |

Main new mutation-test clone: `activityos_8b2a_cutover_20261113t232428z`, with separately guarded materialization/session/domain databases. The six explicitly historical characterization tests bind a test fixture, not the normal application generator. Normal handler rejection/no-side-effect, safe materialization/idempotency, attendance/submission, historical policies, credit and booking/capacity behavior passed. Some negative tests intentionally log forced SQL/history exceptions; their suites passed.

Prior Stage8B.2A three-browser-test success is retained historical evidence, not misreported as newly rerun.

## 6. Blocking failure — isolated browser harness dependencies

The private browser setup attempted to create `test-web/` and symlink node_modules to the **new inactive release** to share installed dependencies while rebuilding against isolated port4547. That shortcut was incorrect for this pnpm/Turbopack workspace.

Exact build failure in `isolated-web-build.log`:

```text
Error: Turbopack build failed with 1 error:
./apps/web/src/app
Error: Could not find the Next.js package (next/package.json)
Resolved from: .../test-web/apps/web/src/app
Filesystem root used for resolution: .../test-web
```

Turbopack does not compile packages outside its detected workspace root. The cross-workspace dependency layout was not a self-contained Next.js installation. This is a private verification-launcher failure, not evidence that the approved application source needs modification. The main release's own production build had already passed.

**Additional observed side effect:** the `pnpm exec next build` invocation triggered automatic dependency setup/install scripts in that linked test layout. Logs show Prisma postinstall regenerated the client under the **new inactive release's node_modules**, not the original/active environment. Comparison found changes to the candidate generated `index.js`, `edge.js` and `wasm.js`. All272 preserved original/retained client-file hashes remain unchanged. No original client generation or replacement occurred.

The candidate release is therefore **not approved for activation as-is**, even though its earlier builds passed. Its linked dependency/client state must be rebuilt in a clean self-contained layout and reverified. The failure and changed candidate client files are retained for diagnosis; they were not silently repaired or activated.

Per the owner's STOP instruction, no alternative launcher, install retry, API/web cutover or fallback was attempted after this gate failed. No isolated browser API/web listeners were started: setup stopped before that stage. The original processes never entered maintenance, so application rollback was unnecessary.

## 7. Containment status and unexecuted smoke

Source and isolated PostgreSQL tests verify normal generation returns HTTP410 with `LEGACY_SESSION_GENERATION_DISABLED` before database/mirror operations. Calendar source has no Generate form/request. These are verified properties of the proposed release, **not of the still-running original release**.

No POST to the original `/generate` endpoint was sent. No potentially mutating original request was used to establish readiness. No original forms/attendance/absence/credit/booking writes occurred. Original session rendering/materialization/Group/Instructor browser acceptance was not claimed because activation and the new browser gate did not run.

The original pilot still serves its prior legacy generator. Avoid bulk generation there until containment is successfully cut over. It is not safe to infer deployment from passing isolated API tests.

## 8. Final preservation after the failure

Rechecked immediately after the blocked setup:

- All **28 datasets**, complete row values/counts/hashes unchanged.
- All **21 migration-history rows**, **19 successful checksums**, complete schema and **47 enabled triggers** unchanged.
- Historical policies, attendance, absences, credit ledger, bookings and enrollments unchanged.
- All **19 old archives**, fresh dump checksum and restored recovery rows unchanged.
- All **272 preserved original/retained client files** unchanged; candidate-only regeneration distinguished above.
- Original API/web listener IDs and start times unchanged; both health **200**.
- Watcher remains paused T.
- All reviewed repository file hashes and HEAD unchanged; no staging, commit or push.

Only this new cutover incident report was added to the repository by this task. Exact per-table SHA/count evidence: `final-preservation.json`. Final gate summary: `stop-summary.json`. Before-state, fresh restore and all failure/test logs remain in the private directory.

## 9. Runtime rollback and safe resumption

Existing runtime rollback remains the retained Stage7D.2D release/client and its verified commands/environment. No schema changed. If a later activation fails, stop only new release processes and restart that retained release after verifying business-data preservation. Never automatically restore/overwrite original data. No rollback was executed here because the old application was never stopped.

Resumption requirements within the approved containment scope:

1. Use a new self-contained isolated browser workspace with real workspace-local dependency installation: explicit offline, frozen-lockfile, **ignore-scripts**, no cross-workspace node_modules shortcuts or implicit auto-install.
2. Reconstruct a fresh inactive candidate release/dependency tree and copy the unchanged compatible original client; do not generate or alter the original client. Verify every source/client/artifact hash again.
3. Build the isolated web explicitly against isolated API4547 and rerun all three real-API browser tests with protected-port guards; preserve the failed evidence.
4. Recheck source/data/history/triggers/clients/archives/processes. If business data changes legitimately, capture and validate a new baseline; do not silently accept drift.
5. Revalidate fresh recovery suitability, then perform only the previously authorized targeted API/web maintenance/activation and read-only smoke. No original legacy POST unless separately approved as required by the owner.
6. Verify actual deployed handler/route/artifact hashes and complete post-cutover preservation before declaring the P0 contained.

No application code fix, database migration, destructive operation or broader feature scope is proposed to solve this launcher failure. Stage8B.2B remains out of scope.

## Final recommendation

**NO-GO for activation now.** Backup/restore, 200 web tests,173 API tests,221 PostgreSQL tests, lint/types and main builds passed; the fresh isolated browser setup gate failed and altered only the inactive candidate dependency/client state. Original pilot remains healthy and unchanged, but its P0 containment is **not active**.

No public deployment, original migration/business write, original client replacement, original runtime restart, watcher resume, destructive recovery, backup overwrite, Git staging/commit/push or later-stage implementation occurred. Stop after reporting this blocker.

---

## Authorized repair and resumption — completed

**Final status: GO for the controlled loopback-only local pilot. P0 containment active.** No Stage8B.2B work started.

The owner separately authorized repairing the candidate workspace/client, rerunning the blocked browser gate, revalidating recovery/preservation and completing the original authorized cutover. No application source was changed during this repair/resumption; only this existing report was updated in the repository.

New retained evidence/candidate directory:

`/Users/rrishiraj/ActivityOS-backups/stage8b2ac-cutover-20261113T232428Z/resume-20261114T042237Z`

### Confirmed workspace failure and corrected setup

The failed `test-web` root contained its own lockfile/workspace metadata but symlinked node_modules to its sibling `release`. Next's detected Turbopack root was `test-web`, so package resolution could not cross to the sibling. The installed Next documentation explicitly describes that boundary; the current `next.config.ts` does not authorize broader roots. The prior launcher also allowed pnpm to perform implicit dependency setup/postinstall in that linked tree, producing the candidate-only client changes already documented above.

No Next configuration/root expansion or original installation repair was needed. A new complete candidate monorepo was exported from the reviewed source inventory, retaining `pnpm-workspace.yaml`, package layout/internal workspace package, frozen lockfile and build configuration. Installed once with **offline + frozen-lockfile + ignore-scripts** in that candidate. Root and apps/web node_modules are real workspace-local directories; normal pnpm package symlinks all resolve inside the candidate. The resolution inventory reports **zero escaping symlinks**. No symlink connects it to an original or failed runtime installation.

Subsequent verification used explicit candidate-local Node executable paths with the repository scripts' arguments, preventing package-manager implicit installation during builds/tests/startup. No dependency version or lockfile update occurred. The failed `release`/`test-web` tree and its diagnostics were preserved, not overwritten or activated.

### Candidate Prisma verification

Explicit client generation was authorized and ran **only inside the new isolated candidate**, using its local Prisma6.19.3 CLI/schema and an environment whose DATABASE_URL named the new isolated database. No original client generation/replacement or schema command occurred.

Verified:

- Generated schema bytes equal the approved repository schema.
- Client package and generated output resolve inside the new candidate's node_modules.
- Version6.19.3 and required current session, schedule-version, booking and group-policy model metadata present.
- Generated runtime has no embedded original repository/Stage7D.2D client path.
- Workspace student-validation package and Next package resolve inside the same workspace.
- Client hashes remained identical through both web builds, isolated tests and runtime activation.
- All **272 captured existing original/retained client files** remained unchanged.

Evidence: `candidate-client.json`, `client-hashes.json`, `workspace-resolution.json`, `explicit-client-generate.log`. This newly verified client belongs to the activated candidate; earlier runtime/client artifacts remain retained for application rollback.

### Repeated verification and browser gate — PASSED

| Resumed check | Result |
|---|---|
| Clean offline/frozen installation, scripts disabled | Passed |
| Explicit isolated candidate generation and Prisma validation | Passed |
| Full web unit suite | **200 passed**, 19 files |
| API unit suite | **173 passed**, 22 suites |
| API lint/types, web lint/types | Passed |
| API build | Passed |
| Isolated web build, API4547 | Passed |
| Previously blocked real-API Playwright suite | **3 passed** |
| Additional real-API isolated navigation | **12 routes passed** |
| Fresh-client PostgreSQL containment/risk suite | **4 passed** |
| Fresh-client safe materialization PostgreSQL suite | **28 passed** |
| Final deployment web build, API4000 | Passed |
| Whitespace/source preservation | Passed |

The previous attempt's complete **221 selected PostgreSQL tests** remain valid reviewed evidence for the exact unchanged application source/schema. This resumption **reran32 focused PostgreSQL tests**, not all221; counts are not conflated. New main test database: `activityos_8b2a_resume_20261114t042237z`; separate materialization database: `activityos_stage6a_test_resume_20261114t042237z`. Both newly derived from the verified recovery database; no mutation test targeted original or recovery data.

The three browser tests verified desktop/mobile Calendar, no Generate action, one-time opening/cancellation, real one-time creation, direct isolated HTTP410/no extra sessions and safe idempotent single-occurrence persistence. The broader isolated run verified Students, Instructors and instructor detail, Class Groups and group detail/recurring schedules, Calendar, Settings Hub/policy, Attendance, Absences, Credits and Bookings. Real API responses, no response mocking. Protected original ports were disallowed by the harness.

Candidate test API/web bound only to127.0.0.1:4547/3447. Both were stopped before rebuilding the same candidate web for port4000. The stop diagnostic initially expected Next's original CLI string, but Next had changed its process title to `next-server`; exact recorded PID, candidate cwd, listener and process group confirmed ownership before stopping it. No unrelated process or original listener was signalled by isolated cleanup. No browser/build safety failure remained.

Unit tests had no production-build URL override. The isolated build used4547; after browser completion/cleanup the final web build used **http://127.0.0.1:4000/api/v1**. Final production JS contains4000 and no isolated4547 URL. Candidate client files were not regenerated by either build.

### Recovery gate revalidated

The original complete row values and schema still matched the preflight snapshot exactly; there were **no intervening legitimate or unexplained business changes**. Therefore the earlier fresh recovery archive remains current by data/schema content; creating another identical-state backup was unnecessary.

Retained archive:

`/Users/rrishiraj/ActivityOS-backups/stage8b2ac-cutover-20261113T232428Z/activityos-public-20261113T232512Z.dump`

SHA-256 **`92e6b65d882e5d4d3451d05a6c02331db2720b6fba3a5807a224a45b1f1817e8`**, **258022 bytes**. The checksum remains exact. Recovery database `activityos_8b2ac_restore_20261113t232512z` still matches every original row, all21 migration rows, schema/constraints/indexes/functions/enums and47 enabled triggers. The known equivalent CHECK-parenthesis normalization was revalidated explicitly; no other difference accepted.

Enrollment duplication/metadata/transfer-scope, attendance scope and unvalidated-constraint checks return zero on original and restore. All copied original rows in the new synthetic-test database also remain unchanged after tests. No existing backup/recovery database was deleted or modified; new test databases/audit fixtures retained.

### Controlled local activation

Activated directory:

`/Users/rrishiraj/ActivityOS-backups/stage8b2ac-cutover-20261113T232428Z/resume-20261114T042237Z/candidate`

Immediately before maintenance, repeated source/data/schema/client/archive/recovery/process gates passed. Only verified old API/web supervisors and remaining known listeners received SIGTERM. Ports4000/3000 were confirmed free; no active foreign client transaction remained. PostgreSQL and unrelated services were not stopped. Existing watcher12355 was never resumed.

| Runtime | Previous listener / supervisor | New listener | Started, America/Los_Angeles | Status |
|---|---|---|---|---|
| API | 47046 /47036 | **60691** | **Nov13, 2026, 8:31:38 PM** | loopback4000, health200 |
| Web | 47065 /47055 | **60700** | **Nov13, 2026, 8:31:39 PM** | loopback3000, health200 |
| Watcher | 12355 | **12355** | unchanged | paused T |

Used the existing package scripts' underlying commands, directly from the candidate package directories to avoid package-manager setup:

- API: `node dist/main.js`, cwd candidate/apps/api.
- Web: candidate-local Next CLI `start --hostname127.0.0.1 --port3000`, cwd candidate/apps/web.

No watcher/supervisor duplication. Each new process is the sole owner of its intended port; cwd and artifact hashes verified. API environment uses the original verified activityos.public connection, development mode and unchanged enabled local administrative flags. Legitimate old NODE_OPTIONS preserved; no old client preload. Web uses production mode. New runtime startup/read-only smoke left original data unchanged.

No runtime rollback was necessary. The earlier Stage7D.2D release, client and original startup/environment evidence remain available for authorized application-only rollback. No database restoration was attempted.

### P0 containment verification on the actual release

Verified compiled candidate artifacts before and after activation:

- Controller metadata registers **POST `/api/v1/class-groups/:id/schedules/:scheduleId/generate`** and delegates to the current service method.
- The service method throws Gone with **LEGACY_SESSION_GENERATION_DISABLED** and contains **no dependency access** before rejection.
- API startup logs register that route exactly once; port4000 belongs to the new candidate process, not a stale build.
- Compiled one-time creation, update, cancellation, reschedule, materialization, attendance GET/initialize/edit/submit and Calendar methods match the previous runtime **exactly** (ten method bodies).
- Source and deployment hashes match the approved containment. The historical test-only generator is excluded from production build and not imported by app code.

**No potentially mutating legacy POST was sent to original.** Actual HTTP410 behavior/no side effects was exercised only against the isolated real API. Deployed handler/route/process/artifact checks establish original routing without testing a mutation path there.

Evidence: `artifact-containment-proof.json`, `deployment-artifact-hashes.json`, `api-runtime.log`, `runtime-active.json`.

### Original read-only application smoke

Real Chromium passed on the new local pilot:

- Calendar loads existing saved and recurring classes; **Generate Sessions action absent**.
- One collapsed explanation appears when opened; One-time Session form opens/cancels without saving.
- Existing persisted session popup and read-only policy display accessible.
- Students, Dashboard, Calendar, Attendance, Absences, Credits, Bookings and Settings Hub/policy page load.
- Historical absence policy still shows original version; existing default remains disabled v1.
- Safe group/instructor lookup responses contain the exact original IDs. All six groups' schedule/version/policy reads match preserved records; original recurring projections render through the unchanged Calendar resolver.
- **Zero mutation attempts, zero browser page exceptions and no unexpected API failures.**

Coverage limit: original full Group/Instructor list/detail browser screens were deliberately not opened because their pre-existing GETs synchronize instructor mirrors. Pure original lookups and schedule/version/policy endpoints were used instead. Their full UI screens passed in the corrected isolated environment. No historical write was risked to claim broader original browser coverage.

Screenshots and structured results: `browser-results.json`, `original-calendar-contained.png`, `original-browser.log`, isolated browser logs and navigation evidence. No original policy, absence, credit, booking, enrollment, session or attendance write was submitted.

### Final preservation and outcome

Final comparison passed:

- **All28 application datasets**, every original ID/column value/count/hash preserved.
- **19 successful migration checksums**, **21 history rows**, full schema and **47 enabled protection triggers** unchanged; no migration applied or pending.
- Organization policies/historical associations, attendance/absences, credit ledger and bookings unchanged.
- All **19 pre-existing archives**, fresh recovery archive and restore data intact.
- All **272 existing original/retained client files** unchanged; candidate-only client generation explicitly separated above.
- No unintended original business writes; no public exposure, unrelated process restart, watcher resume, backup overwrite or destructive operation.
- Git HEAD/source unchanged; no staging, commit or push. Only this incident/cutover report updated by resumption.

Final evidence: `final-summary.json`, `final-preservation.json`, `restore-revalidated.json`, `maintenance.json` and source/client/artifact inventories in the resumption directory. Original integrity checks all zero. Isolated servers stopped; original new API/web remain healthy.

**Final GO: Stage8B.2A-C controlled local containment cutover completed and verified. The P0 legacy bulk-generation path is contained in the original local pilot.** No remaining activation blocker. Existing backend scheduling gaps described in Stage8B.1, public authentication/RBAC limitations and the explicit original browser coverage limit remain unchanged. No Stage8B.2B work began.
