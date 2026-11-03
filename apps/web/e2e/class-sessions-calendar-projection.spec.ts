import { expect, test } from '@playwright/test';

test('calendar shows read-only recurring projections and opens their schedule management route', async ({ page }) => {
  const writes: string[] = [];
  const sessionDetails: string[] = [];
  let calendarReads = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/api/v1/class-sessions')) return;
    if (request.method() !== 'GET') writes.push(`${request.method()} ${url.pathname}`);
    if (request.method() === 'GET' && url.pathname === '/api/v1/class-sessions/calendar') calendarReads += 1;
    if (request.method() === 'GET' && /^\/api\/v1\/class-sessions\/[0-9a-f-]{36}$/i.test(url.pathname)) sessionDetails.push(url.pathname);
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/class-sessions');
  await expect(page.getByRole('heading', { name: 'Class Sessions' })).toBeVisible();
  await expect(page.locator('.calendar-day-header')).toHaveCount(7);
  await expect(page.locator('.session-zone-note')).toContainText('America/Los_Angeles');

  const projection = page.locator('.calendar-session-card.status-projected').first();
  for (let week = 0; week < 12; week += 1) {
    if (await projection.count()) break;
    const loadedWeek = page.waitForResponse((response) => response.url().includes('/api/v1/class-sessions/calendar?'));
    await page.getByRole('button', { name: 'Next week' }).click();
    await loadedWeek;
  }
  await expect(projection).toBeVisible();
  await expect(projection).toContainText('Recurring projection');
  const projectedGroup = await projection.locator('strong').innerText();
  await projection.click();
  const details = page.getByRole('dialog');
  await expect(details.getByRole('heading', { name: 'Recurring timetable entry' })).toBeVisible();
  await expect(details.getByText('This is not a saved ClassSession and cannot be edited or cancelled as a dated session.')).toBeVisible();
  await expect(details.getByRole('link', { name: 'Manage recurring schedule' })).toHaveAttribute('href', /\/class-groups\/[^#]+#recurring-schedules$/);
  await details.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'List' }).click();
  await expect(page.locator('.session-list-row').filter({ hasText: projectedGroup }).filter({ hasText: 'Projected' }).first()).toBeVisible();
  const beforeNavigationReads = calendarReads;
  const nextCalendarRead = page.waitForResponse((response) => response.url().includes('/api/v1/class-sessions/calendar?'));
  await page.getByRole('button', { name: 'Next week' }).click();
  await nextCalendarRead;
  await expect.poll(() => calendarReads).toBeGreaterThan(beforeNavigationReads);
  expect(writes).toEqual([]);
  expect(sessionDetails).toEqual([]);
});
