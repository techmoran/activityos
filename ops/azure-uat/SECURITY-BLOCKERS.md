# Azure deployment gates — resumed December 13, 2026

The previous local high/critical dependency and image blockers are resolved. **Cloud activation remains pending**, not deployed or enabled. No vulnerability threshold or ignore-unfixed setting was weakened.

## Remediation and evidence

- Upgraded the two Vitest development dependencies to 4.1.12; updated one test helper's callback type for the new mock typings.
- Pinned affected transitive dependencies to patched releases through narrowly versioned pnpm overrides: deepmerge-ts 8.0.2, multer 2.5.0, effect 3.22.1, cross-spawn 7.1.1 and ws 8.23.2.
- Rebuilt both images using Node 26.13.0 / Alpine 3.24, with current distribution updates and unneeded runtime package managers removed. Prisma remains 6.19.3; no deployed migration was edited.
- `pnpm audit --audit-level high`: exit 0, zero high/critical findings (six moderate advisories remain).
- Trivy 0.76.1, refreshed vulnerability database, HIGH/CRITICAL, no ignore-unfixed bypass: both local ARM64 images exit 0 with zero findings.
- The GitHub Linux AMD64 images must independently pass the same strict gates. Local ARM64 results do not certify another architecture or future package/advisory changes.

The runtime still includes shared monorepo tooling; minimizing production dependencies remains useful defense in depth, rather than a reason to suppress scan findings.

## Infrastructure exceptions

Checkov: 58 passed, zero failed, three explicitly documented ACR Basic exceptions. The registry is authenticated-public, CI Trivy replaces paid Defender, and scanned immutable image promotion replaces Premium quarantine. Database and Key Vault public network access remain disabled. These exceptions do not waive any application or dependency CVE.

## Remaining activation gates

1. Publish the reviewed changes and obtain green GitHub CI for the exact main commit; configure/read back required checks and the owner-only, main-only UAT deployment environment.
2. Supply a separate hosted Clerk application, reviewed HTTPS Terms/Privacy URLs and versions, approved organization-owner emails, and budget-alert email. Keep credentials out of Git and chat.
3. Review current Azure credit availability and approve first provisioning after the private-network preview. The estimate is $95–$115/month, not a guaranteed cap; subscription spending limit remains enabled.
4. Bootstrap new cloud-only credentials and database; never import local records. Keep outbound email paused initially.
5. Verify private DNS/Key Vault access, hosted authentication and authorization, Linux AMD64 release images and PostgreSQL recovery in Azure before admitting test organizations.

The resumed validation made no cloud resource or accepted-database writes and did not restart accepted services or generate local clients. The existing application workers advanced two local table digests since yesterday; see VALIDATION.md for the exact preservation limitation. Package metadata/lockfile and the one test helper are updated on disk; running local dependencies were not reinstalled.
