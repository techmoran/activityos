import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const evidence=process.env.ACTIVITYOS_BOOKING_E2E;
const fixture=evidence?JSON.parse(readFileSync(path.join(evidence,'browser-fixture.json'),'utf8')):null;
test.skip(!evidence,'Requires an explicitly prepared isolated API, web and PostgreSQL fixture.');
test.describe.configure({mode:'serial'});
const api='http://127.0.0.1:4405/api/v1';
test.beforeAll(()=>{
 // Require the guarded bootstrap we created, not an arbitrary API on a test port.
 for(const port of [4405,4406]){
  const pid=readFileSync(path.join(evidence!,`api-${port}.pid`),'utf8').trim();
  const command=execFileSync('ps',['-p',pid,'-o','command='],{encoding:'utf8'});
  expect(command).toContain(path.join(evidence!,'isolated-api.cjs'));
 }
});
test.beforeEach(async({page,baseURL})=>{
 expect(baseURL).toBe('http://127.0.0.1:3305');expect(fixture.database).toContain('_5_browser_');
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.port==='4000'||u.port==='3000')throw Error('Protected runtime request forbidden');return route.continue();});
});
async function book(page:Page,creditId:string,sessionId:string){
 await page.goto(`/make-up-bookings?studentId=${fixture.student.id}`);
 await expect(page.getByRole('heading',{name:'Book a make-up class'})).toBeVisible();
 await expect(page.getByLabel('Available credit').locator(`option[value="${creditId}"]`)).toBeEnabled();
 await page.getByLabel('Available credit').selectOption(creditId);
 const card=page.locator(`[data-session-id="${sessionId}"]`);await expect(card).toBeVisible();
 await card.getByRole('button',{name:'Choose class'}).click();await expect(page.getByRole('dialog')).toBeVisible();
 const response=page.waitForResponse(r=>r.url()===api+'/make-up-bookings'&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Confirm booking',exact:true}).click();const result=await response;expect(result.status()).toBe(201);const receipt=(await result.json()).data;
 await expect(page.getByText('Make-up booking confirmed')).toBeVisible();return receipt;
}
test('real booking, unified attendance, cancellation outcomes, seat release and conflicts',async({page,request})=>{
 test.setTimeout(120000);
 await page.goto(`/students/${fixture.student.id}`);await expect(page.getByRole('link',{name:'Manage make-up bookings →'})).toBeVisible();
 await page.getByRole('link',{name:'Manage make-up bookings →'}).click();await expect(page.getByRole('heading',{name:'Make-up bookings',exact:true})).toBeVisible();
 const receipt=await book(page,fixture.credits[0].id,fixture.mainSession.id);
 await expect.poll(async()=> (await (await request.get(`${api}/students/${fixture.student.id}/make-up-credit-balance`)).json()).data.availableQuantity).toBe(2);
 await page.screenshot({path:path.join(evidence!,'booking-confirmed.png'),fullPage:true});
 await page.getByRole('link',{name:'View confirmed receipt'}).click();await expect(page.getByRole('heading',{name:'Immutable booking history'})).toBeVisible();
 await page.reload();await expect(page.getByText(receipt.booking.id,{exact:false})).toBeVisible();
 await page.getByRole('link',{name:'Session attendance'}).click();await page.getByRole('button',{name:'Take Attendance',exact:true}).click();
 await expect(page.getByText('Make-up booking',{exact:true})).toBeVisible();await expect(page.getByText('Enrollment record preserved')).toBeVisible();
 const radios=page.getByRole('radio',{name:'Present',exact:true});await expect(radios).toHaveCount(2);for(const radio of await radios.all())await radio.click();
 await expect(page.getByText('All changes saved')).toBeVisible();await expect(page.getByRole('button',{name:'Submit Attendance',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Submit Attendance',exact:true}).click();await page.getByRole('button',{name:'Confirm submission'}).click();await expect(page.getByText('Attendance submitted',{exact:true})).toBeVisible();
 await page.screenshot({path:path.join(evidence!,'mixed-attendance-submitted.png'),fullPage:true});
 await page.goto(`/make-up-bookings/${receipt.booking.id}`);await expect(page.getByText(/attendance submitted/)).toBeVisible();await expect(page.getByRole('button',{name:'Cancel booking',exact:true})).toHaveCount(0);
 const late=await book(page,fixture.credits[1].id,fixture.lateSession.id);await page.goto(`/make-up-bookings/${late.booking.id}`);await page.getByRole('button',{name:'Cancel booking',exact:true}).click();await expect(page.getByText(/Late cancellation: credit is expected to be forfeited/)).toBeVisible();await page.getByLabel('Cancellation reason').fill('Isolated browser late cancellation');await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();await expect(page.getByText('Booking cancelled. Credit forfeited under the 24-hour rule.')).toBeVisible();
 const eligibleBefore=await (await request.get(`${api}/make-up-bookings/eligible-sessions?studentId=${fixture.student.id}&creditId=${fixture.credits[2].id}`)).json();const before=eligibleBefore.data.find((r:{session:{id:string}})=>r.session.id===fixture.refundSession.id).capacity.remaining;
 const refund=await book(page,fixture.credits[2].id,fixture.refundSession.id);await page.goto(`/make-up-bookings/${refund.booking.id}`);await page.getByRole('button',{name:'Cancel booking',exact:true}).click();await expect(page.getByText('Credit is expected to be restored.',{exact:true})).toBeVisible();await page.getByLabel('Cancellation reason').fill('Isolated browser advance cancellation');await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();await expect(page.getByText('Booking cancelled. Credit restored with its original expiration.')).toBeVisible();
 const after=await (await request.get(`${api}/make-up-bookings/eligible-sessions?studentId=${fixture.student.id}&creditId=${fixture.credits[2].id}`)).json();expect(after.data.find((r:{session:{id:string}})=>r.session.id===fixture.refundSession.id).capacity.remaining).toBe(before);
 await page.reload();await expect(page.getByText('CANCELLED RESTORED',{exact:true})).toBeVisible();await page.screenshot({path:path.join(evidence!,'cancellation-restored.png'),fullPage:true});
 await page.goto(`/class-sessions/${fixture.conflictSession.id}/attendance`);await expect(page.getByText('Roster needs manual review.')).toBeVisible();await expect(page.getByRole('button',{name:'Submit Attendance',exact:true})).toBeDisabled();await page.screenshot({path:path.join(evidence!,'historical-roster-conflict.png'),fullPage:true});
});
test('mobile history, filtering, refresh and keyboard navigation remain usable',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto(`/make-up-bookings?studentId=${fixture.student.id}`);
 await expect(page.getByRole('link',{name:'View booking'}).first()).toBeVisible();await page.getByLabel('Booking status').selectOption('CANCELLED_RESTORED');await expect(page).toHaveURL(/status=CANCELLED_RESTORED/);
 await page.reload();await expect(page.getByLabel('Booking status')).toHaveValue('CANCELLED_RESTORED');await page.getByRole('button',{name:'Refresh bookings',exact:true}).click();await expect(page.locator('.booking-cards').getByText('CANCELLED RESTORED',{exact:false}).first()).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement?.tagName)).toBeTruthy();await page.screenshot({path:path.join(evidence!,'mobile-booking-history.png'),fullPage:true});
});
test('real production API rejects booking mutation and UI shows permission state',async({page})=>{
 // Forward only the isolated command to another isolated Nest process running production guards.
 // This returns the actual API response, not a mocked permission response.
 await page.route(api+'/make-up-bookings',async route=>{if(route.request().method()!=='POST')return route.continue();const response=await route.fetch({url:'http://127.0.0.1:4406/api/v1/make-up-bookings'});expect(response.status()).toBe(403);await route.fulfill({response});});
 await page.goto(`/make-up-bookings?studentId=${fixture.student.id}`);await page.getByLabel('Available credit').selectOption(fixture.credits[2].id);const card=page.locator(`[data-session-id="${fixture.refundSession.id}"]`);await card.getByRole('button',{name:'Choose class'}).click();await page.getByRole('button',{name:'Confirm booking',exact:true}).click();await expect(page.getByRole('dialog').getByText(/not authorized in this environment/)).toBeVisible();await expect(page.getByRole('button',{name:'Retry booking safely'})).toBeDisabled();await page.screenshot({path:path.join(evidence!,'production-permission-state.png'),fullPage:true});
});
