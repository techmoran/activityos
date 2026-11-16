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
 await dialog.getByRole('combobox', { name: 'Class Group', exact: true }).click();
 await dialog.page().getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true }).click();
 await expect(dialog.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(`${fixture.instructor.firstName} ${fixture.instructor.lastName}`);
}
test('toolbar and empty slot share context, summary, validation, focus and read-only cancellation', async ({ page }) => {
 const writes: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()); });
 await page.goto('/class-sessions'); const toolbar = page.getByRole('button', { name: 'Schedule Class', exact: true }); await toolbar.click();
 let dialog = page.getByRole('dialog'); await expect(dialog.getByRole('heading', { name: 'Schedule Class' })).toBeVisible();
 await expect(dialog.getByRole('group', { name: 'Schedule type' })).toContainText('One-time'); await expect(dialog.getByText('Recurring · Coming soon')).toHaveAttribute('aria-disabled', 'true');
 await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByText('Select a class from the suggestions.')).toBeVisible();
 await dialog.getByRole('combobox', { name: 'Class Group', exact: true }).fill('Bharatanatyam'); await expect(page.getByText('No matching results.')).toBeVisible();
 await dialog.getByRole('combobox', { name: 'Class Group', exact: true }).fill('Isolated Policy'); await chooseGroup(dialog); await time(dialog, 'Start Time', '4', '15', 'PM'); await time(dialog, 'End Time', '3', '15', 'PM');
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
 const dialog = page.getByRole('dialog'); await expect(dialog.getByRole('combobox', { name: 'Class Group', exact: true })).toHaveValue(fixture.group.name); await expect(dialog.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(`${fixture.instructor.firstName} ${fixture.instructor.lastName}`);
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
 await expect(dialog.getByText('Recurring · Coming soon')).toHaveAttribute('aria-disabled', 'true'); await page.screenshot({ path: path.join(evidence!, 'schedule-class-mobile.png'), fullPage: true }); await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('autocomplete clears identity, rejects free text, selects by keyboard and Escape first closes suggestions', async ({ page }) => {
 const writes: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()); });
 await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click(); const dialog = page.getByRole('dialog');
 const field = dialog.getByRole('combobox', { name: 'Class Group', exact: true }); await field.fill('iSoLaTeD');
 await expect(dialog.page().getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true })).toBeVisible();
 await field.press('ArrowDown'); await field.press('Enter'); await expect(field).toHaveValue(fixture.group.name);
 await field.fill('unselected text'); await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByText('Select a class from the suggestions.')).toBeVisible(); expect(writes).toEqual([]);
 await dialog.getByRole('button', { name: 'Clear Class Group' }).click(); await expect(field).toHaveValue(''); await expect(dialog.page().getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true })).toBeVisible();
 await field.press('Escape'); await expect(dialog).toBeVisible(); await expect(field).toHaveAttribute('aria-expanded', 'false'); await field.press('Escape'); await expect(dialog).toHaveCount(0); expect(writes).toEqual([]);
});

test('touch can select a suggestion in the shared mobile dialog', async ({ browser }) => {
 const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const page = await context.newPage();
 await page.route('**/*', (route) => { if (['3000', '4000'].includes(new URL(route.request().url()).port)) throw Error('Protected runtime forbidden'); return route.continue(); });
 const writes: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()); });
 await page.goto('http://127.0.0.1:3447/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).tap(); const dialog = page.getByRole('dialog');
 await dialog.getByRole('combobox', { name: 'Class Group', exact: true }).tap(); await dialog.page().getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true }).tap();
 await expect(dialog.getByRole('combobox', { name: 'Class Group', exact: true })).toHaveValue(fixture.group.name);
 await expect(dialog.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(`${fixture.instructor.firstName} ${fixture.instructor.lastName}`);
 await page.screenshot({ path: path.join(evidence!, 'autocomplete-mobile.png'), fullPage: true }); await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap(); expect(writes).toEqual([]); await context.close();
});

test('bounded real lookups page and search beyond the first25 without cross-organization options', async ({ page }) => {
 const writes: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()); });
 await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click(); const dialog = page.getByRole('dialog'); const field = dialog.getByRole('combobox', { name: 'Class Group', exact: true });
 await field.click(); await expect(dialog.page().getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true })).toBeVisible(); expect(await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option').count()).toBeLessThanOrEqual(25);
 await field.press('PageDown'); await expect(page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.extraTargetGroup.name, exact: true })).toBeVisible(); expect(await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option').count()).toBeLessThanOrEqual(25);
 await field.fill(fixture.extraTargetGroup.name.toUpperCase()); await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.extraTargetGroup.name, exact: true }).click();
 const instructor = dialog.getByRole('combobox', { name: 'Instructor', exact: true }); await instructor.fill(fixture.extraTargetInstructor.lastName.toLowerCase());
 const teacher = `${fixture.extraTargetInstructor.firstName} ${fixture.extraTargetInstructor.lastName}`; await page.getByRole('listbox', { name: 'Instructor suggestions' }).getByRole('option', { name: teacher, exact: true }).click(); await expect(instructor).toHaveValue(teacher);
 await field.fill('Bharatanatyam'); await expect(page.getByText('No matching results.')).toBeVisible(); await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); expect(writes).toEqual([]);
});
