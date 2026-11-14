import { test, expect, type Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const evidence = process.env.ACTIVITYOS_CONTAINMENT_E2E;
const fixture = evidence ? JSON.parse(readFileSync(path.join(evidence, 'browser-fixture.json'), 'utf8')) : null;
const api = 'http://127.0.0.1:4547/api/v1';
test.skip(!evidence, 'Requires explicitly prepared isolated database and runtime.');
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ request }) => {
 expect(fixture.database).toMatch(/^activityos_8b2a_schedule_/);
 const result = await request.get(api + '/organization'); expect(result.status()).toBe(200); expect((await result.json()).data.id).toBe(fixture.org.id);
});
test.beforeEach(async ({ page, baseURL }) => {
 expect(baseURL).toBe('http://127.0.0.1:3447');
 await page.route('**/*', (route) => { if (['3000', '4000'].includes(new URL(route.request().url()).port)) throw Error('Protected original runtime forbidden'); return route.continue(); });
});
async function time(dialog: Locator, label: string, hour: string, minute: string, period: string) {
 await dialog.getByLabel(label + ' hour').selectOption(hour); await dialog.getByLabel(label + ' minute').selectOption(minute); await dialog.getByLabel(label + ' AM/PM').selectOption(period);
}
async function chooseGroup(dialog: Locator) {
 await dialog.getByRole('combobox', { name: 'Class group', exact: true }).selectOption(fixture.group.id);
 await expect(dialog.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(fixture.instructor.id);
}
test('toolbar and empty slot share context, summary, validation, focus and read-only cancellation', async ({ page }) => {
 const writes: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()); });
 await page.goto('/class-sessions'); const toolbar = page.getByRole('button', { name: 'Schedule Class', exact: true }); await toolbar.click();
 let dialog = page.getByRole('dialog'); await expect(dialog.getByRole('heading', { name: 'Schedule Class' })).toBeVisible();
 await expect(dialog.getByRole('radio', { name: 'One-time' })).toBeChecked(); await expect(dialog.getByRole('radio', { name: /Recurring/ })).toBeDisabled();
 await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByText('Choose an active class group.')).toBeVisible();
 await dialog.getByLabel('Class group search').fill('Bharatanatyam'); await expect(dialog.getByText('No matching options.')).toBeVisible();
 await dialog.getByLabel('Class group search').fill('Isolated Policy'); await chooseGroup(dialog); await time(dialog, 'Start Time', '4', '15', 'PM'); await time(dialog, 'End Time', '3', '15', 'PM');
 await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByText(/End time must be later/)).toBeVisible();
 await time(dialog, 'End Time', '5', '45', 'PM'); await expect(dialog.getByRole('region', { name: 'Schedule summary' })).toContainText('4:15 PM – 5:45 PM');
 await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(toolbar).toBeFocused();
 const slot = page.getByRole('button', { name: /Create session on .* at 8:00 AM/ }).first(); const label = await slot.getAttribute('aria-label'); await slot.click(); dialog = page.getByRole('dialog');
 await expect(dialog.getByLabel('Start Time hour')).toHaveValue('8'); await expect(dialog.getByLabel('Start Time AM/PM')).toHaveValue('AM'); await expect(dialog.getByLabel('End Time hour')).toHaveValue('9');
 expect(label).toContain('America/Los_Angeles'); await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).focus(); await page.keyboard.press('Tab'); await expect(dialog.getByRole('button', { name: 'Close Schedule Class' })).toBeFocused();
 await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); expect(writes).toEqual([]);
});
test('Class Group entry preselects group, creates one dated class and survives reload', async ({ page, request }) => {
 await page.goto('/class-groups/' + fixture.group.id); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click();
 const dialog = page.getByRole('dialog'); await expect(dialog.getByLabel('Class group', { exact: true })).toHaveValue(fixture.group.id); await expect(dialog.getByLabel('Instructor', { exact: true })).toHaveValue(fixture.instructor.id);
 await dialog.getByLabel('Date', { exact: true }).fill('2027-02-16'); await time(dialog, 'Start Time', '4', '15', 'PM'); await time(dialog, 'End Time', '5', '45', 'PM');
 const creates: string[] = []; page.on('request', (r) => { if (r.url() === api + '/class-sessions' && r.method() === 'POST') creates.push(r.url()); });
 const saved = page.waitForResponse((r) => r.url() === api + '/class-sessions' && r.request().method() === 'POST'); await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).dblclick();
 const response = await saved; expect(response.status()).toBe(201); const result = (await response.json()).data;
 expect(response.request().postDataJSON()).toEqual({ classGroupId: fixture.group.id, instructorId: fixture.instructor.id, sessionDate: '2027-02-16', startTime: '16:15', endTime: '17:45' });
 expect(creates).toHaveLength(1); expect(result.recurringSchedule).toBeNull(); expect(result.startsAt).toBe('2027-02-17T00:15:00.000Z'); expect(result.endsAt).toBe('2027-02-17T01:45:00.000Z');
 await page.getByRole('link', { name: 'View scheduled class' }).click(); await expect(page.getByRole('dialog').getByRole('heading', { name: fixture.group.name })).toBeVisible(); await page.reload(); await expect(page.getByRole('dialog').getByRole('heading', { name: fixture.group.name })).toBeVisible();
 expect((await request.get(api + '/class-sessions/' + result.id)).status()).toBe(200);
});
test('real API DST gap and repeated local time are never silently shifted; retry preserves inputs', async ({ page }) => {
 await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click(); const dialog = page.getByRole('dialog'); await chooseGroup(dialog);
 await dialog.getByLabel('Date', { exact: true }).fill('2027-03-14'); await time(dialog, 'Start Time', '2', '30', 'AM'); await time(dialog, 'End Time', '3', '30', 'AM');
 await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByRole('alert').filter({ hasText: /does not exist/ }).first()).toBeVisible(); await expect(dialog.getByLabel('Start Time hour')).toHaveValue('2');
 await dialog.getByLabel('Date', { exact: true }).fill('2027-11-07'); await time(dialog, 'Start Time', '1', '15', 'AM'); await time(dialog, 'End Time', '1', '45', 'AM');
 await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByLabel('Repeated local time')).toBeVisible(); await dialog.getByLabel('Repeated local time').selectOption('LATER');
 const saved = page.waitForResponse((r) => r.url() === api + '/class-sessions' && r.request().method() === 'POST'); await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click();
 const response = await saved; expect(response.status()).toBe(201); expect((await response.json()).data.startsAt).toBe('2027-11-07T09:15:00.000Z'); await expect(dialog).toHaveCount(0); await expect(page.getByText('Class scheduled successfully.')).toBeVisible();
});
test('mobile shared dialog fits the viewport and recurring stays unavailable', async ({ page }) => {
 await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click(); const dialog = page.getByRole('dialog'); await chooseGroup(dialog);
 const bounds = await dialog.boundingBox(); expect(bounds!.width).toBeLessThanOrEqual(390); expect(bounds!.x).toBeGreaterThanOrEqual(0);
 await expect(dialog.getByRole('radio', { name: /Recurring/ })).toBeDisabled(); await page.screenshot({ path: path.join(evidence!, 'schedule-class-mobile.png'), fullPage: true }); await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
});
