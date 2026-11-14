# Stage 8A.1 — Prioritized UX improvement roadmap

November 13, 2026 · America/Los_Angeles. **Proposal only; nothing implemented.**

Read with [audit and evidence](stage8a1-ui-ux-audit.md) and [25-surface inventory](stage8a1-screen-inventory.md). Register: 30 findings, P0=1, P1=8, P2=17, P3=4. Estimates are relative engineering scope, not delivery commitments. Priorities reflect verified source/browser behavior and explicit risks, not measured administrator completion rates.

## Recommended first target

**Absence detail → eligibility → credit handoff** (`/absences/[id]`, F04).

This is where a successful notice is currently mistaken for a credit, where policy and attendance blockers need explanation, and where the next safe action is buried. Keep the current APIs and authoritative eligibility result. Show, at the top:

1. Student, class and local session date.
2. Notice recorded/reviewed state.
3. Current credit state: issued, available/used/expired if supplied, or exact blocker.
4. One permitted next action: review notice, open related attendance, issue eligible credit, or read the original policy restriction.
5. Collapsible recorded policy/evidence/history, never rewritten or hidden when needed for a safety decision.

A disabled historical policy must not produce an “Enable credits for this absence” shortcut. Scheduling a future default is a different business action and cannot repair the recorded policy association. Do not automatically issue a credit or mark attendance as part of this redesign.

Before this screen, approve a small navigation/copy correction slice so people can find it. Independently review legacy generation containment immediately; a visually cleaner journey must not conceal the semantic mismatch.

## Ordered work packages

| Order | Package / findings | Scope and likely files | Effort / dependency | Acceptance |
|---|---|---|---|---|
| 0 | Generation safety containment — F01 | Calendar Generate Sessions entry/dialog; `class-sessions-calendar.tsx`; review `ClassSessionsService.generateFromSchedule` and resolver contract | Medium for containment; full backend cutover is Large and separately scoped | Explain legacy behavior and disallow unsupported version/pause cases under an explicitly reviewed rule. No silent generator switch, session reconciliation or history classification. Test weekly/biweekly/monthly/pause/version cases on isolated data. |
| 1 | Navigation and truthful copy — F02 F03 F05 F25 | `management-shell.tsx`, Overview `app/page.tsx`, `absence-management.tsx`, schedule copy in `class-group-management.tsx`; relevant tests | Small copy/navigation; Medium shared-shell integration | Absences reachable and correctly highlighted; booking route consistent; remove false “make-up unavailable” claim; distinguish resolver projection from legacy persistence. Organization identity comes from existing context. |
| 2 | Absence next-action summary — F04 F16 F19 F27 | `absence-management.tsx`, `credit-issuance-panel.tsx`, `policy-summary.tsx`, links from `student-credit-balance.tsx`, existing error/status utilities | Medium; after navigation. First substantive screen | Recognizable reason for zero credit and one permitted next task in initial viewport; recorded rule/evidence intact. Current authoritative blockers are distinct from historic evaluation. No auto-issuance, policy reassignment or attendance mutation. |
| 3 | Enrollment safety and onboarding — F06 F07 F13 F14 F28 | `enrollment-management.tsx`, `student-modal.tsx`, `student-details.tsx`, `student-directory.tsx` | Medium; independent of policy changes | Per-row transfer state; confirmation names student/from/to; no effect until confirm. Creation success offers enrollment next step without automatic enrollment. Current membership precedes less-common credit history. Existing period/capacity validation preserved. |
| 4 | Shared dialog/accessibility foundations — F09 F26 F30 | Improve existing `booking-confirm-dialog.tsx` or equivalent primitive, adopt in student/instructor/group/schedule/calendar forms; selected `globals.css` tokens | Medium; can support packages 2–3 | Focus enters/traps/returns, Escape respects busy/dirty state, labelled errors, normal-text contrast ≥4.5:1 on actual backgrounds; no financial confirmation removed. Existing status restrictions preserved. |
| 5 | Daily operations and mobile Calendar — F10 F11 F23 F24 | Overview task links, `class-sessions-calendar.tsx`, `attendance-workspace.tsx`, reusable navigation | Medium | Context links select exact date/session without writes; persisted/projected distinction intact. Readable 390px week label and scroll cue/list alternative. Contextual attendance action; editing/cancellation remains available secondarily. |
| 6 | Simplify selectors, history and Settings density — F12 F18 F20 F21 F22 F29 | `lookup-select.tsx`, `directory-pagination.tsx`, Settings hub/policy panel, settled-empty/error patterns, directory consumers | Medium shared selector; otherwise Small | Bounded search still finds >25 records, selection retained, URL state and paging preserved. No empty spinner; compact one-page/empty pagination; Coming Soon honest and quiet; recoverable error distinguished from no results. |
| 7 | Booking and timestamp clarity — F08 F17 plus F19/F27/F30 | `make-up-booking-form.tsx`, `make-up-booking-management.tsx`, `credit-management.tsx`, shared time/status presentation | Medium; independently review instant semantics | Student → usable credit → eligible class → named confirmation. UUID advanced only. Organization-local display, exact instant available, original expiry not extended; restore/forfeit/expired-on-restore outcomes visible. |

