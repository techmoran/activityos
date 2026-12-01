// @vitest-environment jsdom
import { selectEntity } from '../test-utils/select-entity';
import React from 'react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { act,cleanup,fireEvent,render,screen,waitFor,within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttendanceReports } from './attendance-reports';
import { reportingFixtures } from '../../test-fixtures/attendance-reports';
import { parseReportQuery,reportDatePreset } from '@/lib/attendance-reports-query';
vi.mock('next/link',()=>({ default:({href,children,...props}:React.AnchorHTMLAttributes<HTMLAnchorElement>)=><a href={href} {...props}>{children}</a> }));
vi.mock('./management-shell',()=>({ManagementShell:({children}:{children:React.ReactNode})=><main>{children}</main>}));
function mockApi(options:{empty?:boolean;malformed?:boolean;fail?:boolean;paginated?:boolean}={}) {
  const fixtures=reportingFixtures();
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>{
    const url=new URL(String(input)),path=url.pathname;
    if(path.endsWith('/organization')) return new Response(JSON.stringify({data:fixtures.summary.organization}));
    if(path.endsWith('/lookup')) return new Response(JSON.stringify({data:path.includes('/students/')?[fixtures.student.student]:[fixtures.groups.items[0]],pagination:{page:1,pageSize:25,totalRecords:1,totalPages:1}}));
    if(options.fail) return new Response(JSON.stringify({error:{message:'Reports offline'}}),{status:503});
    if(path.endsWith('/summary')) {
      const summary={...fixtures.summary};
      if(options.empty) {summary.attendance={numerator:0,denominator:0,rate:null,valid:true};summary.submissionCompletion={numerator:0,denominator:0,rate:null};summary.sessionCount=0;}
      if(options.malformed) {summary.attendance={...summary.attendance,rate:null,valid:false};summary.diagnostics=[{code:'SUBMITTED_UNMARKED_RECORDS',sheetCount:1,unmarkedCount:1,message:'Submitted attendance contains unmarked records.'}];}
      return new Response(JSON.stringify({data:summary}));
    }
    if(path.endsWith('/class-groups')) {
      const data={...fixtures.groups}; if(options.empty)data.items=[];
      if(options.paginated){const page=Number(url.searchParams.get('page')),pageSize=Number(url.searchParams.get('pageSize'));data.pagination={page,pageSize,totalRecords:60,totalPages:Math.ceil(60/pageSize)};}
      return new Response(JSON.stringify({data}));
    }
    if(path.endsWith('/trends'))return new Response(JSON.stringify({data:fixtures.trends}));
    if(path.endsWith('/history'))return new Response(JSON.stringify({data:fixtures.student}));
    throw new Error(`Unexpected request: ${path}`);
  });vi.stubGlobal('fetch',fetcher);return fetcher;
}
beforeEach(()=>window.history.replaceState({},'','/attendance/reports?fromDate=2024-01-01&toDate=2024-01-31'));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});
describe('Attendance reports',()=>{
  it('displays reporting policy, official rates, separate completion and accessible trend/comparison tables',async()=>{
    const fetcher=mockApi();render(<AttendanceReports/>);expect(screen.getByText('Loading attendance reports…')).toBeTruthy();
    await screen.findByRole('heading',{name:'Class-group comparison'});expect(screen.getAllByText('75%').length).toBeGreaterThan(0);expect(screen.getAllByText('50%').length).toBeGreaterThan(0);
    expect(screen.getByText(/current submitted snapshot/)).toBeTruthy();expect(screen.getByRole('link',{name:'Open workspace'}).getAttribute('href')).toContain('/attendance/operations?');
    expect(screen.getAllByRole('table')).toHaveLength(2);
    expect(screen.getByRole('region',{name:'Attendance trend table'})).toBeTruthy();
    expect(fetcher.mock.calls.every((call)=>!String(call[0]).includes('materialize')&&!String(call[0]).includes('initialize'))).toBe(true);
  });
  it('shows N/A and empty states rather than invented percentages',async()=>{
    mockApi({empty:true});render(<AttendanceReports/>);await screen.findByText('No persisted sessions in this reporting period.');expect(screen.getAllByText('N/A')).toHaveLength(2);
    expect(screen.getByText(/Select a student to inspect saved attendance/)).toBeTruthy();
  });
  it('initializes student history from URL and preserves historical enrollment, status and drill-down',async()=>{
    window.history.replaceState({},'','/attendance/reports?fromDate=2024-01-01&toDate=2024-01-31&studentId=student-synthetic&classGroupId=group-synthetic&keep=yes');mockApi();render(<AttendanceReports/>);
    await screen.findByRole('heading',{name:'Maya Historical · INACTIVE'});
    expect(screen.getByText(/Enrollment historical-enrollment-synthetic/)).toBeTruthy();expect(screen.getByRole('link',{name:'View attendance'}).getAttribute('href')).toBe('/class-sessions/session-synthetic/attendance');
    expect(screen.getByText(/Reporting date:/)).toBeTruthy();
    expect(screen.getByRole('link',{name:'Open workspace'}).getAttribute('href')).toContain('classGroupId=group-synthetic');
    await userEvent.selectOptions(screen.getByLabelText('Trend grouping'),'month');expect(window.location.search).toContain('grouping=month');expect(window.location.search).toContain('keep=yes');
  });
  it('uses server pagination and resets pages on date, group or page-size changes',async()=>{
    mockApi({paginated:true});render(<AttendanceReports/>);await screen.findByRole('heading',{name:'Class-group comparison'});
    const section=screen.getByRole('heading',{name:'Class-group comparison'}).closest('section')!;
    await userEvent.click(within(section).getByRole('button',{name:'Page 2'}));await screen.findByText('Showing 26–50 of 60');expect(window.location.search).toContain('groupPage=2');
    await userEvent.selectOptions(within(section).getByLabelText('Rows per page'),'10');await screen.findByText('Showing 1–10 of 60');expect(window.location.search).toContain('groupPage=1');
    fireEvent.change(screen.getByLabelText('From date'),{target:{value:'2024-01-02'}});expect(window.location.search).toContain('fromDate=2024-01-02');expect(window.location.search).toContain('studentPage=1');
  });
  it('uses bounded searchable students including inactive choices and retains URL selection',async()=>{
    const fetcher=mockApi();render(<AttendanceReports/>);await screen.findByRole('heading',{name:'Class-group comparison'});
    await userEvent.click(screen.getByRole('combobox',{name:'Student'}));await waitFor(()=>expect(screen.getByRole('option',{name:'Maya Historical · Inactive'})).toBeTruthy());
    await userEvent.type(screen.getByRole('combobox',{name:'Student'}),'Maya');await waitFor(()=>expect(fetcher.mock.calls.some(([url])=>String(url).includes('/students/lookup?')&&String(url).includes('search=Maya')&&String(url).includes('pageSize=25'))).toBe(true));
    await selectEntity(userEvent.setup(),screen.getByRole('combobox',{name:/^Student$/}),'student-synthetic');await screen.findByRole('heading',{name:'Maya Historical · INACTIVE'});expect(window.location.search).toContain('studentId=student-synthetic');
  });
  it('surfaces malformed-data diagnostics and offers retry after errors',async()=>{
    mockApi({fail:true});const {unmount}=render(<AttendanceReports/>);await screen.findByText('Reports offline');mockApi({malformed:true});await userEvent.click(screen.getByRole('button',{name:'Retry reports'}));await screen.findByText(/Submitted attendance contains unmarked records/);expect(screen.getByText('N/A')).toBeTruthy();unmount();
  });
  it('aborts old reports and ignores late responses after filter changes',async()=>{
    const fixtures=reportingFixtures();let release:((value:Response)=>void)|undefined;let first=true;
    const base=mockApi();const implementation=base.getMockImplementation()!;
    base.mockImplementation(async(input)=>{if(String(input).includes('/reports/summary')&&first){first=false;return new Promise<Response>((resolve)=>{release=resolve;});}return implementation(input);});
    render(<AttendanceReports/>);await waitFor(()=>expect(release).toBeTruthy());fireEvent.change(screen.getByLabelText('From date'),{target:{value:'2024-01-02'}});await screen.findByRole('heading',{name:'Class-group comparison'});
    await act(async()=>release!(new Response(JSON.stringify({data:{...fixtures.summary,attendance:{numerator:1,denominator:100,rate:.01,valid:true}}}))));expect(screen.queryByText('1%')).toBeNull();
  });
  it('parses URL state and computes presets using calendar dates including leap days',()=>{
    expect(parseReportQuery('?groupPage=2&studentPage=3&pageSize=10&grouping=month')).toMatchObject({groupPage:2,studentPage:3,pageSize:10,grouping:'month'});
    expect(reportDatePreset('last30','2024-03-01')).toEqual({fromDate:'2024-02-01',toDate:'2024-03-01'});
    expect(reportDatePreset('year','2024-12-31')).toEqual({fromDate:'2024-01-01',toDate:'2024-12-31'});
  });
});
