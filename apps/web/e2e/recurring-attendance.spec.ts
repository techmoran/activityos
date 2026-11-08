import { expect, test } from '@playwright/test';

for (const scenario of ['new', 'existing', 'lost-response', 'paused', 'rescheduled'] as const) {
  test(`recurring attendance materialization: ${scenario}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-02T03:30:00.000Z'));
    const instructor = { id: 'instructor-synthetic', firstName: 'Maya', lastName: 'Shah', status: 'ACTIVE' };
    const group = { id: 'group-synthetic', name: 'Synthetic Recurring Class', status: 'ACTIVE' };
    const projection = { id: 'projection:synthetic:2026-11-01', entryType: 'PROJECTED', scheduleId: 'schedule-synthetic', scheduleVersionId: 'version-synthetic', timezoneVersionId: 'timezone-synthetic', instructorAssignmentId: 'assignment-synthetic', classGroupId: group.id, instructorId: instructor.id, classGroup: group, instructor, sessionDate: '2026-11-01', startTime: '10:00', endTime: '11:00', startsAt: '2026-11-01T18:00:00.000Z', endsAt: '2026-11-01T19:00:00.000Z', timeZone: 'America/Los_Angeles', status: 'PROJECTED' };
    const savedSession = { ...projection, id: 'saved-recurring-session', entryType: 'PERSISTED', status: scenario === 'rescheduled' ? 'CANCELLED' : 'SCHEDULED', origin: 'GENERATED', recurringScheduleId: projection.scheduleId, recurringSchedule: { id: projection.scheduleId }, cancellationReason: null, rescheduledFrom: null, rescheduledTo: scenario === 'rescheduled' ? { id: 'replacement-session', sessionDate: '2026-11-02' } : null, history: [] };
    const attendance = {
      initialized: false,
      session: savedSession,
      sheet: { id: 'sheet-synthetic', status: 'DRAFT', revision: 0, rosterSnapshottedAt: '2026-11-01T17:00:00.000Z', submittedAt: null as string | null, submittedByActorId: null },
      records: [{ id: 'record-synthetic', studentId: 'student-synthetic', student: { id: 'student-synthetic', firstName: 'Anjali', lastName: 'Patel' }, enrollmentId: 'historical-enrollment-synthetic', status: null as string | null, arrivalAt: null }],
      summary: { total: 1, marked: 0, unmarked: 1 }
    };
    let materialized = scenario === 'existing'; let materializations = 0; let creations = 0; let calendarReads = 0;
    const writes: string[] = [];
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request(); const path = new URL(req.url()).pathname;
      if (req.method() !== 'GET') writes.push(path);
      if (path.endsWith('/materialize')) {
        materializations += 1;
        expect(req.postDataJSON()).toEqual({ sourceOccurrenceDate: projection.sessionDate, expectedScheduleVersionId: projection.scheduleVersionId, expectedTimezoneVersionId: projection.timezoneVersionId, expectedInstructorAssignmentId: projection.instructorAssignmentId });
        if (scenario === 'paused') return route.fulfill({ status: 409, json: { error: { message: 'This recurring date is paused. Refresh the calendar.', reasonCode: 'PAUSED' } } });
        const created = !materialized; if (created) creations += 1; materialized = true;
        if (scenario === 'lost-response' && materializations === 1) return route.abort('failed');
        return route.fulfill({ status: created ? 201 : 200, json: { data: { session: savedSession, created } } });
      }
      if (path === '/api/v1/organization') return route.fulfill({ json: { data: { id: 'org-synthetic', timezone: 'America/Los_Angeles' } } });
      if (path === '/api/v1/class-sessions/calendar') {
        calendarReads += 1;
        // Start with a stale projection even when another administrator has already saved it.
        return route.fulfill({ json: { data: { timeZone: 'America/Los_Angeles', entries: [projection], skippedOccurrences: [], pauseSuppressedOccurrences: [], unresolvedOccurrences: [], diagnostics: [] } } });
      }
      if (path.includes('/lookup')) return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } } });
      if (path === '/api/v1/class-sessions/saved-recurring-session/attendance/initialize') { attendance.initialized = true; return route.fulfill({ status: 201, json: { data: attendance } }); }
      if (path === '/api/v1/class-sessions/saved-recurring-session/attendance/submit') { attendance.sheet.status = 'SUBMITTED'; attendance.sheet.submittedAt = '2026-11-01T20:00:00.000Z'; attendance.sheet.revision += 1; return route.fulfill({ status: 201, json: { data: attendance } }); }
      if (path === '/api/v1/class-sessions/saved-recurring-session/attendance') {
        if (req.method() === 'PATCH') {
          expect(req.postDataJSON()).toEqual({ updates: [{ recordId: 'record-synthetic', status: 'PRESENT' }] }); attendance.records[0].status = 'PRESENT'; attendance.sheet.revision += 1; attendance.summary = { total: 1, marked: 1, unmarked: 0 };
        }
        return route.fulfill({ json: { data: attendance.initialized ? attendance : { ...attendance, sheet: null, records: [], summary: { total: 0, marked: 0, unmarked: 0 } } } });
      }
      return route.fulfill({ status: 404, json: { error: { message: 'Unexpected synthetic fixture request.' } } });
    });
    await page.goto('/class-sessions'); await page.locator('.calendar-session-card.status-projected').click();
    await page.getByRole('button', { name: 'Take Attendance' }).click();
    await expect(page.getByRole('heading', { name: 'Save this occurrence for attendance?' })).toBeVisible(); expect(writes).toEqual([]);
    await page.getByRole('button', { name: 'Confirm and open attendance' }).click();
    if (scenario === 'paused') {
      await expect(page.getByRole('button', { name: 'Refresh calendar' })).toBeVisible(); expect(materializations).toBe(1);
      const reads = calendarReads; await page.getByRole('button', { name: 'Refresh calendar' }).click(); await expect.poll(() => calendarReads).toBeGreaterThan(reads); expect(creations).toBe(0); expect(attendance.initialized).toBe(false); return;
    }
    if (scenario === 'rescheduled') {
      await expect(page.getByRole('link', { name: 'View replacement attendance' })).toHaveAttribute('href', '/class-sessions/replacement-session/attendance');
      await expect(page).toHaveURL(/\/class-sessions$/); expect(attendance.initialized).toBe(false); return;
    }
    if (scenario === 'lost-response') {
      await expect(page.getByRole('button', { name: 'Confirm and open attendance' })).toBeEnabled();
      await page.getByRole('button', { name: 'Confirm and open attendance' }).click(); expect(materializations).toBe(2);
    }
    await expect(page).toHaveURL(/\/class-sessions\/saved-recurring-session\/attendance$/);
    await expect(page.getByText('Attendance has not been initialized')).toBeVisible(); expect(attendance.initialized).toBe(false);
    await page.getByRole('button', { name: 'Take Attendance' }).click();
    await page.getByRole('radiogroup', { name: 'Attendance for Anjali Patel' }).getByRole('radio', { name: 'Present' }).click();
    await expect(page.getByText('Ready to submit', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Submit Attendance' }).click(); await page.getByRole('button', { name: 'Confirm submission' }).click();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
    await page.reload(); await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
    expect(creations).toBe(scenario === 'existing' ? 0 : 1);
    expect(writes.some((path) => path === '/api/v1/class-sessions' || path.endsWith('/generate'))).toBe(false);
    expect(materializations).toBe(scenario === 'lost-response' ? 2 : 1);
  });
}
