import { expect, test } from '@playwright/test';

for (const mobile of [false, true]) {
  test.describe(mobile ? 'Touch calendar creation' : 'Desktop calendar creation', () => {
    test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, hasTouch: mobile, isMobile: mobile, timezoneId: 'Asia/Tokyo' });
    test('reuses the session form while preserving date, event clicks and explicit-save behavior', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-11-02T03:30:00.000Z'));
      const writes: { method: string; path: string; body: Record<string, string> }[] = [];
      let calendarReads = 0;
      const instructor = { id: 'instructor-test', firstName: 'Maya', lastName: 'Shah', status: 'ACTIVE', email: null, phone: null, classGroups: [] };
      const group = { id: 'group-test', name: 'Synthetic Calendar Group', status: 'ACTIVE', instructorId: instructor.id, instructor, recurringSchedules: [], capacity: 20, activeEnrollmentCount: 0 };
      const persisted = { id: 'session-test', entryType: 'PERSISTED', classGroupId: group.id, classGroup: group, instructorId: instructor.id, instructor, sessionDate: '2026-11-01', startTime: '09:00', endTime: '10:00', timeZone: 'America/Los_Angeles', startsAt: '2026-11-01T17:00:00.000Z', endsAt: '2026-11-01T18:00:00.000Z', status: 'SCHEDULED', recurringSchedule: null, cancellationReason: null, rescheduledFrom: null, rescheduledTo: null, history: [] };
      const projected = { ...persisted, id: 'projection-test', entryType: 'PROJECTED', scheduleId: 'schedule-test', scheduleVersionId: 'version-test', status: 'PROJECTED', startTime: '17:00', endTime: '18:00' };
      const entries = [persisted, projected];
      await page.route('**/api/v1/**', async (route) => {
        const req = route.request(); const url = new URL(req.url()); const path = url.pathname;
        if (req.method() !== 'GET') {
          const body = req.postDataJSON() as Record<string, string>;
          writes.push({ method: req.method(), path, body });
          if (req.method() === 'POST' && path === '/api/v1/class-sessions') {
            const created = { ...persisted, ...body, id: 'new-session-test' }; entries.push(created);
            return route.fulfill({ status: 201, json: { data: created } });
          }
          return route.fulfill({ status: 400, json: { error: { message: 'Unexpected write in isolated browser fixture.' } } });
        }
        if (path === '/api/v1/organization') return route.fulfill({ json: { data: { id: 'org-test', timezone: 'America/Los_Angeles' } } });
        if (path === '/api/v1/class-groups/lookup' || path === '/api/v1/instructors/lookup') {
          const data = path.includes('class-groups') ? [group] : [instructor];
          return route.fulfill({ json: { data, pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } } });
        }
        if (path === '/api/v1/class-sessions/calendar') {
          calendarReads += 1;
          return route.fulfill({ json: { data: { timeZone: 'America/Los_Angeles', entries, skippedOccurrences: [], pauseSuppressedOccurrences: [], unresolvedOccurrences: [], diagnostics: [] } } });
        }
        if (path === '/api/v1/class-sessions/session-test') return route.fulfill({ json: { data: persisted } });
        return route.fulfill({ status: 404, json: { error: { message: 'Unexpected read in browser fixture.' } } });
      });
      await page.goto('/class-sessions');
      const dateButton = page.getByRole('button', { name: 'Create session on November 1, 2026', exact: true });
      await expect(dateButton).toBeVisible();
      if (mobile) await dateButton.tap(); else { await dateButton.focus(); await dateButton.press('Enter'); }
      await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-11-01');
      await expect(page.getByLabel('Starts at', { exact: true })).toHaveValue('17:00');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      expect(writes).toEqual([]);

      const savedCard = page.locator('.calendar-session-card.status-scheduled');
      await savedCard.locator('strong').click();
      await expect(page.getByRole('dialog').getByRole('link', { name: 'Attendance' })).toHaveAttribute('href', '/class-sessions/session-test/attendance');
      await expect(page.getByRole('heading', { name: 'Create one-time session' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Close dialog' }).click();
      await page.locator('.calendar-session-card.status-projected').locator('strong').click();
      await expect(page.getByRole('heading', { name: 'Recurring timetable entry' })).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
      expect(writes).toEqual([]);

      const slot = page.getByRole('button', { name: 'Create session on November 1, 2026 at 8:00 AM (America/Los_Angeles)', exact: true });
      if (mobile) await slot.tap(); else await slot.click();
      await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-11-01');
      await expect(page.getByLabel('Starts at', { exact: true })).toHaveValue('08:00');
      await expect(page.getByLabel('Ends at', { exact: true })).toHaveValue('09:00');
      await page.getByLabel('Date', { exact: true }).fill('2026-10-31');
      await page.getByRole('combobox', { name: 'Class group', exact: true }).selectOption(group.id);
      await expect(page.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(instructor.id);
      const previousReads = calendarReads;
      await page.getByRole('button', { name: 'Save session' }).click();
      await expect(page.getByText('Session saved.', { exact: true })).toBeVisible();
      await expect.poll(() => calendarReads).toBeGreaterThan(previousReads);
      expect(writes).toEqual([{ method: 'POST', path: '/api/v1/class-sessions', body: { sessionDate: '2026-10-31', startTime: '08:00', endTime: '09:00', classGroupId: group.id, instructorId: instructor.id } }]);
      await expect(page.locator('.calendar-session-card.status-scheduled')).toHaveCount(2);
      await page.getByRole('button', { name: 'One-time Session' }).click();
      await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-11-01');
      await expect(page.getByLabel('Starts at', { exact: true })).toHaveValue('17:00');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      expect(writes).toHaveLength(1);
    });
  });
}
