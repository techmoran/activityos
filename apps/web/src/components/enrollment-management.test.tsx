// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EnrollmentManagement } from './enrollment-management';
import { selectEntity } from '../test-utils/select-entity';
const person={id:'student',firstName:'Synthetic',lastName:'Student',email:null,status:'ACTIVE'};
const group={id:'group',name:'Dance',status:'ACTIVE',remainingCapacity:4,isFull:false,activeEnrollmentCount:1,organization:{timezone:'UTC'},instructor:{firstName:'Synthetic',lastName:'Teacher'}};
const destination={...group,id:'destination',name:'Music'};
const enrollment={id:'enrollment',status:'ACTIVE',enrolledAt:'2020-01-01',endedAt:null,endReason:null,transferToEnrollmentId:null,student:person,classGroup:group,transferFrom:null};
function mockApi(fail=false){const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
 const url=String(input);if(init?.method==='POST')return new Response(JSON.stringify(fail?{error:{message:'Class group capacity is full'}}:{data:enrollment}),{status:fail?409:200});
 const data=url.includes('/students/lookup')?[person]:url.includes('/class-groups/lookup')?[group,destination]:[enrollment];
 return new Response(JSON.stringify({data,pagination:{page:1,pageSize:25,totalRecords:data.length,totalPages:1}}));
});vi.stubGlobal('fetch',fetcher);return fetcher;}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('Enrollment autocomplete payloads and restrictions',()=>{
 it.each(['student','group'] as const)('adds through %s context using stable IDs; draft text cannot submit',async context=>{
  const fetcher=mockApi(),user=userEvent.setup();render(<EnrollmentManagement {...(context==='student'?{classGroupId:'group'}:{studentId:'student'})}/>);
  await user.click(screen.getByText(context==='student'?'Enrolled students':'Class group enrollment history'));
  const label=context==='student'?'Add an active student':'Add to active class group';const field=screen.getByRole('combobox',{name:label});
  await user.type(field,'unselected');await user.click(screen.getByRole('button',{name:'Add enrollment'}));
  expect(fetcher.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
  await user.clear(field);await selectEntity(user,field,context==='student'?'student':'destination');
  await user.click(screen.getByRole('button',{name:'Add enrollment'}));
  await waitFor(()=>expect(fetcher.mock.calls.some(([,init])=>init?.method==='POST')).toBe(true));
  const post=fetcher.mock.calls.find(([,init])=>init?.method==='POST')!;expect(JSON.parse(String(post[1]?.body))).toEqual({studentId:'student',classGroupId:context==='student'?'group':'destination'});
 });
 it('retains transfer restrictions and posts the selected destination ID',async()=>{
  const fetcher=mockApi(),user=userEvent.setup();render(<EnrollmentManagement classGroupId="group"/>);await user.click(screen.getByText('Enrolled students'));const transfer=await screen.findByRole('combobox',{name:'Transfer Synthetic Student'});
  await selectEntity(user,transfer,'group');expect(screen.getByRole('button',{name:'Transfer'})).toHaveProperty('disabled',true);
  await selectEntity(user,transfer,'destination');await user.click(screen.getByRole('button',{name:'Transfer'}));
  await waitFor(()=>expect(fetcher.mock.calls.some(([url,init])=>String(url).endsWith('/enrollments/enrollment/transfer')&&init?.method==='POST')).toBe(true));
  expect(JSON.parse(String(fetcher.mock.calls.find(([url])=>String(url).endsWith('/transfer'))?.[1]?.body))).toEqual({destinationClassGroupId:'destination'});
 });
 it('keeps server capacity failures visible without inventing successful enrollment',async()=>{
  const fetcher=mockApi(true),user=userEvent.setup();render(<EnrollmentManagement classGroupId="group"/>);await user.click(screen.getByText('Enrolled students'));
  await selectEntity(user,screen.getByRole('combobox',{name:'Add an active student'}),'student');await user.click(screen.getByRole('button',{name:'Add enrollment'}));
  expect(await screen.findByText('Class group capacity is full')).toBeTruthy();expect(screen.queryByText('Enrollment added.')).toBeNull();
  expect(fetcher.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
 });
});
