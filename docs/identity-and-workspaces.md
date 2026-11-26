# Identity and organization workspaces

ActivityOS uses Clerk sessions for authentication and PostgreSQL memberships for workspace access. The API checks the Clerk session token, the authorized browser origin, the Clerk issuer, and the active membership on every business request. Clerk organization claims and email matches do not grant access. Existing accounts are identified by provider, issuer, and subject.

Owners and administrators can use the existing provider operations. Only owners can list, assign, or revoke workspace memberships. Instructors and finance managers can see their own workspace assignments, but those assignments do not currently open the provider portal. Platform operator access is separate from these roles. Future guardian access can link the same global account to organization-scoped guardian profiles and individual student relationships, with enrollment determining class access.

## Configure local sign-in

1. Create or select a Clerk application. In its User & Authentication settings enable verified email sign-up and email verification-code sign-in, and enable the Google social connection for sign-up and sign-in.
2. In `apps/web/.env.local` set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` from the same Clerk application. Set `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in` and `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up`.
3. In `apps/api/.env` set the same `CLERK_SECRET_KEY` and `CLERK_PUBLISHABLE_KEY` (the public key), set `CLERK_ISSUER` to the exact Clerk Frontend API URL (the session token issuer, including `https://`), and set `WEB_ORIGIN=http://localhost:3000`. Use that same origin in the browser.
4. To enable self-service registration, set `ACTIVITYOS_TERMS_URL` and `ACTIVITYOS_PRIVACY_URL` to your HTTPS policy pages and set `ACTIVITYOS_TERMS_VERSION` and `ACTIVITYOS_PRIVACY_VERSION` to their current revision identifiers. The API records those revisions when an owner accepts the policies.
5. Restart the API and web services. Open [sign-in](http://localhost:3000/sign-in) or [sign-up](http://localhost:3000/sign-up). After signing in, use [organization onboarding](http://localhost:3000/onboarding) to set up a new workspace.

## Claim the existing organization

Sign in to ActivityOS once with the intended owner account. In the Clerk dashboard, find that account's exact user ID and verified primary email. From the repository root, run:

```sh
pnpm identity:claim-owner demo-dance-academy <clerk-user-id> <verified-primary-email>
```

The command requires direct database operator access. It verifies the specified Clerk user and matches the existing ActivityOS identity by issuer and subject. It records the owner membership and an audit event in one transaction. Reload the browser to see the workspace. The command is idempotent for the same owner and refuses an organization that already has different ownership history.

## Workspace membership API

An authenticated user can obtain their account ID and workspace list with `GET /api/v1/workspaces`. Owners can assign roles to an existing ActivityOS account with `PUT /api/v1/organization/memberships/{accountId}` and revoke a non-owner with `DELETE` on the same URL. Send the Clerk bearer token and the selected organization's ID in `X-ActivityOS-Organization`. The assignable roles are `ADMINISTRATOR`, `INSTRUCTOR`, and `FINANCE_MANAGER`. Provider access is checked again on the next request after revocation.

See [Clerk Next.js setup](https://clerk.com/docs/nextjs/getting-started/quickstart) and [backend session authentication](https://clerk.com/docs/reference/backend/authenticate-request).

## Local registration without published policies

For synthetic registration tests, set `ACTIVITYOS_LOCAL_POLICIES=true` in `apps/api/.env` and `apps/web/.env.local`. Run both apps in development mode at `http://localhost:3000`, with the API's `WEB_ORIGIN` set to that exact value. Leave the four published policy variables unset to use the local documents. The API records `local-terms-v1` and `local-privacy-v1`. Production requires both published HTTPS URLs and both revision IDs. Explicit policy settings take precedence, and incomplete settings disable registration.

## Families and parent onboarding

Add a guardian in **Parents & Guardians** when creating a student, or manage the relationships from the student profile or **Families**. To reuse a contact, select **Link existing guardian**. Portal login is enabled by default for a new relationship and requires an email. Disabling portal login or unlinking removes that student's permission immediately. Other accepted student permissions remain active. Re-enabling access requires a new invitation.

In local development, set `GUARDIAN_MAIL_MODE=preview` and a random `GUARDIAN_INVITATION_SECRET` of at least 32 characters in `apps/api/.env`. Keep `WEB_ORIGIN=http://localhost:3000`. Select **Preview invitation** on a pending guardian, then open the link in a separate browser profile signed in as the intended parent. No mail is sent in preview mode. Invitations expire in seven days and can be accepted once. Resending supersedes the previous link.

The parent signs in with the verified primary Clerk email that received the invitation, confirms the contact and student details, and acknowledges the current, versioned Terms and Privacy policies. Configure an additional policy under **Families → Organization parent policy** to include its HTTPS URL and revision in new acceptances. The **My Family** workspace shows only the students for whom the account has accepted, enabled permissions.

For real delivery, set `GUARDIAN_MAIL_MODE=webhook`, a stable `GUARDIAN_INVITATION_SECRET`, `GUARDIAN_INVITATION_ORIGIN` to the HTTPS web origin, and configure `GUARDIAN_MAIL_WEBHOOK_URL` and `GUARDIAN_MAIL_WEBHOOK_SECRET` on the API. The HTTPS endpoint receives a bearer-authenticated JSON POST with `type`, `to`, `organization`, `subject`, `text`, and `invitationUrl`. The receiver should deduplicate sends with the `Idempotency-Key` header. The outbox retries failed deliveries up to five times. An administrator can then resend. Store the signing secret securely and keep it stable while links are outstanding.

### Parent Portal

Open **My Family** from the workspace menu after accepting a guardian invitation. Select a child to work in their organization. The dashboard lists upcoming classes for the next 30 days, official attendance totals, and upcoming replacement bookings. An Attending or Not attending response is separate from an absence notice and instructor-submitted attendance. Use **Attendance** to report an absence, review its policy outcome, and book or cancel eligible replacement classes.

Use **Account** to update your name and phone for the selected organization, and the Clerk profile menu for verified email and account security. Use **Settings** to save notification preferences. Parent reminder and booking notification delivery is not connected in this release. The existing invitation delivery configuration is separate. **Policies** shows current class rules and recorded acknowledgments. **Contact** lists contact details published for your organization and class instructors. **Payments** is reserved for future billing.
