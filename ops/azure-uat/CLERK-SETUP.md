# Separate Clerk test application

## Intended configuration

- Application name: **ActivityOS Azure UAT**.
- Use its **Development** instance for controlled acceptance testing only. Do not change or clone local users, keys, sessions or account data.
- Start with email-based sign-in and verified email addresses. Do not add SMS or paid options during this setup. Application organization/role authorization remains in ActivityOS, not a new Clerk Organizations integration.
- Keep the two-organization scenario to synthetic student records and invited adult test accounts. Clerk's development instance has a 100-user limit; student profiles are not automatically Clerk users. This environment is not a live-school production service.
- Record the new publishable key and exact issuer as UAT public configuration. Store the secret key only in the private bootstrap input/Key Vault flow; never put it in GitHub variables, Docker build arguments, chat or committed files.
- Restrict the ActivityOS approved-owner email list to explicitly invited test owners. Creating a Clerk account does not authorize organization creation or membership.

## Public notices

The same web container serves these exact public routes without a workspace or login:

- `https://<new-uat-web-host>/pilot/terms`
- `https://<new-uat-web-host>/pilot/privacy`

Both documents use version **uat-2026-12-13**. The owner approved the wording on December 13, 2026. It applies only to synthetic-data testing and is not a production legal package. Re-review the operator/contact description and data practices before expanding beyond that scope. The notices identify the inviting administrator as the contact; no personal email address is published.

After the foundation produces the real web hostname, set the existing GitHub `uat` environment variables `UAT_TERMS_URL`, `UAT_PRIVACY_URL` to those exact URLs and set both `UAT_TERMS_VERSION` and `UAT_PRIVACY_VERSION` to `uat-2026-12-13`. Set `UAT_CLERK_PUBLISHABLE_KEY`, `UAT_CLERK_ISSUER`, and `UAT_APPROVED_OWNER_EMAILS` for this new environment only. Keep `ACTIVITYOS_UAT_CD_ENABLED` off until bootstrap and configuration readback succeed.

Where Clerk's dashboard supports legal-page links and application redirect/origin configuration, use the actual UAT web origin and these same notice URLs. Do not add the local application domain or credentials to this app. Verify the final dashboard values rather than relying on these instructions as evidence that setup happened.

## Current status

Created and verified the separate Development app **ActivityOS Azure UAT** (`app_3NQtOgstckjxrUZ1rYzzF4C2hoF`, instance `ins_3NQtOhtd0braHzqC4oSnLpMeuGE`). Its issuer is `https://actual-teal-9488.clerk.accounts.dev`, different from the original local app. Email sign-in is enabled; social/phone methods were not enabled. The authenticated backend JWKS independently matches the public issuer. No users were created. Credentials are stored in a mode-0600 file outside the repository at `~/.config/activityos-azure-uat/clerk-bootstrap.json`; no values are printed or committed. The transfer used local ephemeral RSA encryption, and its temporary private key was removed. GitHub owner-only deployment approval is prepared in source (PRs and strict required checks remain; no second-person PR review). Remote activation still follows the reviewed publish/configure/bootstrap sequence.

References: https://clerk.com/docs/guides/development/managing-environments and https://clerk.com/docs/guides/dashboard/overview .

Owner review preview is running separately at http://localhost:13000/pilot/terms and http://localhost:13000/pilot/privacy in the owned `activityos-pilot-notices-preview` container (loopback only, no Clerk secret or database credentials). Leave it available for wording review, then remove this preview after the hosted notices are verified. The accepted local app remains on port3000.
