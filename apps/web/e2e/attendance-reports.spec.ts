import { expect,test } from '@playwright/test';
import { reportingFixtures } from '../test-fixtures/attendance-reports';
for(const width of [1280,390])test(`attendance reporting filters, accessible tables and historical drill-down (${width}px)`,async({page})=>{
  await page.setViewportSize({width,height:900}); const writes:string[]=[];const fixtures=reportingFixtures();
  await page.route('**/api/v1/**',async(route)=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(req.method()!=='GET')writes.push(path);
    if(path.endsWith('/organization'))return route.fulfill({json:{data:fixtures.summary.organization}});
    if(path.endsWith('/lookup'))return route.fulfill({json:{data:path.includes('/students/')?[fixtures.student.student]:[fixtures.groups.items[0]],pagination:{page:1,pageSize:25,totalRecords:1,totalPages:1}}});
    if(path.endsWith('/reports/summary'))return route.fulfill({json:{data:fixtures.summary}});
    if(path.endsWith('/reports/class-groups'))return route.fulfill({json:{data:fixtures.groups}});
    if(path.endsWith('/reports/trends'))return route.fulfill({json:{data:fixtures.trends}});
    if(path.endsWith('/attendance/history'))return route.fulfill({json:{data:fixtures.student}});
    return route.fulfill({status:404,json:{error:{message:'Unexpected synthetic request'}}});
  });
  await page.goto('/attendance/reports?fromDate=2024-01-01&toDate=2024-01-31&keep=yes');
  await expect(page.getByRole('heading',{name:'Attendance reports',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Attendance trend table'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Attendance rate',exact:true}).locator('..')).toContainText('75%');
  await page.getByLabel('Trend grouping',{exact:true}).selectOption('month');await expect(page).toHaveURL(/grouping=month/);expect(new URL(page.url()).searchParams.get('keep')).toBe('yes');
  await page.getByRole('combobox',{name:'Student',exact:true}).selectOption('student-synthetic');await expect(page.getByRole('heading',{name:'Maya Historical · INACTIVE'})).toBeVisible();
  await expect(page.getByRole('link',{name:'View attendance',exact:true})).toHaveAttribute('href','/class-sessions/session-synthetic/attendance');
  await expect(page.getByText('Enrollment historical-enrollment-synthetic',{exact:false})).toBeVisible();
  await page.reload();await expect(page.getByRole('combobox',{name:'Student',exact:true})).toHaveValue('student-synthetic');await expect(page.getByLabel('Trend grouping',{exact:true})).toHaveValue('month');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);expect(writes).toEqual([]);
  await expect(page.getByRole('navigation',{name:'Attendance views'}).getByRole('link',{name:'Workspace'})).toHaveAttribute('href','/attendance');
});
