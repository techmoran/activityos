import React from 'react';
export const metadata = { title: 'Privacy Notice' };

export default function TestPrivacyPage() {
  return <>
    <h1>Privacy Notice</h1>
    <p>Version: <strong>uat-2026-12-13</strong> · Updated December 13, 2026</p>
    <p>This notice covers the ActivityOS invite-only acceptance-testing environment, operated by the ActivityOS project administrator who invited you. It does not cover a future production service. Use synthetic student and family information.</p>
    <h2>Information used during testing</h2>
    <ul><li>Account details needed for authentication, such as your email, account identifier and any profile information supplied through your chosen sign-in method.</li>
      <li>Organization memberships, roles and test records you enter, including schedules, attendance, make-up credits, bookings and notification preferences.</li>
      <li>Operational and security information, such as request times, IP addresses, errors and audit events. Authentication uses cookies and related browser storage; ActivityOS also stores your selected workspace in browser storage.</li>
      <li>Invitation and notification delivery information if an explicitly agreed email test is enabled.</li></ul>
    <h2>Purpose and access</h2>
    <p>This information is used to authenticate testers, enforce organization and role permissions, operate the test workflows, troubleshoot problems and evaluate the application. Authorized organization users can access records permitted by their roles. The project administrator can access data needed to administer and support the test environment. Do not put personal information in free-text test records.</p>
    <h2>Service providers</h2>
    <p>Microsoft Azure hosts the test application and its database in the United States. Clerk provides authentication through a separate test application. If application email testing is enabled, Resend processes the recipient and message information needed to deliver those emails. Application email delivery starts paused; authentication emails from Clerk are separate.</p>
    <p>These providers process information under their own applicable terms and privacy notices: <a href="https://privacy.microsoft.com/privacystatement">Microsoft</a>, <a href="https://clerk.com/legal/privacy">Clerk</a> and <a href="https://resend.com/legal/privacy-policy">Resend</a>. Their processing locations and retention practices may differ from the Azure database location.</p>
    <h2>Storage, retention and requests</h2>
    <p>The Azure test database and credentials are separate from the local development environment. Access controls and encrypted connections help protect data, but no system is risk-free. Test records may be retained while testing and troubleshooting continue, and may be removed when the environment is retired. Backups and provider security logs can remain until their configured retention periods expire.</p>
    <p>Contact the administrator who invited you to request access, correction or deletion of your test information, or to stop participating. Requests concerning Clerk account information may also require action in Clerk. Do not submit sensitive records while a request is being reviewed.</p>
    <h2>Children and changes</h2>
    <p>This environment is for adult testers. Do not create child accounts or upload real children’s records. If such information is entered accidentally, notify the inviting administrator promptly so it can be assessed and removed safely. Changes to this notice will have a new version date for review.</p>
  </>;
}
