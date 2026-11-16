import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const evidence = process.env.ACTIVITYOS_CONTAINMENT_E2E;
const fixture = evidence ? JSON.parse(readFileSync(path.join(evidence, 'browser-fixture.json'), 'utf8')) : null;
const api = 'http://127.0.0.1:4547/api/v1';
test.skip(!evidence, 'Requires an explicitly prepared isolated database and runtime.');
test.beforeAll(async ({ request }) => {
 expect(fixture.database).toMatch(/^activityos_8b2a_schedule_/); const org = await request.get(api + '/organization'); expect(org.status()).toBe(200); expect((await org.json()).data.id).toBe(fixture.org.id);
});
test.beforeEach(async ({ page, baseURL }) => {
 expect(baseURL).toBe('http://127.0.0.1:3447'); await page.route('**/*', (route) => {
  if (['3000', '4000'].includes(new URL(route.request().url()).port)) throw Error('Original runtime forbidden'); return route.continue();
 });
});
function contrast(a: string, b: string) {
 const luminance = (value: string) => { const s = value.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((n) => { const x = n / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * s[0] + .7152 * s[1] + .0722 * s[2]; };
 const levels = [luminance(a), luminance(b)].sort((x, y) => x - y); return (levels[1] + .05) / (levels[0] + .05);
}
for (const [name, width, height, touch] of [['desktop', 1440, 1000, false], ['laptop', 1024, 800, false], ['tablet', 768, 1024, true], ['mobile', 390, 844, true]] as const) {
 test(`popup never covers actions and placeholder/error contrast passes: ${name}`, async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch }); const page = await context.newPage();
  await page.route('**/*', (route) => { if (['3000', '4000'].includes(new URL(route.request().url()).port)) throw Error('Original forbidden'); if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) throw Error('No mutations in responsive check'); return route.continue(); });
  await page.goto('http://127.0.0.1:3447/class-sessions'); const launch = page.getByRole('button', { name: 'Schedule Class', exact: true }); await launch.click(); const dialog = page.getByRole('dialog');
  const field = dialog.getByRole('combobox', { name: 'Class Group', exact: true }); await expect(field).toBeFocused();
  const colors = await field.evaluate((el) => ({ placeholder: getComputedStyle(el, '::placeholder').color, background: getComputedStyle(el).backgroundColor, selected: getComputedStyle(el).color }));
  expect(contrast(colors.placeholder, colors.background)).toBeGreaterThanOrEqual(4.5); expect(colors.placeholder).not.toBe(colors.selected);
  await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true }).click();
  const instructor = dialog.getByRole('combobox', { name: 'Instructor', exact: true }); await expect(instructor).toHaveValue(`${fixture.instructor.firstName} ${fixture.instructor.lastName}`); await instructor.click(); const list = page.getByRole('listbox', { name: 'Instructor suggestions' }); await expect(list.getByRole('option').first()).toBeVisible();
  await expect(page.locator('.entity-autocomplete-popup')).toHaveAttribute('data-placement', 'above');
  const actions = await dialog.locator('.modal-actions button').evaluateAll((nodes) => nodes.map((el) => { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el === hit || el.contains(hit); })); expect(actions).toEqual([true, true]);
  const popup = await page.locator('.entity-autocomplete-popup').boundingBox(); const footer = await dialog.locator('.modal-actions').boundingBox(); expect(popup!.y + popup!.height).toBeLessThanOrEqual(footer!.y);
  await instructor.press('ArrowUp'); const activeId = await instructor.getAttribute('aria-activedescendant'); expect(activeId).toBeTruthy(); const active = await page.locator(`[id="${activeId}"]`).boundingBox(), bounds = await list.boundingBox(); expect(active!.y).toBeGreaterThanOrEqual(bounds!.y - 1); expect(active!.y + active!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height + 1);
  await page.screenshot({ path: path.join(evidence!, `refined-${name}-suggestions.png`), fullPage: false });
  await instructor.press('Escape'); await dialog.getByLabel('End Time hour').selectOption('3'); await expect(dialog.getByText(/End time must be later/)).toBeVisible(); const hour = dialog.getByLabel('End Time hour'); await expect(hour).toHaveAttribute('aria-invalid', 'true');
  const errorId = await hour.getAttribute('aria-describedby'), error = page.locator(`[id="${errorId}"]`); const errorColors = await error.evaluate((el) => ({ foreground: getComputedStyle(el).color, background: 'rgb(255, 255, 255)' })); expect(contrast(errorColors.foreground, errorColors.background)).toBeGreaterThanOrEqual(4.5);
  const overflow = await dialog.evaluate((el) => el.scrollWidth > el.clientWidth || document.documentElement.scrollWidth > innerWidth); expect(overflow).toBe(false);
  await page.screenshot({ path: path.join(evidence!, `refined-${name}-error.png`), fullPage: false }); await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); await expect(launch).toBeFocused(); await context.close();
 });
}
test('popup follows dialog scroll and viewport resizing without intercepting Cancel', async ({ page }) => {
 await page.setViewportSize({ width: 390, height: 620 }); await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click(); const dialog = page.getByRole('dialog'), field = dialog.getByRole('combobox', { name: 'Class Group', exact: true });
 await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true }).click(); const instructor = dialog.getByRole('combobox', { name: 'Instructor', exact: true }); await instructor.click(); await expect(page.getByRole('listbox', { name: 'Instructor suggestions' }).getByRole('option').first()).toBeVisible();
 await dialog.evaluate((el) => { el.scrollTop += 60; }); await page.setViewportSize({ width: 768, height: 740 });
 await expect.poll(async () => { const pop = await page.locator('.entity-autocomplete-popup').boundingBox(), bar = await dialog.locator('.modal-actions').boundingBox(); return !!pop && !!bar && pop.y >= 0 && pop.y + pop.height <= bar.y; }).toBe(true);
 await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); await expect(dialog).toHaveCount(0); expect(await field.count()).toBe(0);
});
test('validation focuses first invalid field, draft feedback is on blur, and values stay intact', async ({ page }) => {
 const writes: string[] = []; page.on('request', (req) => { if (req.method() === 'POST') writes.push(req.url()); });
 await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click(); const dialog = page.getByRole('dialog'), field = dialog.getByRole('combobox', { name: 'Class Group', exact: true }); await expect(dialog.getByRole('alert')).toHaveCount(0);
 await field.fill('not selected'); await expect(dialog.getByRole('alert')).toHaveCount(0); await field.press('Tab'); await expect(field).toHaveAttribute('aria-invalid', 'true');
 await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(field).toBeFocused();
 await field.fill(fixture.group.name); await page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true }).click(); await expect(dialog.getByRole('combobox', { name: 'Instructor', exact: true })).toHaveValue(`${fixture.instructor.firstName} ${fixture.instructor.lastName}`);
 await dialog.getByLabel('End Time hour').selectOption('3'); await dialog.getByRole('button', { name: 'Schedule Class', exact: true }).click(); await expect(dialog.getByLabel('End Time hour')).toBeFocused(); await expect(field).toHaveValue(fixture.group.name); expect(writes).toEqual([]);
});
test('keyboard-only one-time creation uses selected IDs and current API', async ({ page }) => {
 await page.goto('/class-sessions'); const launch = page.getByRole('button', { name: 'Schedule Class', exact: true }); await launch.focus(); await page.keyboard.press('Enter'); const dialog = page.getByRole('dialog'), field = dialog.getByRole('combobox', { name: 'Class Group', exact: true }); await expect(field).toBeFocused();
 await field.pressSequentially(fixture.group.name); await expect(page.getByRole('listbox', { name: 'Class Group suggestions' }).getByRole('option', { name: fixture.group.name, exact: true })).toBeVisible(); await field.press('ArrowDown'); await field.press('Enter');
 // Advance only with Tab/typing/arrow keys, including native date/time subcontrols.
 await field.press('Tab'); await page.keyboard.press('Tab'); const date = dialog.getByLabel('Date', { exact: true }); await expect(date).toBeFocused(); const selectedDate = await date.inputValue();
 for (let n = 0; n < 5 && !(await dialog.getByLabel('Start Time hour').evaluate((el) => el === document.activeElement)); n++) await page.keyboard.press('Tab'); await expect(dialog.getByLabel('Start Time hour')).toBeFocused(); await page.keyboard.press('8'); await page.keyboard.press('Tab'); await page.keyboard.press('Home'); await page.keyboard.press('Tab'); await page.keyboard.press('p');
 await page.keyboard.press('Tab'); await page.keyboard.press('9'); await page.keyboard.press('Tab'); await page.keyboard.press('Home'); await page.keyboard.press('Tab'); await page.keyboard.press('p');
 await expect(dialog.getByRole('region', { name: 'Schedule summary' })).toContainText('8:00 PM – 9:00 PM'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
 const submit = dialog.getByRole('button', { name: 'Schedule Class', exact: true }); await expect(submit).toBeFocused(); const saved = page.waitForResponse((res) => res.url() === api + '/class-sessions' && res.request().method() === 'POST'); await page.keyboard.press('Enter'); const response = await saved; expect(response.status()).toBe(201); expect(response.request().postDataJSON()).toMatchObject({ classGroupId: fixture.group.id, instructorId: fixture.instructor.id, sessionDate: selectedDate, startTime: '20:00', endTime: '21:00' }); await expect(dialog).toHaveCount(0);
});
test('OS dark preference does not reduce contrast in the currently light-only application', async ({ page }) => {
 await page.emulateMedia({ colorScheme: 'dark' }); await page.goto('/class-sessions'); await page.getByRole('button', { name: 'Schedule Class', exact: true }).click();
 const field = page.getByRole('dialog').getByRole('combobox', { name: 'Class Group', exact: true }); const colors = await field.evaluate((el) => ({ foreground: getComputedStyle(el, '::placeholder').color, background: getComputedStyle(el).backgroundColor })); expect(contrast(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
});
