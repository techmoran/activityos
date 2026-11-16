import { expect, test } from '@playwright/test';

function dateInZone(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function addDays(value: string, amount: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

test('provider calendar contains legacy generation and supports filtering, session edits, cancellation, rescheduling, and reload persistence', async ({ page }) => {
  const groupName = process.env.E14_TEST_GROUP_NAME ?? 'E1.4 Browser Lab';
  const timeZone = process.env.E14_TEST_TIMEZONE ?? 'America/Los_Angeles';
  const instructorName = process.env.E14_TEST_INSTRUCTOR_NAME ?? 'E1.4 Browser Instructor';
  const today = dateInZone(timeZone);
  const calendarWrites: string[] = [];
  const persistedSessionDetailReads: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/v1/class-sessions') && request.method() !== 'GET') calendarWrites.push(`${request.method()} ${url.pathname}`);
    if (request.method() === 'GET' && /^\/api\/v1\/class-sessions\/[0-9a-f-]{36}$/i.test(url.pathname)) persistedSessionDetailReads.push(url.pathname);
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/class-sessions');
  await expect(page.getByRole('heading', { name: 'Class Sessions' })).toBeVisible();
  await expect(page.getByText(`All dates and times shown in ${timeZone}`)).toBeVisible();
  await expect(page.locator('.calendar-day-header')).toHaveCount(7);
  const projectedCard = page.locator('.calendar-session-card.status-projected').filter({ hasText: groupName }).first();
  await expect(projectedCard).toBeVisible();
  await expect(projectedCard).toContainText('Recurring projection');

  const initialWeek = await page.locator('.session-week-controls h2').innerText();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.locator('.session-week-controls h2')).not.toHaveText(initialWeek);
  await page.getByRole('button', { name: 'Previous week' }).click();
  await page.getByRole('button', { name: 'Today' }).click();

  await page.getByRole('button', { name: 'List' }).click();
  const projectedRow = page.locator('.session-list-row').filter({ hasText: groupName }).filter({ hasText: 'Projected' }).first();
  await expect(projectedRow).toBeVisible();
  await projectedRow.getByRole('button', { name: 'Schedule details' }).click();
  const projectionDialog = page.getByRole('dialog');
  await expect(projectionDialog.getByRole('heading', { name: 'Recurring timetable entry' })).toBeVisible();
  await expect(projectionDialog.getByText('This is not a saved ClassSession and cannot be edited or cancelled as a dated session.')).toBeVisible();
  const scheduleManagementLink = projectionDialog.getByRole('link', { name: 'Manage recurring schedule' });
  await expect(scheduleManagementLink).toHaveAttribute('href', /\/class-groups\/[^#]+#recurring-schedules$/);
  expect(persistedSessionDetailReads).toHaveLength(0);
  await projectionDialog.getByRole('button', { name: 'Close' }).click();
  expect(calendarWrites).toHaveLength(0);
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.locator('.calendar-session-card.status-projected')).toBeVisible();
  await page.getByRole('button', { name: 'Previous week' }).click();
  expect(calendarWrites).toHaveLength(0);
  await page.getByRole('button', { name: 'Today' }).click();

  await page.getByRole('button', { name: 'List' }).click();
  await page.getByRole('button', { name: 'Week', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Generate Sessions' })).toHaveCount(0);
  await page.getByText('About bulk session generation', { exact: true }).click();
  await expect(page.getByText(/Bulk session generation is temporarily unavailable/)).toBeVisible();

  await page.getByRole('button', { name: 'List' }).click();
  await expect(page.locator('.session-list-row').filter({ hasText: groupName }).first()).toBeVisible();
  await page.locator('.session-filters select').nth(0).selectOption({ label: groupName });
  await page.locator('.session-filters select').nth(1).selectOption({ label: instructorName });
  await page.locator('.session-filters select').nth(2).selectOption('SCHEDULED');
  await expect(page.locator('.session-list-row').filter({ hasText: groupName }).first()).toBeVisible();

  const oneTimeDate = addDays(today, 1);
  await page.getByRole('button', { name: 'Schedule Class' }).click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('combobox', { name: 'Class Group', exact: true }).fill(groupName);
  await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: groupName, exact: true }).click();
  await createDialog.getByLabel('Date', { exact: true }).fill(oneTimeDate);
  await createDialog.getByRole('combobox', { name: 'Instructor', exact: true }).fill(instructorName);
  await page.getByRole('listbox', { name: 'Instructor suggestions' }).getByRole('option', { name: instructorName, exact: true }).click();
  await createDialog.getByLabel('Start Time hour').selectOption('11'); await createDialog.getByLabel('Start Time AM/PM').selectOption('AM');
  await createDialog.getByLabel('End Time hour').selectOption('12'); await createDialog.getByLabel('End Time AM/PM').selectOption('PM');
  const createResponse = page.waitForResponse((response) => response.url().endsWith('/api/v1/class-sessions') && response.request().method() === 'POST');
  await createDialog.getByRole('button', { name: 'Schedule Class', exact: true }).click();
  expect((await createResponse).status()).toBe(201);
  await expect(page.locator('.session-list-row').filter({ hasText: '11:00 AM' })).toBeVisible();

  const createdRow = page.locator('.session-list-row').filter({ hasText: '11:00 AM' });
  await createdRow.locator('.session-date-link').click();
  const detailsDialog = page.getByRole('dialog');
  await expect(detailsDialog.getByRole('heading', { name: groupName })).toBeVisible();
  await detailsDialog.getByRole('button', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog');
  await editDialog.getByLabel('Date', { exact: true }).fill(addDays(oneTimeDate, 1));
  await editDialog.getByLabel('Starts at').fill('13:00');
  await editDialog.getByLabel('Ends at').fill('14:00');
  const editResponse = page.waitForResponse((response) => response.url().includes('/api/v1/class-sessions/') && response.request().method() === 'PATCH');
  await editDialog.getByRole('button', { name: 'Save session' }).click();
  expect((await editResponse).status()).toBe(200);
  const editedRow = page.locator('.session-list-row').filter({ hasText: '1:00 PM' });
  await expect(editedRow).toBeVisible();

  await editedRow.locator('.session-date-link').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reschedule' }).click();
  const rescheduleDialog = page.getByRole('dialog');
  await rescheduleDialog.getByLabel('Date', { exact: true }).fill(addDays(oneTimeDate, 2));
  await rescheduleDialog.getByLabel('Starts at').fill('15:00');
  await rescheduleDialog.getByLabel('Ends at').fill('16:00');
  const rescheduleResponse = page.waitForResponse((response) => response.url().includes('/reschedule') && response.request().method() === 'POST');
  await rescheduleDialog.getByRole('button', { name: 'Create replacement' }).click();
  expect((await rescheduleResponse).status()).toBe(201);
  await expect(page.locator('.session-list-row').filter({ hasText: '3:00 PM' })).toBeVisible();

  await page.locator('.session-filters select').nth(2).selectOption('');
  await page.getByRole('button', { name: 'Schedule Class' }).click();
  const cancelTargetDate = addDays(oneTimeDate, 3);
  const secondCreate = page.getByRole('dialog');
  await secondCreate.getByRole('combobox', { name: 'Class Group', exact: true }).fill(groupName);
  await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: groupName, exact: true }).click();
  await secondCreate.getByLabel('Date', { exact: true }).fill(cancelTargetDate);
  await secondCreate.getByRole('combobox', { name: 'Instructor', exact: true }).fill(instructorName);
  await page.getByRole('listbox', { name: 'Instructor suggestions' }).getByRole('option', { name: instructorName, exact: true }).click();
  await secondCreate.getByLabel('Start Time hour').selectOption('9'); await secondCreate.getByLabel('Start Time AM/PM').selectOption('AM');
  await secondCreate.getByLabel('End Time hour').selectOption('10'); await secondCreate.getByLabel('End Time AM/PM').selectOption('AM');
  await secondCreate.getByRole('button', { name: 'Schedule Class', exact: true }).click();
  const cancelRow = page.locator('.session-list-row').filter({ hasText: '9:00 AM' });
  await expect(cancelRow).toBeVisible();
  await cancelRow.getByRole('button', { name: 'Cancel' }).click();
  const cancelDialog = page.getByRole('dialog');
  await cancelDialog.getByLabel('Reason').fill('Browser verification cancellation');
  const cancelResponse = page.waitForResponse((response) => response.url().endsWith('/cancel') && response.request().method() === 'POST');
  await cancelDialog.getByRole('button', { name: 'Confirm cancellation' }).click();
  expect((await cancelResponse).status()).toBe(201);
  await expect(page.locator('.session-list-row').filter({ hasText: '9:00 AM' }).getByText('Cancelled')).toBeVisible();

  await page.locator('.session-filters select').nth(2).selectOption('CANCELLED');
  await expect(page.locator('.session-list-row').filter({ hasText: 'Cancelled' })).toHaveCount(2);
  await page.reload();
  await page.getByRole('button', { name: 'List' }).click();
  await page.locator('.session-filters select').nth(2).selectOption('CANCELLED');
  await expect(page.locator('.session-list-row').filter({ hasText: 'Cancelled' })).toHaveCount(2);
  await page.locator('.session-filters select').nth(0).selectOption('');
  await page.locator('.session-filters select').nth(1).selectOption('');
  await page.locator('.session-filters select').nth(2).selectOption('');
  await expect(page.locator('.session-list-row').filter({ hasText: '3:00 PM' })).toBeVisible();
});
