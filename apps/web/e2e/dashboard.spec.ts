import { expect, test } from '@playwright/test';

const dashboardSummary = {
  organization: { name: 'Demo Dance Academy', timezone: 'America/Los_Angeles' },
  counts: { students: 25, classGroups: 3, instructors: 4 },
  weeklySchedule: { startDate: '2026-11-02', endDate: '2026-11-08', timeZone: 'America/Los_Angeles', count: 11 },
  todayActivity: { localDate: '2026-11-06', timeZone: 'America/Los_Angeles', entries: [] }
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/dashboard/summary', (route) => route.fulfill({ json: { data: dashboardSummary } }));
  await page.route('**/api/v1/instructors**', (route) => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/class-groups**', (route) => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/organization', (route) => route.fulfill({ json: { data: { id: 'org-1', name: 'Demo Dance Academy', timezone: 'America/Los_Angeles' } } }));
  await page.route('**/api/v1/class-sessions/calendar**', (route) => route.fulfill({ json: { data: { timeZone: 'America/Los_Angeles', entries: [], skippedOccurrences: [], pauseSuppressedOccurrences: [], unresolvedOccurrences: [], diagnostics: [] } } }));
});

test('overview quick actions open existing creation workflows', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Needs Your Attention' })).toBeVisible();
  await page.getByRole('button', { name: 'Add student', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Add a student' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: /Add instructor/ }).click();
  await expect(page.getByRole('dialog', { name: 'Add instructor' })).toBeVisible();

  await page.goto('/');
  await page.getByRole('link', { name: /Schedule a class/ }).click();
  await expect(page.getByRole('heading', { name: 'Create one-time session' })).toBeVisible();
});
