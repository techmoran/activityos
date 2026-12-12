# ActivityOS invite-only pilot

Status: GO for environment preparation; NO-GO for inviting real organizations yet.
Readiness checked 2026-12-12. Nothing has been deployed or purchased.

## Prepared hosting option — not selected

The user requested a different budget/provider after reviewing the initial Render estimate. Provider and budget selection are pending. The Render definition is an optional reference, not an approved deployment. The application host/port support, invite-only registration gate and read-only configuration checks are provider-independent.

Prepared Render option: one paid Next.js web service, one paid Nest API service, and one paid PostgreSQL 17 instance, all in Oregon. Use a separate Render project/workspace from future production. Start with one API instance: durable workers already run in the API; no additional cron is needed for existing email/reminder/recurrence workers.

The prepared Blueprint is `ops/pilot/render.yaml`. It disables automatic deploys, restricts external database access, leaves email delivery paused, and starts with a separate empty `activityos_pilot` database. Do not import until account, cost and launch settings have been reviewed. Importing provisions billable resources even when auto-deploy is off.

Budget estimate: roughly $35/month for two entry paid web instances and a 1 GB paid database, plus storage, bandwidth and any authentication/email charges. Allow roughly $60–$90/month if using a paid workspace or larger service. These are estimates, not a quote; confirm checkout pricing before provisioning. A free sleeping service is unsuitable for time-sensitive reminders.

Sources: https://render.com/pricing ; https://render.com/docs/blueprint-spec ; https://render.com/docs/postgresql-backups ; https://render.com/docs/postgresql-extensions

## Findings

| Check | Evidence | Readiness |
| --- | --- | --- |
| Owner registration and tenant boundary | 7 disposable PostgreSQL HTTP tests; unapproved owner creates no organization, approved exact verified email can register idempotently; cross-tenant IDs and revoked roles denied | Passed locally |
| Staff and instructor scope | 19 disposable HTTP tests; verified invitation acceptance, owner/admin distinctions, assigned attendance only, race/revocation and credit invariants | Passed locally |
| Fresh installation | All 38 exact migrations applied to an empty PostgreSQL 17 test database, without seeds | Passed locally; Render permissions/connectivity not tested |
| Production API startup | Dedicated port 14000, disposable DB, NODE_ENV=production; health 200, anonymous students/workspaces 401 | Passed locally, not a hosted load/security certification |
| Regression/unit/config checks | API 225 tests, frontend 367 tests, pilot environment checker 4 tests; API build and API/web type checks | Passed |
| Deployment definition | Parsed YAML and validated against published Render JSON schema | Passed; cloud build not executed |
| Production authentication | Existing local keys are development keys | Blocker: create/configure production Clerk instance, verified email, approved origins, issuer and redirects |
| Public app/invitation URLs | Existing local app and signing configuration use localhost | Blocker: choose public HTTPS web/API addresses and configure invitation origin |
| Legal registration | Local policy opt-in exists; local documents are rejected in production | Blocker: reviewed public HTTPS terms/privacy and revision IDs; registration already records accepted versions |
| Email delivery | Existing durable outboxes/retries/idempotency and consent controls; hosted delivery intentionally paused | Blocker: dedicated restricted Resend key, sender verification, reviewed queue and recipient-only hosted test |
| Backup/recovery | Local populated restore previously verified; paid Render databases offer PITR | Blocker: verify actual paid backup settings, off-platform retention and restore rehearsal after provisioning |
| Operational security | Authenticated scope exists; no general API throttling/central error-alert configuration found | Configure edge/API rate limits, access/log retention, monitoring and operator MFA before real-data pilot |
| Browser acceptance | Existing local setup/staff pages verified previously | Hosted owner → instructor → guardian → attendance → make-up flow still required |
| Existing legacy test debt | Nine older attendance-credit fixtures fail identically on accepted baseline | Investigate/update fixtures and rerun before pilot approval; do not weaken booking rules to satisfy old tests |
| Release reproducibility | Many pre-existing uncommitted notification/onboarding sources and migrations | Review and explicitly approve a release commit before connecting cloud deploys; nothing staged/committed/pushed here |

## Changes prepared

- API host/PORT support, retaining loopback-only local defaults; graceful shutdown hooks.
- Separate web `start:hosted` entry point; current local start/dev commands unchanged.
- `ACTIVITYOS_REGISTRATION_MODE=invite-only` with server-side approved-owner-email checks using the current Clerk verified primary email. No form email, cached address or UI restriction grants approval.
- Production new-organization registration fails closed without an explicit mode. Staff/guardian invitation acceptance and existing workspace access do not use the owner allowlist.
- `scripts/pilot/check-environment.mjs` checks configuration without connecting to PostgreSQL, sending email, printing secrets or modifying anything.

