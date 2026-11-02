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
  await expect(page.getByText(/09:30–10:30/)).toBeVisible();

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
