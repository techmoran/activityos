# Identity and organization workspaces

ActivityOS uses Clerk sessions for authentication and PostgreSQL memberships for workspace access. The API checks the Clerk session token, the authorized browser origin, the Clerk issuer, and the active membership on every business request. Clerk organization claims and email matches do not grant access. Existing accounts are identified by provider, issuer, and subject.

Owners and administrators can use the existing provider operations. Only owners can list, assign, or revoke workspace memberships. Linked active instructors have a separate My Classes portal for their assigned sessions and attendance. Instructor and finance roles do not grant the administrator portal. Platform operator access is separate from these roles. Future guardian access can link the same global account to organization-scoped guardian profiles and individual student relationships, with enrollment determining class access.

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

### Direct Resend delivery

Set `GUARDIAN_MAIL_MODE=resend`, `RESEND_API_KEY` (sending access restricted to the verified sending domain), and `RESEND_FROM="ActivityOS <notifications@notify.anymanyclass.com>"` in `apps/api/.env`. Keep the invitation signing secret stable. Set `GUARDIAN_INVITATION_ORIGIN` to the HTTPS application origin. Local development alone permits `http://localhost:3000` when `WEB_ORIGIN` is exactly the same; such links work only on the computer running ActivityOS. No public tunnel is configured automatically.

Before enabling, inspect active, unaccepted, unrevoked, unexpired invitations and their outbox state. Switching modes does not resend accepted, expired, revoked, failed or previously dispatched invitations. Preview mode leaves the outbox untouched; older preview-dispatched rows are not automatically replayed. Use the explicit Resend invitation action when needed.

The existing leased outbox retries failures up to five attempts with exponential delay. Each invitation uses a stable Resend idempotency key, preventing a second email if the request succeeded but the response was lost. Because Resend retains keys for 24 hours, an unfinished attempt whose invitation is older than 23 hours is marked failed for administrator review instead of being sent again automatically. A deliberate resend creates a fresh invitation and invalidates its predecessor. The outbox's `delivered_at` records provider acceptance, not proof of inbox delivery; check Resend's delivery event separately. No API key or invitation token should be committed or logged.

### Notifications settings

Owners and administrators can open **Settings → Notifications** to view actual server readiness and sender configuration, pause/resume guardian invitation emails for their organization, and review paginated invitation activity. API keys and signing secrets are never returned to the browser. **Manage in Families** opens the existing resend/revoke workflows. Pausing leaves pending invitations queued and preserves existing parent access; a message already in progress can finish. Resuming a nonempty queue requires explicit confirmation, checked again by the API. Processed outbox records do not prove inbox delivery and can include historical preview-mode records. Guardian invitation delivery is independent of make-up booking email controls. Class reminders, timetable changes and payment reminders remain unimplemented.

### Parent Portal

Open **My Family** from the workspace menu after accepting a guardian invitation. Select a child to work in their organization. The dashboard lists upcoming classes for the next 30 days, official attendance totals, and upcoming replacement bookings. An Attending or Not attending response is separate from an absence notice and instructor-submitted attendance. Use **Attendance** to report an absence, review its policy outcome, and book or cancel eligible replacement classes.

Use **Account** to update your name and phone for the selected organization, and the Clerk profile menu for verified email and account security. Use **Settings** to save notification preferences. Booking confirmations and cancellations are sent only when Booking notifications is enabled in My Family Settings and the corresponding organization setting is enabled. Class reminders are delivered when the parent opts in and the organization enables them. The existing invitation delivery configuration is separate. **Policies** shows current class rules and recorded acknowledgments. **Contact** lists contact details published for your organization and class instructors. **Payments** is reserved for future billing.

### Make-up booking emails

Settings → Notifications has independent confirmation and cancellation controls. Both are on by default for new events, while each parent's existing `bookingNotifications` preference remains unchanged (off by default). Only guardians with accepted, enabled student access and an explicit booking-notification opt-in receive messages. There is no fallback to student email addresses or unaccepted guardian invitations.

A deferred trigger queues a frozen event snapshot in the booking transaction, after ledger posting. No old bookings are backfilled. Snapshots include replacement class, local time/timezone, instructor, location, cancellation reason and the actual credit outcome, including expiry, invalidation and negative-balance offsets. The worker suppresses obsolete confirmations, opted-out recipients and revoked access before sending. Disabling an organization control holds already queued messages but prevents new messages for that event type; resuming a nonempty queue requires confirmation.

Booking emails reuse the Resend transport and leased-outbox pattern. Workers retry up to five times, retain one idempotency key and immutable payload per recipient/event, and fail ambiguous deliveries after 23 hours from the first attempt rather than risk a duplicate outside Resend's 24-hour window. Settings shows paginated booking email activity and links to booking receipts. Processed indicates provider acceptance, not proof of inbox delivery. This release does not add manual/bulk replays, payment reminders or a public deployment.


## Class reschedule and cancellation emails

Settings → Notifications has independent **Class reschedules** and **Class cancellations** cards. The additive migration leaves both off until validation and a reviewed local enablement. Each guardian has a separate **Class reschedules and cancellations** opt-in in My Family → Settings, off by default; existing booking and reminder preferences are preserved. Legacy preference clients omit the new field without clearing it.

