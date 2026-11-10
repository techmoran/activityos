import {expect,test} from '@playwright/test';
for(const width of [1280,390])test(`provider records, reviews and withdraws an absence (${width}px)`,async({page})=>{
 await page.setViewportSize({width,height:900});let state='RECORDED',writes=0;const events=[{id:'created',eventType:'RECORDED',reason:'Family illness',occurredAt:'2030-01-08T10:00:00Z',actorId:null}];
 const row=()=>({id:'absence-synthetic',studentId:'student-synthetic',student:{id:'student-synthetic',firstName:'Maya',lastName:'Shah'},classGroup:{id:'group-synthetic',name:'Synthetic Dance'},state,eligibility:'PENDING_REVIEW',reason:'Family illness',startsAt:'2030-01-08T18:00:00Z',endsAt:'2030-01-08T19:00:00Z',timeZone:'America/Los_Angeles',recordedAt:'2030-01-08T10:00:00Z',claimedNoticeAt:null,enrollmentId:'historical-enrollment',policyVersion:{id:'policy',version:1,minimumNoticeHours:24},noticeEvaluation:{noticeResult:'LATE',deadline:'2030-01-07T18:00:00Z'},events});
 await page.route('**/api/v1/**',async(route)=>{const req=route.request(),path=new URL(req.url()).pathname;if(req.method()!=='GET'){writes++;expect(path).toContain('/absence-requests');}
  if(path.endsWith('/credit-eligibility'))return route.fulfill({json:{data:{eligible:false,blockers:[{code:'ATTENDANCE_NOT_SUBMITTED',message:'Submit source attendance first.'}],existingCredit:null,policy:null}}});
  if(path.endsWith('/lookup'))return route.fulfill({json:{data:[row().student],pagination:{page:1,pageSize:25,totalRecords:1,totalPages:1}}});
  if(path==='/api/v1/absence-requests'&&req.method()==='POST')return route.fulfill({status:201,json:{data:{request:row(),duplicate:false}}});
  if(path.endsWith('/review')){expect(req.postDataJSON()).toEqual({decision:'ACKNOWLEDGED',reason:'Reviewed family notice',overrideNotice:true});state='ACKNOWLEDGED';events.push({id:'reviewed',eventType:'ACKNOWLEDGED',reason:'Reviewed family notice',occurredAt:'2030-01-08T10:01:00Z',actorId:null});return route.fulfill({status:201,json:{data:row()}});}
  if(path.endsWith('/withdraw')){state='WITHDRAWN';return route.fulfill({status:201,json:{data:row()}});}
  if(path.endsWith('/absence-synthetic'))return route.fulfill({json:{data:row()}});
  if(path==='/api/v1/absence-requests')return route.fulfill({json:{data:{items:[],pagination:{page:1,pageSize:25,totalRecords:0,totalPages:0},organization:{timezone:'America/Los_Angeles'},range:{fromDate:'2030-01-01',toDate:'2030-01-31'}}}});
  return route.fulfill({status:404,json:{error:{message:'Unexpected request'}}});
 });
 await page.goto('/absences?sessionId=session-synthetic');await page.getByRole('combobox',{name:'Student',exact:true}).selectOption('student-synthetic');await page.getByLabel('Reason',{exact:true}).fill('Family illness');await page.getByRole('button',{name:'Record absence',exact:true}).click();await expect(page).toHaveURL('/absences/absence-synthetic');await expect(page.getByRole('heading',{name:'Audit history'})).toBeVisible();
 await page.getByLabel('Review or withdrawal reason',{exact:true}).fill('Reviewed family notice');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Acknowledge',exact:true}).click();await expect(page.getByText('Review saved.',{exact:true})).toBeVisible();
 await page.getByLabel('Review or withdrawal reason',{exact:true}).fill('Student will attend');await page.getByRole('button',{name:'Withdraw',exact:true}).click();await expect(page.getByText('Absence withdrawn.',{exact:true})).toBeVisible();expect(writes).toBe(3);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
