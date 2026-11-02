import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const instructorIds: string[] = [];
const classGroupIds: string[] = [];

test.afterEach(async () => {
  if (classGroupIds.length) {
    const ids = [...classGroupIds];
    await prisma.recurringSchedule.deleteMany({ where: { classGroupId: { in: ids } } });
    await prisma.classGroup.deleteMany({ where: { id: { in: ids } } });
    expect(await prisma.classGroup.count({ where: { id: { in: ids } } })).toBe(0);
    expect(await prisma.recurringSchedule.count({ where: { classGroupId: { in: ids } } })).toBe(0);
    classGroupIds.length = 0;
  }
  if (instructorIds.length) {
    const ids = [...instructorIds];
    await prisma.instructor.deleteMany({ where: { id: { in: ids } } });
    expect(await prisma.instructor.count({ where: { id: { in: ids } } })).toBe(0);
    instructorIds.length = 0;
  }
});

test.afterAll(async () => { await prisma.$disconnect(); });

test('provider can create and edit an instructor and class group, add a recurring schedule, and verify persistence after reload', async ({ page }) => {
  const suffix = `${Date.now()}`;

  await page.goto('/instructors');
  await page.getByRole('button', { name: 'Add instructor' }).click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Ari');
  await page.getByRole('textbox', { name: 'Last name' }).fill('Dance');
  await page.getByRole('textbox', { name: 'Email address' }).fill(`ari-${suffix}@example.test`);
  const instructorCreate = page.waitForResponse((response) => response.url().includes('/api/v1/instructors') && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add instructor', exact: true }).click();
  const createdInstructor = await (await instructorCreate).json();
  const instructorId = createdInstructor.data.id as string;
  instructorIds.push(instructorId);
  await expect(page.getByRole('link', { name: 'Ari Dance' })).toBeVisible();

  await page.reload();
  await page.getByRole('link', { name: 'Ari Dance' }).click();
  await expect(page.getByRole('heading', { name: 'Ari Dance' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit instructor' }).click();
  await page.getByRole('textbox', { name: 'Last name' }).fill('Rivera');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Ari Rivera' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit instructor' }).click();
  await page.getByLabel('Instructor status').selectOption('INACTIVE');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('INACTIVE', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit instructor' }).click();
  await page.getByLabel('Instructor status').selectOption('ACTIVE');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await page.goto('/class-groups');
  await page.getByRole('button', { name: 'Add class group' }).click();
  await page.getByRole('textbox', { name: 'Class group name' }).fill(`Integration Batch ${suffix}`);
  await page.getByLabel('Primary instructor').selectOption(instructorId);
  await page.getByRole('spinbutton', { name: 'Maximum capacity' }).fill('18');
  const groupCreate = page.waitForResponse((response) => response.url().endsWith('/api/v1/class-groups') && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add class group', exact: true }).click();
  const createdGroup = await (await groupCreate).json();
  const classGroupId = createdGroup.data.id as string;
  classGroupIds.push(classGroupId);
  await expect(page.getByRole('link', { name: `Integration Batch ${suffix}` })).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: `Integration Batch ${suffix}` }).click();
  await expect(page.getByRole('heading', { name: `Integration Batch ${suffix}` })).toBeVisible();

  await page.getByRole('button', { name: 'Add schedule' }).click();
  await page.getByLabel('Day of week').selectOption('6');
  await page.getByLabel('Start time').fill('09:30');
  await page.getByLabel('End time').fill('10:30');
  const scheduleCreate = page.waitForResponse((response) => response.url().includes(`/api/v1/class-groups/${classGroupId}/schedules`) && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add schedule', exact: true }).click();
  await scheduleCreate;
  await expect(page.getByText(/Saturday/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/9:30 AM–10:30 AM/)).toBeVisible();

  await page.getByRole('button', { name: 'Edit class group' }).click();
  await page.getByRole('spinbutton', { name: 'Maximum capacity' }).fill('20');
  await page.getByLabel('Description').fill('Edited after the initial save');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: `Integration Batch ${suffix}` })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Edited after the initial save')).toBeVisible();
  await expect(page.getByText('0 / 20')).toBeVisible();
  await page.goto(`/instructors/${instructorId}`);
  await expect(page.getByRole('link', { name: `Integration Batch ${suffix}` })).toBeVisible();
});

test('Stage B class-group flow supports description, filtering, capacity edits, and retained inactive instructors', async ({ page }) => {
  const suffix = `${Date.now()}`;
  const groupName = `Stage B Group ${suffix}`;
  const description = `Bharatanatyam foundations ${suffix}`;

  await page.goto('/instructors');
  await page.getByRole('button', { name: 'Add instructor' }).click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Nia');
  await page.getByRole('textbox', { name: 'Last name' }).fill('Rivera');
  const instructorCreate = page.waitForResponse((response) => response.url().includes('/api/v1/instructors') && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add instructor', exact: true }).click();
  const instructorId = (await (await instructorCreate).json()).data.id as string;
  instructorIds.push(instructorId);

  await page.goto('/class-groups');
  await page.getByRole('button', { name: 'Add class group' }).click();
  await page.getByRole('textbox', { name: 'Class group name' }).fill(groupName);
  await page.getByLabel('Primary instructor').selectOption(instructorId);
  await page.getByRole('spinbutton', { name: 'Maximum capacity' }).fill('12');
  await page.getByLabel('Description').fill(description);
  const groupCreate = page.waitForResponse((response) => response.url().endsWith('/api/v1/class-groups') && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add class group', exact: true }).click();
  const groupId = (await (await groupCreate).json()).data.id as string;
  classGroupIds.push(groupId);
  await expect(page.getByText(description)).toBeVisible();

  await page.getByRole('link', { name: new RegExp(groupName) }).click();
  await expect(page.getByRole('heading', { name: groupName })).toBeVisible();
  await page.getByRole('button', { name: 'Edit class group' }).click();
  await page.getByRole('spinbutton', { name: 'Maximum capacity' }).fill('15');
  await page.getByLabel('Description').fill(`${description} updated`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`${description} updated`)).toBeVisible();

  await page.goto(`/instructors/${instructorId}`);
  await page.getByRole('button', { name: 'Edit instructor' }).click();
  await page.getByLabel('Instructor status').selectOption('INACTIVE');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('INACTIVE', { exact: true })).toBeVisible();

  await page.goto('/class-groups');
  await page.getByLabel('Filter class groups by instructor').selectOption(instructorId);
  const groupLink = page.getByRole('link', { name: new RegExp(groupName) });
  await expect(groupLink).toBeVisible();
  await expect(groupLink.getByText('Assigned instructor is inactive')).toBeVisible();
  await groupLink.click();
  await expect(page.getByText('Assigned instructor is inactive')).toBeVisible();

  await page.getByRole('button', { name: 'Edit class group' }).click();
  const instructorSelect = page.getByLabel('Primary instructor');
  await expect(instructorSelect).toHaveValue(instructorId);
  await expect(instructorSelect.locator('option:checked')).toContainText('inactive (current assignment)');
  await page.getByLabel('Description').fill(`${description} retained`);
  const retainedUpdate = page.waitForResponse((response) => response.url().endsWith(`/api/v1/class-groups/${groupId}`) && response.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Save changes' }).click();
  const retainedUpdateResponse = await retainedUpdate;
  expect(retainedUpdateResponse.status()).toBe(200);
  expect((await retainedUpdateResponse.json()).data.description).toBe(`${description} retained`);
  await expect(page.getByText(`${description} retained`)).toBeVisible();
  await page.reload();
  await expect(page.getByText(`${description} retained`)).toBeVisible();

  const persisted = await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId }, select: { instructorId: true, capacity: true, description: true } });
  expect(persisted).toEqual({ instructorId, capacity: 15, description: `${description} retained` });
});

