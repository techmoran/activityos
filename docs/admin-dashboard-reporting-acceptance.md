# Admin dashboard and reporting acceptance

Sign in as an organization owner or administrator in the local app. Use an organization with known test data and repeat the empty-state checks with a newly created organization.

1. Open **Overview**. Compare active counts with the filtered directories. Follow the action-center links and verify that the destination opens with the matching filters. Open a class from Today’s Activity or Upcoming classes and use **Class Sessions → Take attendance** or **Attendance queue**.
2. Open **Reporting → Attendance**. Select a date range, student, instructor and class group. Verify submitted present and late marks count as attended, that excused marks are excluded from the rate, and that original and replacement classes link to the right records. Parent responses do not enter the calculation.
3. Open **Make-ups** or **Reporting → Make-ups**. Check that one entitlement has one row. Check Available, Booked, Completed and Expired filters. Book an available entitlement through the replacement dialog, then use Manage booking on its row.
4. Open **Reporting → Enrollment**. Compare effective starts and exits in the chosen period and current enrollment against class capacity. The trend shows recorded changes by month.
5. Open **Reporting → Financial Reports**. Compare issued non-void invoices, discounts, adjustments, and outstanding balances with Payments. Invoices use their earliest billing-period start or the run date for one-time charges. Collections follow payment and reversal dates. Unapplied payments count as cash and do not reduce an invoice balance.
6. Repeat the [Billing Phase 1 regression checks](billing-phase-1-acceptance.md).

The dashboard, financial and authorization fixtures and the attendance reporting suite passed against disposable PostgreSQL. The signed-in Clerk browser walkthrough is still pending. Browser automation covered access protection without a session.

## Notice Lifecycle regression

Billing checkpoint `2202dcb` reproduced the same 23 failures against a fresh PostgreSQL fixture database. Most cases used destinations in a different class group without make-up opt-in. The read-only digest rejected mixed-case billing table names, and the student cancellation fixture used a draft present mark that requires administrator review.

The updated fixtures use eligible sessions in separate sections of the same class group. They preserve seat contention, separate replacement attendance, level and expiry boundaries, and rollback checks. The digest still verifies every table. Cancellation tests cover both a draft absence eligible for cancellation and a present mark that blocks student cancellation. All 44 Notice Lifecycle tests passed with the existing business rules.
