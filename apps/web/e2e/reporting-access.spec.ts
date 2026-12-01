import {expect, test} from '@playwright/test';

test('dashboard and reporting data require an authorized workspace', async ({page, request}) => {
  for (const route of ['/', '/make-ups', '/reporting/attendance', '/reporting/enrollment', '/reporting/financial']) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/sign-in(?:[/?]|$)/);
  }
  for (const path of ['dashboard', 'make-ups', 'enrollment', 'financial']) {
    const response = await request.get('http://127.0.0.1:4000/api/v1/reporting/' + path);
    expect(response.status()).toBe(401);
    expect(response.headers()['cache-control']).toContain('no-store');
  }
});
