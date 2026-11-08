import { expect, test } from '@playwright/test';

for (const viewport of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
test(`provider can initialize, autosave, and submit attendance (${viewport.name})`, async ({ page }) => {
  await page.setViewportSize(viewport);
  let patchCount = 0;
  let submitCount = 0;
  const snapshot: {
    initialized: boolean;
    session: { id: string; classGroupId: string; classGroup: { id: string; name: string }; instructorId: string; instructor: { id: string; firstName: string; lastName: string }; sessionDate: string; startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string; status: 'SCHEDULED'; origin: 'MANUAL_ONE_TIME'; recurringScheduleId: string | null };
    sheet: { id: string; status: 'DRAFT' | 'SUBMITTED'; rosterSnapshottedAt: string; revision: number; submittedAt: string | null; submittedByActorId: string | null };
    records: { id: string; studentId: string; student: { id: string; firstName: string; lastName: string }; enrollmentId: string; status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | null; arrivalAt: string | null }[];
    summary: { total: number; marked: number; unmarked: number };
  } = {
    initialized: false,
    session: {
      id: 'attendance-e2e-session', classGroupId: 'group-e2e', classGroup: { id: 'group-e2e', name: 'E2E Dance Group' },
      instructorId: 'instructor-e2e', instructor: { id: 'instructor-e2e', firstName: 'Asha', lastName: 'Rao' },
      sessionDate: '2030-01-07', startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles',
      startsAt: '2030-01-08T01:00:00.000Z', endsAt: '2030-01-08T02:00:00.000Z',
      status: 'SCHEDULED', origin: 'MANUAL_ONE_TIME', recurringScheduleId: null
    },
    sheet: { id: 'sheet-e2e', status: 'DRAFT', rosterSnapshottedAt: '2030-01-01T00:00:00.000Z', revision: 0, submittedAt: null, submittedByActorId: null },
    records: [{ id: 'record-e2e', studentId: 'student-e2e', student: { id: 'student-e2e', firstName: 'Maya', lastName: 'Patel' }, enrollmentId: 'enrollment-e2e', status: null, arrivalAt: null }],
    summary: { total: 1, marked: 0, unmarked: 1 }
  };

  await page.route('**/api/v1/class-sessions/attendance-e2e-session/attendance**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { data: snapshot.initialized ? snapshot : { ...snapshot, sheet: null, records: [], summary: { total: 0, marked: 0, unmarked: 0 } } } });
    if (request.method() === 'POST' && request.url().endsWith('/initialize')) {
      snapshot.initialized = true;
      return route.fulfill({ status: 201, json: { data: snapshot } });
    }
    if (request.method() === 'PATCH') {
      patchCount += 1;
      const payload = request.postDataJSON() as { updates: { recordId: string; status: string | null }[] };
      expect(payload.updates).toEqual([{ recordId: 'record-e2e', status: 'PRESENT' }]);
      snapshot.records[0].status = 'PRESENT';
      snapshot.summary = { total: 1, marked: 1, unmarked: 0 };
      snapshot.sheet.revision += 1;
      return route.fulfill({ json: { data: snapshot, changedCount: 1 } });
    }
    if (request.method() === 'POST' && request.url().endsWith('/submit')) {
      submitCount += 1;
      snapshot.sheet.status = 'SUBMITTED';
      snapshot.sheet.submittedAt = '2030-01-07T20:00:00.000Z';
      return route.fulfill({ status: 201, json: { data: snapshot, submitted: true } });
    }
    return route.fulfill({ status: 400, json: { error: { message: 'Unexpected attendance request.' } } });
  });

  await page.goto('/class-sessions/attendance-e2e-session/attendance');
  await expect(page.getByRole('heading', { name: 'E2E Dance Group' })).toBeVisible();
  await expect(page.getByText('Attendance has not been initialized')).toBeVisible();
  await page.getByRole('button', { name: 'Take Attendance' }).click();
  await expect(page.getByRole('button', { name: 'Save Draft' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Submit Attendance' })).toBeDisabled();
  const controls = page.getByRole('radiogroup', { name: 'Attendance for Maya Patel' });
  await controls.getByRole('radio', { name: 'Present' }).click();
  await expect(page.getByRole('button', { name: 'Submit Attendance' })).toBeDisabled();
  await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
  await expect(page.getByText('Ready to submit', { exact: true })).toBeVisible();
  expect(patchCount).toBe(1);
  await expect(page.getByRole('button', { name: 'Submit Attendance' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Submit Attendance' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Submit attendance?' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm submission' }).click();
  await expect(page.getByText('Attendance submitted. The roster is now read-only.')).toBeVisible();
  await expect(controls.getByRole('radio', { name: 'Present' })).toBeDisabled();
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
  expect(submitCount).toBe(1);
  await page.reload();
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit Attendance' })).toHaveCount(0);
});
}
