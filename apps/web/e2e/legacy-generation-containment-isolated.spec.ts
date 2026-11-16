import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const evidence=process.env.ACTIVITYOS_CONTAINMENT_E2E;
const fixture=evidence?JSON.parse(readFileSync(path.join(evidence,'browser-fixture.json'),'utf8')):null;
const api='http://127.0.0.1:4547/api/v1';
test.skip(!evidence,'Requires explicitly prepared isolated database/API/web.');
test.describe.configure({mode:'serial'});
test.beforeAll(()=>{
 expect(fixture.database).toMatch(/^activityos_8b2a_/);
 const pid=readFileSync(path.join(evidence!,'api.pid'),'utf8').trim();
 expect(execFileSync('ps',['-p',pid,'-o','command='],{encoding:'utf8'})).toContain(path.join(evidence!,'isolated-api.cjs'));
});
test.beforeEach(async({page,baseURL})=>{
 expect(baseURL).toBe('http://127.0.0.1:3447');
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(['3000','4000'].includes(u.port))throw Error('Protected runtime forbidden');return route.continue();});
});
for(const mobile of [false,true])test(`bulk generation unavailable; one-time and recurrence remain accessible (${mobile?'mobile':'desktop'})`,async({page})=>{
 await page.setViewportSize(mobile?{width:390,height:844}:{width:1440,height:1000});
 const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST')writes.push(r.url());});
 await page.goto('/class-sessions');await expect(page.getByRole('heading',{name:'Class Sessions',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/Generate Sessions/i})).toHaveCount(0);
 await page.getByText('About bulk session generation',{exact:true}).click();await expect(page.getByText(/Bulk session generation is temporarily unavailable/)).toBeVisible();
 await expect(page.locator('.calendar-session-card.status-projected').first()).toBeVisible();
 await page.getByRole('button',{name:'Schedule Class',exact:true}).click();await expect(page.getByRole('heading',{name:'Schedule Class',exact:true})).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('button',{name:'Next week'}).click();await expect(page.locator('.calendar-session-card.status-projected').first()).toBeVisible();expect(writes).toEqual([]);
 await page.screenshot({path:path.join(evidence!,`containment-${mobile?'mobile':'desktop'}.png`),fullPage:true});
});
test('real API blocks direct bulk calls while one-time save and safe occurrence persistence work',async({page,request})=>{
 await page.goto('/class-sessions');await page.getByRole('button',{name:'Schedule Class',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByRole('combobox',{name:'Class Group',exact:true}).click();await dialog.page().getByRole('listbox',{name:'Class Group suggestions'}).getByRole('option',{name:fixture.group.name,exact:true}).click();await expect(dialog.getByRole('combobox',{name:'Instructor',exact:true})).toHaveValue(`${fixture.instructor.firstName} ${fixture.instructor.lastName}`);
 const today=fixture.session.sessionDate.slice(0,10);await dialog.getByLabel('Date',{exact:true}).fill(today);await dialog.getByLabel('Start Time hour').selectOption('2'); await dialog.getByLabel('Start Time AM/PM').selectOption('PM');await dialog.getByLabel('End Time hour').selectOption('3'); await dialog.getByLabel('End Time AM/PM').selectOption('PM');
 const saved=page.waitForResponse(r=>r.url()===api+'/class-sessions'&&r.request().method()==='POST');await dialog.getByRole('button',{name:'Schedule Class',exact:true}).click();expect((await saved).status()).toBe(201);const session=(await (await saved).json()).data;expect(session.classGroup.id).toBe(fixture.group.id);
 const before=(await(await request.get(api+`/class-sessions?classGroupId=${fixture.group.id}`)).json());
 const end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+6);const to=end.toISOString().slice(0,10);
 const calendar=(await(await request.get(api+`/class-sessions/calendar?fromDate=${today}&toDate=${to}&classGroupId=${fixture.group.id}`)).json()).data;
 const occurrence=calendar.entries.find((e:{entryType:string})=>e.entryType==='PROJECTED');expect(occurrence).toBeTruthy();
 const url=api+`/class-groups/${fixture.group.id}/schedules/${occurrence.scheduleId}`;
 const rejected=await request.post(url+'/generate',{data:{fromDate:today,toDate:to}});expect(rejected.status()).toBe(410);expect((await rejected.json()).error.reasonCode).toBe('LEGACY_SESSION_GENERATION_DISABLED');
 expect((await(await request.get(api+`/class-sessions?classGroupId=${fixture.group.id}`)).json())).toEqual(before);
 const body={sourceOccurrenceDate:occurrence.sessionDate,expectedScheduleVersionId:occurrence.scheduleVersionId,expectedTimezoneVersionId:occurrence.timezoneVersionId,expectedInstructorAssignmentId:occurrence.instructorAssignmentId};
 const made=await request.post(url+'/materialize',{data:body});expect(made.status()).toBe(201);const id=(await made.json()).data.session.id;const repeat=await request.post(url+'/materialize',{data:body});expect(repeat.status()).toBe(200);expect((await repeat.json()).data.session.id).toBe(id);
 const attendance=await request.get(api+`/class-sessions/${id}/attendance`);expect(attendance.status()).toBe(200);expect((await attendance.json()).data.initialized).toBe(false);
});
