import { expect, test } from '@playwright/test';

const student = {
  id: 'student-1', firstName: 'Anjali', lastName: 'Rao', email: 'anjali@example.com', phone: null,
  status: 'ACTIVE', createdAt: '2026-10-01T12:00:00.000Z', enrollments: []
};
const instructor = {
  id: 'instructor-1', firstName: 'Meera', lastName: 'Shah', email: 'meera@example.com', phone: null,
  status: 'ACTIVE', classGroups: []
};
const group = {
  id: 'group-1', name: 'Ballet Level 1', description: null, capacity: 20, status: 'ACTIVE', instructorId: instructor.id,
  instructor, organization: { timezone: 'America/Los_Angeles' }, recurringSchedules: [], archivedSchedules: [],
  activeEnrollmentCount: 3, remainingCapacity: 17, isFull: false
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const pageNumber = Number(url.searchParams.get('page') ?? 1);
    const pageSize = Number(url.searchParams.get('pageSize') ?? 25);
    const path = url.pathname;
    let data: unknown[] = [];
    let totalRecords = 60;
    if (path.endsWith('/students')) data = [student];
    else if (path.endsWith('/class-groups')) data = [group];
    else if (path.endsWith('/instructors')) data = [instructor];
    else if (path.endsWith('/instructors/lookup')) { data = [instructor]; totalRecords = 1; }
    else if (path.endsWith('/class-groups/lookup')) { data = [group]; totalRecords = 1; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data, pagination: { page: pageNumber, pageSize, totalRecords, totalPages: Math.ceil(totalRecords / pageSize) } }) });
  });
});

test('Students, Class Groups, and Instructors open with server pagination and URL state', async ({ page }) => {
  await page.goto('/students?page=2&pageSize=10&search=Anjali&status=ACTIVE&keep=1');
  await expect(page.getByRole('textbox', { name: 'Search students by name or email' })).toHaveValue('Anjali');
  await expect(page.getByText('Anjali Rao')).toBeVisible();
  await expect(page.getByText('Showing 11–20 of 60')).toBeVisible();
  await page.getByRole('button', { name: 'Page 3' }).click();
  await expect(page).toHaveURL(/page=3/);
  await expect(page).toHaveURL(/keep=1/);

  await page.goto('/class-groups?page=2&pageSize=10&search=Ballet&status=ACTIVE&keep=2');
  await expect(page.getByRole('textbox', { name: 'Search class groups' })).toHaveValue('Ballet');
  await expect(page.getByText('Ballet Level 1')).toBeVisible();
  await expect(page.getByText('Showing 11–20 of 60')).toBeVisible();

  await page.goto('/instructors?page=2&pageSize=10&search=Meera&status=ACTIVE&keep=3');
  await expect(page.getByRole('textbox', { name: 'Search instructors' })).toHaveValue('Meera');
  await expect(page.getByText('Meera Shah')).toBeVisible();
  await expect(page.getByText('Showing 11–20 of 60')).toBeVisible();
});
