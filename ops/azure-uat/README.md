# Private Azure acceptance-testing environment

Prepared for **Visual Studio Enterprise**, subscription `a19bea86-aa82-4d2f-992f-d8b6f2f046c6`, West US 2, resource group `rg-activityos-uat-c405`.

**Preparation only. Not deployed, not a live school system.** Two organizations with about50test student profiles each are the initial test scale. Do not import the accepted local database, copy its credentials or use this benefit for live business operation. Local ports3000/4000, PostgreSQL, policies and flags are untouched.

## Architecture and isolation

- Public HTTPS web/API endpoints require existing Clerk authentication and organization/role checks. Only explicitly approved owner emails can create organizations.
- Consumption workload-profile Container Apps environment, injected into a dedicated `/24` subnet. One replica maximum per app. API minimum1 during test windows; web minimum0.
- PostgreSQL17 B1ms,32GiB, separate delegated `/27` subnet and private DNS. **Public database access disabled; no Azure-wide firewall rule.** Strict TLS1.2+; connection limit5; no local DB connection or data import.
- Key Vault has a private endpoint in a third `/27` subnet, private DNS, public access disabled, RBAC, soft-delete and purge protection. Each application/migration identity reads only the required secret names.
- ACR Basic remains authenticated-public, with admin and anonymous access disabled. Private ACR requires Premium and would materially increase cost. Container images contain code, not local .env files or business records. Three documented Checkov ACR-policy exceptions cover this deliberate budget choice; CI image scans and immutable digest promotion are compensating controls. No dependency/image vulnerability exception is accepted.
- No Container Apps environment private endpoint, Dedicated profile, NAT Gateway or Application Insights. These would add avoidable fixed charges or fall outside this benefit. Standard platform-managed network-resource charges can still apply.
- Existing Prisma password authentication is retained to avoid rewriting application behavior. Fresh runtime and migration credentials are stored in private Key Vault; they are separate from the bootstrap administrator. Runtime has DML only, no DDL/TRUNCATE and no migration-history access. Managed identities handle registry and Key Vault authentication.
- Mail delivery starts paused. No Resend key, accepted queue, existing membership or local signing secret is copied. UAT flags enable the already-developed scheduling/section/make-up UI only in the fresh environment; no organization policy is activated by deployment.

## Budget

Live regional retail-price anchors and a730-hour conservative active-compute model:

| Item | Approximate USD/month |
| --- | ---: |
| Both apps, each0.25vCPU/0.5GiB, fully active | 55.19 |
| PostgreSQL B1ms +32GiB | 16.09 |
| ACR Basic | 5.00 |
| Key Vault private endpoint | 7.30 |
| Two private DNS zones | 1.00 |
| Key Vault operations + small backup-storage allowance | 0.51 |
| **Modeled base before free grants** | **85.09** |

Allow roughly **$95–$115/month** for modest additional managed-network/build/storage/egress usage. This is an estimate, **not a guaranteed ceiling**; inspect the actual bill/credit balance. Subscription free grants may reduce costs but were not assumed available. Other usage in the subscription competes for the same credit.

A $100resource-group budget sends80%,100%actual and100%forecast alerts. Budgets do not stop resources. Keep the existing subscription spending limit on. PostgreSQL autogrowth is off; replicas are capped; log ingestion has a soft daily cap. Clerk/Resend/optional paid GitHub features are separate. Keep only a few inactive release images and stop the test environment between extended test windows. The Visual Studio offer provides no SLA and can suspend resources; it is not an always-on production promise.

Source pricing: https://prices.azure.com/api/retail/prices ; https://azure.microsoft.com/en-us/pricing/details/private-link/ ; https://azure.microsoft.com/en-us/pricing/details/dns/ . Benefit terms: https://learn.microsoft.com/en-us/visualstudio/subscriptions/faq/subscriber/azure/ .

## Git-based delivery

The repository is public at the user's request. New files are currently local/uncommitted; **workflows and protection settings are not published/enabled yet**.

`ci.yml` runs on PRs/main: API/frontend/shared validation tests, type/build checks, a named disposable PostgreSQL17 matrix, source-history secret scanning, dependency audit, Bicep/security tests, Linux image builds and high/critical image scans. PR jobs receive no Azure credentials. All external actions are SHA-pinned; scanner versions are pinned. Secret-scan comments/artifact uploads are disabled.

