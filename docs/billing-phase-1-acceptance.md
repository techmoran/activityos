# Billing Phase 1 regression checks

The checkpoint was verified with the disposable PostgreSQL billing integration suite and the billing configuration, parent workspace, and make-up booking web suites. The signed-in Clerk browser walkthrough remains outstanding. Use a test family and simulated payment references.

1. Open Settings → Billing Settings. Save the frequency, invoice timing, discounts, and Zelle instructions. Reload and verify the values.
2. Open Class Groups → a group → Billing & tuition. Save pricing and reload. Preview quarterly and semi-annual periods and check holidays, cancellations, and projected tuition.
3. Open Payments → Billing Accounts. Create a test family account and authorize a test guardian.
4. Open Payments → Invoices. Generate a consolidated draft, review discounts, save a manual adjustment, and issue the invoice.
5. Open Payments → Transactions. Record a simulated partial payment, verify the applied and unapplied amounts, then reverse it.
6. Sign in as the test guardian. Open My Family → student → Payments. Verify the invoice and its print view. Confirm a guardian without billing authorization cannot see the invoice.

Use the existing local authentication flow. Live email delivery and online payments are outside this walkthrough.
