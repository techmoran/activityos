import { evaluateAbsence } from './absence-requests.service';
const policy={id:'policy',minimumNoticeHours:24,eligibleAbsenceStatuses:['ABSENT','EXCUSED'] as Array<'ABSENT'|'EXCUSED'>};
const recordedAt=new Date('2030-01-01T10:00:00Z');
describe('Absence notice evaluation',()=>{
 it('accepts the exact 24-hour boundary and keeps eligibility separate from credit issuance',()=>{const r=evaluateAbsence(policy,{startsAt:new Date('2030-01-02T10:00:00Z'),endsAt:new Date('2030-01-02T11:00:00Z')},recordedAt,null,null);expect(r.eligibility).toBe('ELIGIBLE_PENDING_ATTENDANCE');expect(r.snapshot).toMatchObject({noticeResult:'ON_TIME',creditIssued:false});});
 it('does not treat a backdated claim as authoritative notice',()=>{const r=evaluateAbsence(policy,{startsAt:new Date('2030-01-02T09:59:59Z'),endsAt:new Date('2030-01-02T11:00:00Z')},recordedAt,new Date('2029-01-01'),null);expect(r.eligibility).toBe('PENDING_REVIEW');expect(r.snapshot.noticeResult).toBe('LATE');});
 it('requires verified qualifying attendance for fully eligible historical requests',()=>{const o={startsAt:new Date('2024-01-02T10:00:00Z'),endsAt:new Date('2024-01-02T11:00:00Z')};const time=new Date('2024-01-01T00:00:00Z');expect(evaluateAbsence(policy,o,time,null,{status:'ABSENT',submitted:true}).eligibility).toBe('ELIGIBLE');expect(evaluateAbsence(policy,o,time,null,{status:'PRESENT',submitted:true},true).eligibility).toBe('INELIGIBLE');});
});