F19/F27/F30 are shared patterns applied incrementally, not permission to redesign every page at once. Necessary secondary actions remain present; read-only reports/receipts do not need invented primary buttons. Policies remain versioned and effective-dated. Class Group overrides/inheritance are not replaced with a competing assignment or session override model.

## Reuse strategy

Keep current Next.js routes, existing ManagementShell, CSS visual language, DirectoryPagination, bounded LookupSelect, PolicySummary, AttendanceNavigation and server-side timezone resolution. Improve existing dialog conventions instead of installing a new component framework. Do not migrate everything to a new form/state library.

Consolidate presentation primitives only where at least two current consumers need the same behavior. Retain module-specific authoritative business rules in existing backend services. Technical source IDs and stable reason codes remain available internally even when provider-facing labels become simpler.

## Approval boundaries

Each work package needs a concrete implementation request/approval. This audit does **not** authorize source changes, original data writes, migrations, production deployment or runtime cutover.

- Generation containment and resolver-backed persistence require distinct design/implementation acceptance; changing wording alone does not solve F01.
- Enrollment transfer/confirmation work changes interaction safety, not enrollment rules or historical periods.
- Policy UI must not rewrite history or silently change effective dates/timezone/expiry calculations.
- Shared-shell organization labels do not introduce organization switching, authentication or RBAC.
- Payments, notifications, users administration and make-up automation remain separate domain capabilities. Never add fake badges/counts to fill a dashboard.

## Verification strategy for a later approved implementation

1. Capture original environment preservation baseline before any isolated setup; maintain known original/recovery database exclusions.
2. Component tests for state-specific primary actions, blocker priority, retained history, errors, keyboard focus and modal cancellation.
3. Enrollment tests with two rows ensure choosing one transfer destination cannot populate another row; named confirmation and canceled command produce no mutation.
4. Journey A tests: existing creation and enrollment API calls only; no duplicate student or auto-enrollment. Journey D: acknowledgement alone does not create credits; disabled historical policy remains blocked after a new future policy.
5. Selector/pagination regression: search beyond page 1, 10/25/50, URL reload/back/forward, preserved unrelated/action params, no unbounded query.
6. Read-only browser checks may open forms but must not change attendance marks (autosave), materialize sessions, initialize rosters, issue credits, book, cancel, generate or submit against original business data.
7. Write-based browser/API acceptance only in verified isolated databases. Inspect test setup before running existing Playwright suites; several are intentionally mutation workflows. Use real APIs for journey acceptance; mocks for focused component states.
8. Existing credit conservation, eligibility, original policy associations, capacity, tenant scope, idempotency, concurrency, attendance submission and immutable audit regressions remain mandatory for affected behavior.
9. Desktop/tablet/390px/zoom/keyboard checks plus a representative administrator walkthrough. Read-only user research can use safe prototypes; original data must not be mutated to manufacture a success screen.
10. Lint, types, affected production builds and whitespace checks. A later authorized deployment requires a fresh recovery gate and separate original runtime cutover approval.

## Suggested acceptance tasks for administrator validation

Use synthetic data/prototype where writes are needed. Record success/failure, hesitations, backtracking and how accurately the user explains the next step; do not assume a target click count proves clarity.

- Identify the current class and take attendance without confusing projected/persisted state.
- Add a student and find the enrollment step without help.
- Explain why an acknowledged absence has zero credits and identify the permitted next action.
- Find a usable credit, choose an eligible class and predict cancellation consequences.
- Distinguish active, scheduled and historical policies; explain that a future change cannot alter an existing absence.

A five-second screen comprehension check should ask “what is this / what can I do / what happens next?” Test with several small-provider administrators across dance/sport/music contexts before making universal usability claims.

## Stop point

Three audit documents only. No Stage 8A.2 or Stage 8B implementation has begun. Wait for explicit approval of the first bounded work package.
