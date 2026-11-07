import { expect, test } from '@playwright/test';

test('provider can initialize, mark, save, and submit a class session roster', async ({ page }) => {
  const snapshot: {
    initialized: boolean;
    session: { id: string; classGroupId: string; classGroup: { id: string; name: string }; instructorId: string; instructor: { id: string; firstName: string; lastName: string }; sessionDate: string; startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string; status: 'SCHEDULED'; origin: 'MANUAL_ONE_TIME'; recurringScheduleId: string | null };
    sheet: { id: string; status: 'DRAFT' | 'SUBMITTED'; rosterSnapshottedAt: string; revision: number; submittedAt: string | null; submittedByActorId: string | null };
    records: { id: string; studentId: string; student: { id: string; firstName: string; lastName: string }; enrollmentId: string; status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | null; arrivalAt: string | null }[];
    summary: { total: number; marked: number; unmarked: number };
  } = {
    initialized: true,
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
    if (request.method() === 'GET') return route.fulfill({ json: { data: snapshot } });
    if (request.method() === 'PATCH') {
      const payload = request.postDataJSON() as { updates: { recordId: string; status: string | null }[] };
      expect(payload.updates).toEqual([{ recordId: 'record-e2e', status: 'PRESENT' }]);
      snapshot.records[0].status = 'PRESENT';
      snapshot.summary = { total: 1, marked: 1, unmarked: 0 };
      snapshot.sheet.revision += 1;
      return route.fulfill({ json: { data: snapshot, changedCount: 1 } });
    }
    if (request.method() === 'POST' && request.url().endsWith('/submit')) {
      snapshot.sheet.status = 'SUBMITTED';
      snapshot.sheet.submittedAt = '2030-01-07T20:00:00.000Z';
      return route.fulfill({ status: 201, json: { data: snapshot, submitted: true } });
    }
    return route.fulfill({ status: 400, json: { error: { message: 'Unexpected attendance request.' } } });
  });

  await page.goto('/class-sessions/attendance-e2e-session/attendance');
  await expect(page.getByRole('heading', { name: 'E2E Dance Group' })).toBeVisible();
  await expect(page.getByText('Unmarked', { exact: true }).first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Attendance for Maya Patel' }).selectOption('PRESENT');
  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect(page.getByText('Draft attendance saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit Attendance' })).toBeEnabled();
  await page.getByRole('button', { name: 'Submit Attendance' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Submit attendance?' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm submission' }).click();
  await expect(page.getByText('Attendance submitted. The roster is now read-only.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Attendance for Maya Patel' })).toBeDisabled();
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
});