`deploy-uat.yml` accepts only successful **push** CI for the current main commit, or an explicit manual run whose current commit already passed push CI. It rechecks main and a clean working tree immediately before stopping writers. CD is disabled until repository variable `ACTIVITYOS_UAT_CD_ENABLED=true` is explicitly set after bootstrap/configuration. A protected `uat` GitHub environment supplies approval and restricts deployment branches to main. OIDC trusts only `repo:techmoran/activityos:environment:uat`; no Azure client password is stored in GitHub.

The release builds/scans immutable API/web images, deactivates existing UAT writers, deploys a manual private-network migration job, checks migration history and preservation digests, then deploys uniquely named revisions and explicitly verifies activation. A failed migration leaves apps stopped; there is no blind retry, seed, reset or automatic restore. Read-only public smoke checks validate health and rejected anonymous API access. Same-image retries create fresh revision suffixes; stale CI completions cannot roll an environment backward.

CI cannot change network, database, RBAC or subscription resources. Identity-assignment rights are scoped only to API/web/migration identities. The powerful one-use bootstrap identity cannot be assigned by CI; its vault role is revoked after successful bootstrap and the credential-bearing job is deleted.

## First setup sequence — after security blockers are resolved and deployment approved

1. Review these files, `VALIDATION.md` and `SECURITY-BLOCKERS.md`. Publish a reviewed source commit, leaving `ACTIVITYOS_UAT_CD_ENABLED` unset/false; do not deploy an uncommitted tree. The owner-approved solo-maintainer configuration requires PRs and passing checks, with zero second-person reviews; only techmoran approves UAT deployments. Do not silently reduce protection to make a failing build merge.
2. After CI is published, configure and independently read back the GitHub `uat` environment protections and required main checks using the preview-first helper. **This must happen before foundation provisioning creates an OIDC trust.** The foundation wrapper verifies the exact main-only environment policy, owner deployment approval, required checks/review, clean source and green current-main CI before granting access. Then configure a **separate Clerk application for ActivityOS UAT**, not the local application's credentials. A development instance is acceptable for genuine acceptance testing; Node's production build mode does not make this a production workload. Set the exact issuer/allowed origins. No Clerk secret is ever passed to Docker build.
3. Review the prepared test-only notices at `/pilot/terms` and `/pilot/privacy` (version `uat-2026-12-13`), then use the actual UAT web hostname for their public HTTPS URLs. They are reachable without authentication or a workspace. Supply approved test-owner emails. See `CLERK-SETUP.md`; do not treat these test notices as a production legal package.
4. Generate a fresh32+character database administrator password into secure operator memory/password manager. Set `UAT_DATABASE_ADMIN_PASSWORD`, `UAT_BUDGET_EMAIL`, `UAT_BOOTSTRAP_ACCESS_ENABLED=true`. Never reuse/copy apps/api/.env or put secret values in command arguments/history/chat. `infra/uat.bicepparam` reads environment variables; it contains no secret defaults.
5. Preview: `node scripts/azure-uat/deploy.mjs foundation-preview`. The wrapper refuses unexpected existing-resource modifications/deletions unless separately reviewed. After the specific deployment approval, set `UAT_DEPLOY_APPROVED=true` and run `node scripts/azure-uat/deploy.mjs foundation`. Retain the original administrator password securely for future controlled infrastructure changes; normal releases do not need it.
6. Build/scan/push the **first reviewed API image** to the new authenticated registry, record its immutable digest as `UAT_API_IMAGE`, and set `UAT_CLERK_SECRET_KEY` to the independent hosted key. Run `node scripts/azure-uat/deploy.mjs bootstrap`. This one-use private job creates roles/secrets only, never students/sessions/policies. It verifies private DNS and strict DB TLS. It reuses stored bootstrap evidence on retries rather than rotating credentials silently. Conflicting roles, keys or incomplete evidence stop it. The operator then grants per-secret runtime access, revokes bootstrap vault access and deletes its one-use job. No public runner connects to PostgreSQL or private Key Vault.
7. Configure the GitHub `uat` environment and main protection with the preview-first `configure-github.mjs` helper after CI exists. Set environment variables from foundation outputs: `AZURE_UAT_CLIENT_ID`, `AZURE_UAT_TENANT_ID`, `UAT_CLERK_PUBLISHABLE_KEY`, `UAT_CLERK_ISSUER`, `UAT_APPROVED_OWNER_EMAILS`, `UAT_TERMS_URL`, `UAT_TERMS_VERSION`, `UAT_PRIVACY_URL`, `UAT_PRIVACY_VERSION`. Client/tenant IDs and publishable key are not secrets; **do not add DB or Clerk secret keys to routine GitHub deployment variables**.
8. Set repository variable `ACTIVITYOS_UAT_CD_ENABLED=true` only after the preceding checks/bootstrap/variables are complete. Approve the first UAT deployment through its protected environment. The in-VNet job applies exact migrations and grants the limited runtime role. It verifies original-field table-value digests and migration checksums before rollout. No seed runs in hosted UAT. Production mode rejects anonymous business access.
9. Verify private DNS, Key Vault secret reference resolution, roles/extension permissions, API/web health, hosted login and tenant/instructor/guardian boundaries. These require actual Azure resources and are not certified by static validation or local smoke tests.
10. Verify PostgreSQL recovery/backups, then perform a **separate restored-server rehearsal** and compare counts/digests before admitting test organizations. Recovery must target a new isolated server, never overwrite the accepted local or current UAT DB. Review any temporary restore-resource costs. PostgreSQL backup documentation: https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/concepts-backup-restore .
11. Use synthetic records for the initial two-organization scenario. Test full attendance→absence→credit→replacement workflows and recurrence/DST on desktop/mobile. Review queues/recipient addresses before any separately approved hosted email enablement. Use only approved test recipients.

