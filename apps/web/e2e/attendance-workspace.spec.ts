import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) test(`attendance workspace navigation, URL filters and confirmation (${width}px)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const writes: string[] = [];
  const group = { id: 'synthetic-group', name: 'Synthetic Weekly Class' };
  let reads = 0;
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() !== 'GET') writes.push(url.pathname);
    if (url.pathname.endsWith('/lookup')) return route.fulfill({ json: { data: [group], pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } } });
    if (url.pathname.endsWith('/materialize')) return route.fulfill({ status: 409, json: { error: { message: 'This occurrence changed. Refresh the workspace.' } } });
    if (url.pathname === '/api/v1/attendance/workspace') {
      reads++;
      const entry = { id: 'occurrence:synthetic:2030-01-07', entryType: 'PROJECTED', sessionId: null, classGroup: group, instructor: { id: 'teacher', name: 'Effective Teacher' }, sessionDate: '2030-01-07', startTime: '10:00', endTime: '11:00', startsAt: '2030-01-07T18:00:00Z', endsAt: '2030-01-07T19:00:00Z', timeZone: 'America/Los_Angeles', scheduleStatus: 'SCHEDULED', attendanceState: null, markedCount: null, totalCount: null, timing: 'UPCOMING', needsAttention: false, bucket: 'PROJECTED', action: 'MATERIALIZE', replacementSessionId: null, rescheduledFromSessionId: null, materialization: { classGroupId: group.id, scheduleId: 'schedule', sessionDate: '2030-01-07', scheduleVersionId: 'version', timezoneVersionId: 'timezone', instructorAssignmentId: 'assignment' } };
      return route.fulfill({ json: { data: { organization: { id: 'synthetic', name: 'Synthetic Academy', timezone: entry.timeZone }, timeZone: entry.timeZone, range: { fromDate: url.searchParams.get('fromDate') ?? '2030-01-07', toDate: url.searchParams.get('toDate') ?? '2030-01-07' }, asOf: '2030-01-07T17:00:00Z', entries: [entry], summary: { scope: 'COMPLETE_FILTERED_DATASET', total: 1, buckets: { PROJECTED: 1 }, needsAttentionCount: 0, draftCount: 0, submittedCount: 0 }, pagination: { page: 1, pageSize: Number(url.searchParams.get('pageSize') ?? 25), totalRecords: 1, totalPages: 1 }, diagnostics: [] } } });
    }
    return route.fulfill({ status: 404, json: { error: { message: 'Unexpected mock request' } } });
  });
  await page.goto('/attendance/operations?keep=yes');
  await expect(page.getByRole('heading', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(page.getByText('Effective Teacher')).toBeVisible();
  await expect(page.getByText('Projected · Not saved', { exact: false })).toBeVisible(); expect(writes).toEqual([]);
  await page.getByLabel('Source', { exact: true }).selectOption('PROJECTED'); await expect(page).toHaveURL(/entryType=PROJECTED/); expect(new URL(page.url()).searchParams.get('keep')).toBe('yes');
  await page.getByRole('button', { name: 'This week', exact: true }).click(); await expect(page).toHaveURL(/fromDate=/);
  await page.getByLabel('Rows per page').selectOption('10'); await expect(page).toHaveURL(/pageSize=10/);
  await page.reload(); await expect(page.getByLabel('Source', { exact: true })).toHaveValue('PROJECTED'); await expect(page.getByLabel('Rows per page')).toHaveValue('10');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Take Attendance', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Confirm and open attendance' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('This occurrence changed.');
  await expect(page.getByRole('button', { name: 'Confirm and open attendance' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Refresh workspace' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); expect(writes).toHaveLength(1); expect(reads).toBeGreaterThan(2);
  if (width === 390) await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('link', { name: 'Attendance', exact: true })).toHaveClass(/active/);
});
