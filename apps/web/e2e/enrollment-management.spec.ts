import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let organizationId = '';
const studentIds: string[] = [];
const instructorIds: string[] = [];
const groupIds: string[] = [];
const enrollmentIds: string[] = [];

test.afterEach(async () => {
  if (groupIds.length) {
    await prisma.enrollment.updateMany({ where: { classGroupId: { in: groupIds }, transferToEnrollmentId: { not: null } }, data: { transferToEnrollmentId: null, endReason: 'DEACTIVATED' } });
    await prisma.enrollment.deleteMany({ where: { classGroupId: { in: groupIds } } });
  }
  if (enrollmentIds.length) {
    await prisma.enrollment.updateMany({ where: { id: { in: enrollmentIds }, transferToEnrollmentId: { not: null } }, data: { transferToEnrollmentId: null, endReason: 'DEACTIVATED' } });
    await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
    enrollmentIds.length = 0;
  }
  if (groupIds.length) { await prisma.classGroup.deleteMany({ where: { id: { in: groupIds } } }); groupIds.length = 0; }
  if (studentIds.length) { await prisma.student.deleteMany({ where: { id: { in: studentIds } } }); studentIds.length = 0; }
  if (instructorIds.length) { await prisma.instructor.deleteMany({ where: { id: { in: instructorIds } } }); instructorIds.length = 0; }
});
test.afterAll(async () => { await prisma.$disconnect(); });

test('provider adds, deactivates, re-enrolls, transfers, and reloads enrollment history', async ({ page }) => {
  const organization = await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-dance-academy' }, select: { id: true } });
  organizationId = organization.id;
  const suffix = Date.now();
  const instructor = await prisma.instructor.create({ data: { organizationId, firstName: 'Enrollment', lastName: `Browser ${suffix}` } });
  instructorIds.push(instructor.id);
  const student = await prisma.student.create({ data: { organizationId, firstName: 'Robin', lastName: `Enrollment ${suffix}` } });
  studentIds.push(student.id);
  const source = await prisma.classGroup.create({ data: { organizationId, instructorId: instructor.id, name: `Enrollment Source ${suffix}`, capacity: 4 } });
  groupIds.push(source.id);
  const destination = await prisma.classGroup.create({ data: { organizationId, instructorId: instructor.id, name: `Enrollment Destination ${suffix}`, capacity: 4 } });
  groupIds.push(destination.id);
  const additional = await prisma.classGroup.create({ data: { organizationId, instructorId: instructor.id, name: `Enrollment Additional ${suffix}`, capacity: 4 } });
  groupIds.push(additional.id);

  await page.goto(`/class-groups/${source.id}`);
  await expect(page.getByRole('heading', { name: source.name })).toBeVisible();
  await page.getByLabel('Add an active student').selectOption(student.id);
  const createResponse = page.waitForResponse((response) => response.url().endsWith('/api/v1/enrollments') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Add enrollment' }).click();
  const created = await (await createResponse).json();
  enrollmentIds.push(created.data.id as string);
  const studentRow = page.locator('article.enrollment-row').filter({ hasText: student.lastName });
  await expect(studentRow).toContainText('ACTIVE');
  await expect(studentRow).toContainText('spots available');
  await page.getByLabel('Search enrollment history').fill(student.lastName);
  await page.getByLabel('Filter enrollment status').selectOption('ACTIVE');
  await expect(page.locator('article.enrollment-row')).toHaveCount(1);
  await page.getByLabel('Search enrollment history').fill('');
  await page.getByLabel('Filter enrollment status').selectOption('ALL');

  await page.reload();
  await expect(page.locator('article.enrollment-row').filter({ hasText: student.lastName })).toContainText('ACTIVE');
  await page.locator('article.enrollment-row').filter({ hasText: student.lastName }).getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.locator('article.enrollment-row').filter({ hasText: student.lastName })).toContainText('INACTIVE');
  await page.locator('article.enrollment-row').filter({ hasText: student.lastName }).getByRole('button', { name: 'Re-enroll' }).click();
  await expect(page.locator('article.enrollment-row').filter({ hasText: student.lastName }).filter({ hasText: 'ACTIVE' })).toHaveCount(1);

  const activeRow = page.locator('article.enrollment-row').filter({ hasText: student.lastName }).filter({ hasText: 'ACTIVE' });
  await activeRow.getByRole('combobox', { name: `Transfer ${student.firstName} ${student.lastName}` }).selectOption(destination.id);
  const transferResponse = page.waitForResponse((response) => response.url().includes('/transfer') && response.request().method() === 'POST');
  await activeRow.getByRole('button', { name: 'Transfer' }).click();
  const transferred = await (await transferResponse).json();
  enrollmentIds.push(transferred.data.id as string);
  await expect(page.getByRole('status')).toContainText('Student transferred');

  const persisted = await prisma.enrollment.findMany({ where: { organizationId, studentId: student.id }, orderBy: { enrolledAt: 'asc' } });
  for (const row of persisted) if (!enrollmentIds.includes(row.id)) enrollmentIds.push(row.id);
  expect(persisted).toHaveLength(3);
  expect(persisted.filter((row) => row.status === 'ACTIVE')).toHaveLength(1);
  expect(persisted.find((row) => row.endReason === 'TRANSFERRED')?.transferToEnrollmentId).toBe(transferred.data.id);

  await page.goto(`/students/${student.id}`);
  await expect(page.getByRole('heading', { name: `${student.firstName} ${student.lastName}` })).toBeVisible();
  await expect(page.locator('article.enrollment-row').filter({ has: page.getByText(destination.name, { exact: true }) })).toContainText('ACTIVE');
  await expect(page.locator('article.enrollment-row').filter({ hasText: source.name })).toHaveCount(3);
  await page.getByLabel('Add to active class group').selectOption(additional.id);
  const additionalCreate = page.waitForResponse((response) => response.url().endsWith('/api/v1/enrollments') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Add enrollment' }).click();
  const additionalEnrollment = await (await additionalCreate).json();
  enrollmentIds.push(additionalEnrollment.data.id as string);
  await expect(page.locator('article.enrollment-row').filter({ has: page.getByText(additional.name, { exact: true }) })).toContainText('ACTIVE');
  await page.reload();
  await expect(page.locator('article.enrollment-row').filter({ has: page.getByText(destination.name, { exact: true }) })).toContainText('ACTIVE');
  await expect(page.locator('article.enrollment-row').filter({ has: page.getByText(additional.name, { exact: true }) })).toContainText('ACTIVE');
  await expect(page.getByText('Transferred from', { exact: false })).toBeVisible();
});