## Recovery and operational limits

Every release logs a database-time recovery marker, validates deployed migration checksums, and keeps prior inactive image revisions. A source-only rollback is not assumed safe after lifecycle/schema changes. Failed migration, preservation, activation or smoke gates require operator review and forward repair; never reset/reseed or restore over live data. Deactivate only these UAT app revisions when stopping test windows; stopping PostgreSQL saves compute but Azure automatically restarts stopped servers after its service limit, so monitor it rather than relying on indefinite shutdown.

**Current status:** resumed local validation passes, including strict high/critical dependency and image scans. Cloud deployment remains pending publication/protected CI, hosted test identity/legal settings and first-provisioning confirmation. Nothing is deployed or staged/committed/pushed. The dependency manifests/lockfile and one test helper changed for security remediation; local application logic, installed dependencies, generated clients and records remain untouched.

## Approved split-region continuation

The first West US2 foundation completed its application/network/identity/registry/vault/budget resources but PostgreSQL failed because the subscription became OfferRestricted in that region. Do not replay the single-region foundation to relocate existing resources.

The approved additive continuation is `infra/database.bicep`: retain the West US2 resources as `existing`, add a nonoverlapping West US3 database VNet (10.85.0.0/16, PostgreSQL subnet10.85.1.0/27), two private peering directions, and a link to the existing private PostgreSQL DNS zone. The existing West US2 DNS link remains. Only the application subnet10.84.0.0/24 and database's own subnet can reach PostgreSQL5432. No public database endpoint, gateway transit, forwarded traffic, new NAT or VPN gateway. The old unused West US2 PostgreSQL subnet/NSG stay untouched.

Use `node scripts/azure-uat/deploy.mjs database-preview`, then `database` after protected exact-main CI passes. These commands check subscription-specific West US3 PostgreSQL17/B1ms availability immediately before preview and again before creation. Any modification/deletion of existing resources aborts the additive preview. Bootstrap uses the new group deployment `activityos-uat-c405-database` outputs, not the failed subscription foundation outputs.

Retail price recheck: West US3 B1MS compute0.017USD/hour ×730=12.41; 32GB storage0.115USD/GB-month=3.68. Global VNet peering ingress/egress in both West regions is0.035USD/GB per end:0.07USD for1GB transferred one way, about1.40USD for20GB total traffic. Existing85.09USD base becomes about86.49USD at that traffic assumption; allow roughly95–117USD/month with the existing usage buffer. This is not a hard ceiling. The100USD budget alerts and subscription spending limit remain on. No duplicated app environment, Key Vault or registry is added. Sources: https://prices.azure.com/api/retail/prices and https://azure.microsoft.com/en-us/pricing/details/virtual-network/ .

The cloud changes are prepared/published from a separate infrastructure worktree; the accepted local checkout, installed dependencies and running API/web/database are not updated. Hosted delivery still requires owner approval; mail starts paused.
