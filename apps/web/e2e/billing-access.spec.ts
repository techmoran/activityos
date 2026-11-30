import { expect, test } from '@playwright/test';

test('billing pages require a session and the API denies anonymous financial reads', async ({page, request}) => {
  for (const path of ['/payments?tab=invoices', '/settings/holiday-calendar', '/settings/billing-settings', '/family']) {
    const response = await page.goto(path);
    expect(response?.ok()).toBeTruthy();
    await expect(page).toHaveURL(/\/sign-in(?:[/?]|$)/);
  }
  const result = await request.get('http://127.0.0.1:4000/api/v1/billing/overview');
  expect(result.status()).toBe(401);
  expect(result.headers()['cache-control']).toContain('no-store');
});