test('Stage C recurring schedule flow creates, lists, edits, deletes, and persists all weekly times', async ({ page }) => {
  const suffix = `${Date.now()}`;
  const groupName = `Stage C Timetable ${suffix}`;

  await page.goto('/instructors');
  await page.getByRole('button', { name: 'Add instructor' }).click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Mira');
  await page.getByRole('textbox', { name: 'Last name' }).fill('Schedule');
  const instructorCreate = page.waitForResponse((response) => response.url().includes('/api/v1/instructors') && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add instructor', exact: true }).click();
  const instructorId = (await (await instructorCreate).json()).data.id as string;
  instructorIds.push(instructorId);

  await page.goto('/class-groups');
  await page.getByRole('button', { name: 'Add class group' }).click();
  await page.getByRole('textbox', { name: 'Class group name' }).fill(groupName);
  await page.getByLabel('Primary instructor').selectOption(instructorId);
  const groupCreate = page.waitForResponse((response) => response.url().endsWith('/api/v1/class-groups') && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add class group', exact: true }).click();
  const groupId = (await (await groupCreate).json()).data.id as string;
  classGroupIds.push(groupId);
  await page.getByRole('link', { name: new RegExp(groupName) }).click();

  await expect(page.getByText('America/Los_Angeles', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add schedule' }).click();
  await page.getByLabel('Day of week').selectOption('1');
  await page.getByLabel('Start time').fill('17:00');
  await page.getByLabel('End time').fill('18:00');
  const mondayCreate = page.waitForResponse((response) => response.url().includes(`/api/v1/class-groups/${groupId}/schedules`) && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add schedule' }).click();
  const mondaySchedule = (await (await mondayCreate).json()).data;
  await expect(page.getByText('Monday', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add schedule' }).click();
  await page.getByLabel('Day of week').selectOption('3');
  await page.getByLabel('Start time').fill('17:00');
  await page.getByLabel('End time').fill('18:00');
  const wednesdayCreate = page.waitForResponse((response) => response.url().includes(`/api/v1/class-groups/${groupId}/schedules`) && response.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: 'Add schedule' }).click();
  const wednesdaySchedule = (await (await wednesdayCreate).json()).data;
  await expect(page.getByText('Wednesday', { exact: true })).toBeVisible();

  const mondayRow = page.locator('article.management-row').filter({ hasText: 'Monday' });
  await mondayRow.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Start time').fill('17:30');
  await page.getByLabel('End time').fill('18:30');
  const mondayUpdate = page.waitForResponse((response) => response.url().endsWith(`/api/v1/class-groups/${groupId}/schedules/${mondaySchedule.id}`) && response.request().method() === 'PATCH');
  await page.getByRole('dialog').getByRole('button', { name: 'Save schedule' }).click();
  expect((await mondayUpdate).status()).toBe(200);
  await expect(page.getByText('5:30 PM–6:30 PM')).toBeVisible();
  await page.reload();
  await expect(page.getByText('5:30 PM–6:30 PM')).toBeVisible();
  await expect(page.getByText('Wednesday', { exact: true })).toBeVisible();

  const wednesdayRow = page.locator('article.management-row').filter({ hasText: 'Wednesday' });
  page.once('dialog', (dialog) => dialog.accept());
  await wednesdayRow.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('article.management-row').filter({ hasText: 'Wednesday' })).toHaveCount(0);
  await page.goto('/class-groups');
  const groupLink = page.getByRole('link', { name: new RegExp(groupName) });
  await expect(groupLink).toContainText('Monday 5:30 PM–6:30 PM');
  await expect(groupLink).toContainText('America/Los_Angeles');
  await page.goto(`/class-groups/${groupId}`);
  await expect(page.getByText('5:30 PM–6:30 PM')).toBeVisible();
  await expect(page.getByText('Wednesday', { exact: true })).toHaveCount(0);

  const persisted = await prisma.recurringSchedule.findMany({ where: { classGroupId: groupId }, orderBy: { dayOfWeek: 'asc' } });
  expect(persisted).toHaveLength(1);
  expect(persisted[0]).toMatchObject({ id: mondaySchedule.id, dayOfWeek: 1, startTime: '17:30', endTime: '18:30' });
  expect(wednesdaySchedule.id).not.toBe(persisted[0].id);
});