Only new changes to future saved sessions produce messages. Transactional capture covers explicit reschedules, in-place time edits, and cancellations of persisted recurring occurrences. The original occurrence’s effective section/enrollment cohort and actual confirmed make-up participants determine recipients. Siblings sharing a guardian receive one email per change. There is no historical backfill or student-email fallback. Unmaterialized projected occurrences do not independently produce emails; recurring series replacement currently explains cancellation of the old saved occurrences and directs guardians to the latest schedule.

The existing Resend transport, leased outbox, five-attempt retry limit, stable idempotency keys and 23-hour ambiguous-delivery cutoff are reused. Access, guardian opt-in and obsolete reschedules are checked before delivery. Pausing holds queued messages; resuming a nonempty queue requires confirmation. Class-change activity is paginated under Notifications; Processed means provider acceptance, not inbox delivery. Notification capture never changes attendance, credits, booking or capacity rules.


## Automatic class reminders

Settings → Notifications provides a **Class reminders** card with a 24-hour default and configurable timing from 1 to 168 hours. Guardians retain their existing **Class reminders** (`emailReminders`) opt-in in My Family; no guardian preferences are enabled automatically. The migration leaves organization delivery off for validation.

Turning on reminders or changing timing establishes a fresh activation boundary. Only future reminder times are eligible; paused reminders are not replayed. A running API scans every 15 seconds. A restart can catch up at most one hour after an eligible reminder time; reminders at or after class start are never sent. No external cron or new recurring-scheduling feature flag is required.

Recipients use effective section/enrollment participation plus confirmed make-up bookings, deduplicated per student and guardian. Recorded/acknowledged absences and current guardian declines are excluded. Before delivery, access, consent, enrollment, bookings and exact session details are checked again. Cancellations and obsolete reschedules suppress queued messages. One canonical occurrence can have only one attempted reminder per recipient; reschedules after an attempt use the separate class-change email flow instead of another reminder.

The existing Resend transport, leased outbox, five retries and stable idempotency keys are reused. Reminder history is immutable and paginated. Synthetic tests capture delivery without contacting real guardians. Reminders operate on saved one-time and materialized recurring sessions; pure schedule projections do not independently send mail. The API must remain running for local delivery. Existing attendance, credits, bookings and financial/recurrence settings are unchanged.


## Family directory

Families uses guardian contact cards with linked students, connection status and explicit Parent Portal switches. Access changes require confirmation and preserve relationship/primary-contact values. Search includes linked student names, guardian names and email; phone searches ignore punctuation and spaces. Organization-scoped pagination supports 10, 25 or 50 contacts with accurate counts and stable ordering. Search, invitation filters and paging remain in the URL; student-profile guardian lists keep independent filters. Reading the directory never creates invitations or changes access.


## Family onboarding and email visibility

Owners and Administrators can expand **Onboarding & emails** on a family card. It shows linked-student connection counts, last invitation state, read-only guardian opt-ins and organization delivery pauses, plus paginated invitation, booking, class-change and reminder activity. Parents keep control of their own preferences; they cannot use administrative family-notification endpoints. Reading this view never creates invitations or sends emails.

Sent means accepted by the email provider, not confirmed inbox delivery. Historical invitation records use Processed because they may include preview-mode processing. Failed messages allow one explicit manual retry after the five automatic attempts, only while the original provider deduplication window is still safe. Retry requires confirmation and a reusable command key; it keeps the original message, recipient, provider key, first-attempt time and attempt count. The server rechecks organization configuration, recipient access/consent, current booking/class eligibility and reminder timing. It rejects sent, suppressed, in-flight, stale or ambiguous-window messages and writes an attributed retry audit. An expired invitation can instead use the existing explicit Resend invitation workflow. No bulk replay is introduced.


## Organization setup and staff onboarding

New organization registration opens **Settings → Organization Setup**. The wizard derives readiness from saved profile details, active instructor profiles and logins, Class Groups and upcoming sessions, student enrollments, an effective organization policy, and delivery configuration. Explicit reviews are stored with a fingerprint of the reviewed evidence; incomplete steps cannot be marked reviewed or finished. Completion records an administrative setup milestone, not a public deployment or policy activation. Existing organizations can open the wizard without changing records. Country/currency/profile corrections are validated; billing history protects currency changes and timezone changes stay in the existing versioned timezone workflow.

**Settings → Users & Permissions** is owner-managed. Owners invite administrators or link an instructor invitation to an active instructor profile. Staff sign in through Clerk and must explicitly accept using the invited verified email. Invitations use a separate signed-token purpose, seven-day expiry, durable outbox, stable provider keys, bounded retries and an audited frozen organization name/origin for mail rendering. Revoke-and-reinvite retains prior invitation history. No instructors or staff invitations are created by migration, and existing memberships are not reassigned automatically.

A scoped instructor workspace provides upcoming/past assigned saved sessions and the existing attendance UI. Only dedicated instructor API routes admit that role. Attendance commands revalidate membership, active instructor binding and current session assignment inside the organization lock; the existing policy, feature guard, roster revisions, submitted-sheet protection, make-up attendance and credit reconciliation rules remain authoritative. Instructor attendance is attributed to the authenticated account. Billing, scheduling changes, policy configuration, family directories, staff management, manual credit reconciliation and other instructors’ sessions stay inaccessible. Finance-only access and ownership transfer are separate workflows.

Staff invitations use the configured application origin. Localhost invitations work only against the local application; public organization onboarding still requires public hosting, production Clerk configuration and published legal policies. Do not rotate the signing secret while invitations remain outstanding.
