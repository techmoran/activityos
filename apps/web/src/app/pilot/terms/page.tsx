import React from 'react';
export const metadata = { title: 'Test Terms' };

export default function TestTermsPage() {
  return <>
    <h1>Test Terms</h1>
    <p>Version: <strong>uat-2026-12-13</strong> · Updated December 13, 2026</p>
    <p>These terms describe the ActivityOS invite-only acceptance-testing environment. It is provided for evaluating scheduling, attendance, make-up bookings and onboarding. It is not a production school service.</p>
    <h2>Who may use this environment</h2>
    <p>Access is for invited adult testers and authorized organization administrators, instructors and guardians. Creating a sign-in account does not by itself grant access to an organization. Do not invite children to create accounts in this test environment.</p>
    <h2>Use test information</h2>
    <p>Use synthetic students, families, sessions and financial examples. Use your own authorized contact details only where needed for sign-in or an explicitly agreed notification test. Do not upload real student records, children’s personal information, payment-card details, medical information or other sensitive records.</p>
    <h2>Safe testing</h2>
    <p>Keep your account secure and use only the organizations and records you are authorized to access. Do not share invitation links, attempt to access another organization’s data, or disrupt the service. Report suspected security issues privately to the administrator who invited you.</p>
    <h2>Availability and test results</h2>
    <p>Features may change, access may be paused or withdrawn, and test records may be removed as testing ends. Keep your real operational records elsewhere. Attendance, credits, invoices and bookings entered here are test results and must not be relied on to run classes, collect payments or make decisions about students.</p>
    <h2>Notifications and feedback</h2>
    <p>Application email delivery starts paused. If notification testing is enabled, use only agreed recipients and respect their notification preferences. Feedback is optional; avoid including personal or sensitive information in screenshots and issue reports.</p>
    <h2>Privacy, changes and contact</h2>
    <p>Read the <a href="/pilot/privacy">Privacy Notice</a> for how test information and account data are handled. Contact the administrator who invited you to ask questions, report a problem or end your participation. Changes to these terms will have a new version date for review.</p>
  </>;
}
