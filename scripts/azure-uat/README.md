These scripts target only the approved Azure UAT subscription/resource group. They do not load local `.env` files. The deployment wrapper requires `UAT_DEPLOY_APPROVED=true`, validates the active subscription, uses temporary mode0600 parameter files and removes them afterward.

- `parameters.mjs`: private parameter-file generation; never pass credentials directly in shell command arguments.
- `deploy.mjs foundation-preview|foundation|bootstrap|release`: controlled first infrastructure setup and later app releases. Preparation does not execute it.
- `release-preflight.mjs`: read-only target/config checks; no secrets read by public runners.
- `integration.mjs`: disposable CI PostgreSQL service only, explicit database/port allowlist; no access to accepted local or Azure UAT databases.
- `configure-github.mjs`: preview by default. Applying requires a separate explicit switch and confirmation environment variable; it does not grant new repository collaborators. The approved solo-maintainer mode requires PRs and passing checks but no second reviewer; the owner approves deployments.
- `smoke.mjs`: read-only hosted public health/authentication checks, never attendance or credit mutations.

Migration failures keep applications deactivated. No reset/seed, automatic data restore or silent source rollback is implemented. Review Azure job execution logs and use forward recovery. Bootstrap creates database roles/secrets only; accepted local data is never imported. A successful bootstrap removes its one-use credential-bearing job, while its managed identity remains unused until an explicit operator bootstrap/rotation operation.