An approved email can create multiple organizations under current registration semantics; this gate is not a paid subscription, organization quota or one-time sales invitation system. Staff and guardians must still be able to create authentication accounts to accept their invitations. Do not apply an organization-owner-only restriction globally to Clerk signups.

## Provisioning sequence

1. Resolve the requested alternative provider/budget and adapt the prepared infrastructure definition; approve the account, monthly spending ceiling, residency and application domain. No resources created yet.
2. Review all intended source/tests/migrations, exclude private data, then explicitly approve a release commit/push. Auto-deploy stays off.
3. Create production Clerk configuration for this pilot, with email verification and the required sign-in methods. Use separate credentials from development; enable owner/operator MFA. Do not copy existing Clerk subjects or memberships into the pilot.
4. Choose public web/API origins (provider subdomains can be used for initial synthetic tests; confirm production Clerk domain requirements). For an owned domain, recommended shape is `pilot.<owned-domain>` and `pilot-api.<owned-domain>`. No domain ownership was assumed or DNS changed.
5. Publish reviewed terms/privacy and set API URLs plus revision IDs. Never use ACTIVITYOS_LOCAL_POLICIES for real organizations.
6. Import Blueprint at its explicit path and enter required secret/settings prompts. Use the generated private DB URL only; do not upload local .env files or backups. Confirm PG version 17 and external IP allowlist empty.
7. Enter one approved owner email. Set WEB_ORIGIN to one exact public HTTPS origin; invitation origin must match. Web NEXT_PUBLIC_API_URL is the API public origin plus `/api/v1` and is baked into the build. Set Clerk keys from the same production instance on both services and the exact API issuer. Web service has no database credential.
8. Enter each business feature flag after reviewing the accepted setting. MAKE_UP_BOOKING_ADMIN_ENABLED, RECURRING_SCHEDULING_ENABLED and SCHEDULING_SAFETY_ENABLED are currently true locally. Section/policy flags require explicit review. This preparation does not change local flags or enable any organization policy.
9. Run environment checks. API pre-deploy then runs only `prisma migrate deploy`. No reset, migrate-dev, seed, or local database import. API build generates its own client; web build does not need business DB access. Verify Node/pnpm compatibility on the actual Linux build and frozen lockfile installation.
10. Verify public health/login, rejected anonymous requests and separate organizations. Configure edge/API throttling and uptime/error alerts; confirm secrets are not logged and review log retention. Restrict the runtime DB role separately from the migration role before admitting real data.
11. Validate a backup and restore into a separate database; record migration checksums, restore counts and triggers. Set daily encrypted exports with a reviewed retention/location policy in addition to provider PITR. Do not restore over a running database.
12. Run synthetic hosted acceptance with approved test owner/instructor/guardian recipients only. Keep email paused until queue/recipient review. Then set GUARDIAN_MAIL_MODE=resend and restricted RESEND_API_KEY/RESEND_FROM deliberately; verify the existing sender domain in Resend. Existing organization/guardian notification opt-ins remain authoritative. Never copy the accepted local outbox.
13. Confirm owner setup, instructor acceptance/assigned attendance only, guardian connection/preferences, class reschedule/cancel/reminder, absence-credit-booking-attendance history, recurrence/DST, mobile, tenant isolation and revoke/expiry. No real recipients until pilot sign-off.
14. Agree pilot terms/support/contact/data-deletion handling. Invite one real organization, observe it, then add more approved owners. No subscription automation is required for a manually managed pilot.

## Failure handling

Pause new registrations by clearing the owner allowlist; existing users retain access. Pause mail using GUARDIAN_MAIL_MODE while preserving outbox records. Disable new activity through reviewed controls without deleting records. Before any deployment, capture source/migration versions and a database recovery point. After new financial/lifecycle records exist, do not perform an unreviewed source-only rollback or restore over live data. Stop affected writers and use reviewed forward repair or a separate restored database with reconciliation.

## Local validation commands

```sh
pnpm --filter @activityos/api test
pnpm --filter @activityos/api exec tsc --noEmit
pnpm --filter @activityos/api build
pnpm --filter @activityos/web exec tsc --noEmit --incremental false
node --test scripts/pilot/check-environment.test.mjs
# Run with securely supplied hosted environment variables; no dotenv file is loaded by this checker.
node scripts/pilot/check-environment.mjs api
node scripts/pilot/check-environment.mjs web
```

HTTP tests require named disposable databases on a non-5432 PostgreSQL instance. Never point mutation-capable tests at accepted `activityos`.
