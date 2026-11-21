'use client';
import {ParticipationEditor} from './attendance-sections';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, Search, Users } from 'lucide-react';
import { ApiError, apiRequest, ClassGroup, jsonBody } from '@/lib/management-api';
import { LookupSelect } from './lookup-select';

type Enrollment = {
  id: string; status: 'ACTIVE' | 'INACTIVE'; enrolledAt: string; endedAt: string | null;
  endReason: 'DEACTIVATED' | 'TRANSFERRED' | null; transferToEnrollmentId: string | null;
  student: { id: string; firstName: string; lastName: string; email: string | null; status: 'ACTIVE' | 'INACTIVE' };
  classGroup: ClassGroup & { activeEnrollmentCount: number; remainingCapacity: number; isFull: boolean };
  transferFrom: { id: string; classGroup: { id: string; name: string } } | null;
};
type StudentOption = { id: string; firstName: string; lastName: string; email: string | null; status: 'ACTIVE' | 'INACTIVE' };
function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Could not complete this enrollment action.'; }
function dateLabel(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)); }

export function EnrollmentManagement({ classGroupId, studentId, onChanged }: { classGroupId?: string; studentId?: string; onChanged?: () => void }) {
  const [rows, setRows] = useState<Enrollment[]>([]);
  const [studentOption, setStudentOption] = useState<StudentOption | null>(null);
  const [groupOption, setGroupOption] = useState<ClassGroup | null>(null);
  const [transferGroupOption, setTransferGroupOption] = useState<ClassGroup | null>(null);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [sectionId,setSectionId]=useState('');
  const [transferGroup, setTransferGroup] = useState('');
  const [transferSectionId,setTransferSectionId]=useState('');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [success, setSuccess] = useState('');
  const lock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ status });
      if (search.trim()) params.set('search', search.trim());
      const path = classGroupId ? `/class-groups/${classGroupId}/enrollments` : `/students/${studentId}/enrollments`;
      setRows(await apiRequest<Enrollment[]>(`${path}?${params}`));
    } catch (err) { setError(errorMessage(err)); }
    finally { setLoading(false); }
  }, [classGroupId, studentId, search, status]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ status });
    if (search.trim()) params.set('search', search.trim());
    const path = classGroupId ? `/class-groups/${classGroupId}/enrollments` : `/students/${studentId}/enrollments`;
    apiRequest<Enrollment[]>(`${path}?${params}`).then((data) => { if (active) { setRows(data); setError(''); } })
      .catch((err: unknown) => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [classGroupId, studentId, search, status]);
  async function addEnrollment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (lock.current) return;
    const nextStudent = studentId ?? selectedStudent;
    const nextGroup = classGroupId ?? selectedGroup;
    if (!nextStudent || !nextGroup) { setFieldError('Select a student and class group.'); return; }
    lock.current = true; setSaving(true); setError(''); setFieldError(''); setSuccess('');
    try {
      await apiRequest('/enrollments', { method: 'POST', ...jsonBody({ studentId: nextStudent, classGroupId: nextGroup,...(sectionId?{sectionId}:{}) }) });
      setSelectedStudent(''); setSelectedGroup(''); setStudentOption(null); setGroupOption(null); setSuccess('Enrollment added.'); await load(); onChanged?.();
    } catch (err) { setError(errorMessage(err)); setFieldError(err instanceof ApiError ? Object.values(err.fields ?? {})[0] ?? '' : ''); }
    finally { setSaving(false); lock.current = false; }
  }

  async function changeStatus(row: Enrollment, next: 'INACTIVE' | 'ACTIVE') {
    if (lock.current) return;
    lock.current = true; setBusyId(row.id); setError(''); setFieldError(''); setSuccess('');
    try {
      if (next === 'INACTIVE') await apiRequest(`/enrollments/${row.id}`, { method: 'PATCH', ...jsonBody({ status: next }) });
      else await apiRequest('/enrollments', { method: 'POST', ...jsonBody({ studentId: row.student.id, classGroupId: row.classGroup.id }) });
      setSuccess(next === 'ACTIVE' ? 'New enrollment period started.' : 'Enrollment deactivated.'); await load(); onChanged?.();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusyId(''); lock.current = false; }
  }

  async function transfer(row: Enrollment) {
    if (!transferGroup || lock.current) return;
    lock.current = true; setBusyId(row.id); setError(''); setSuccess('');
    try {
      await apiRequest(`/enrollments/${row.id}/transfer`, { method: 'POST', ...jsonBody({ destinationClassGroupId: transferGroup,...(transferSectionId?{destinationSectionId:transferSectionId}:{}) }) });
      setTransferGroup(''); setTransferGroupOption(null); setSuccess('Student transferred.'); await load(); onChanged?.();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusyId(''); lock.current = false; }
  }

  const panelTitle = classGroupId ? 'Enrolled students' : 'Class group enrollment history';
  return <section className="panel management-panel enrollment-panel">
    <div className="panel-header"><div><h2>{panelTitle}</h2><p>Enrollment periods are retained when a student leaves or transfers.</p></div></div>
    {classGroupId && <form className="enrollment-add-form" onSubmit={addEnrollment}>
      <LookupSelect<StudentOption> required endpoint="/students/lookup" label="Add an active student" status="ACTIVE" value={selectedStudent} selectedOption={studentOption} onChange={(id, option) => { setSelectedStudent(id); setStudentOption(option); }} renderOption={(student) => `${student.firstName} ${student.lastName}${student.email ? ` · ${student.email}` : ''}`} placeholder="Search students" />
      {(classGroupId||selectedGroup)&&<LookupSelect<{id:string;name:string}> label="Initial regular section" endpoint={`/class-groups/${classGroupId||selectedGroup}/attendance-sections`} value={sectionId} onChange={setSectionId} renderOption={s=>s.name} placeholder="Optional; blank retains all group sessions"/>}<button className="primary-button" type="submit" disabled={saving}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : 'Add enrollment'}</button>
    </form>}
    {studentId && <form className="enrollment-add-form" onSubmit={addEnrollment}>
      <LookupSelect<ClassGroup> required endpoint="/class-groups/lookup" label="Add to active class group" status="ACTIVE" value={selectedGroup} selectedOption={groupOption} onChange={(id, option) => { setSelectedGroup(id);setSectionId(''); setGroupOption(option); }} renderOption={(group) => `${group.name} · ${group.remainingCapacity} spots`} placeholder="Search class groups" />
      <button className="primary-button" type="submit" disabled={saving}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : 'Add enrollment'}</button>
    </form>}
    {(success || error) && <div className={error ? 'error-banner enrollment-message' : 'success-message enrollment-message'} role={error ? 'alert' : 'status'}>{error || success}{fieldError && <small>{fieldError}</small>}</div>}
    <div className="table-toolbar enrollment-toolbar"><div className="search-box"><Search size={15} /><input aria-label="Search enrollment history" placeholder={classGroupId ? 'Search student name or email' : 'Search class group or student'} value={search} onChange={(event) => setSearch(event.target.value)} /></div><select aria-label="Filter enrollment status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></div>
    <div className="management-list">
      {loading && <div className="management-state"><LoaderCircle className="spin" size={18} /> Loading enrollments…</div>}
      {!loading && rows.map((row) => <article className="management-row enrollment-row" key={row.id}>
        <div className="class-color"><Users size={17} /></div>
        <div className="management-main"><strong>{classGroupId ? `${row.student.firstName} ${row.student.lastName}` : row.classGroup.name}</strong><small>{classGroupId ? (row.student.email ?? 'No email added') : `${row.classGroup.instructor.firstName} ${row.classGroup.instructor.lastName} · ${row.student.firstName} ${row.student.lastName}`}</small><span className="management-subline">Started {dateLabel(row.enrolledAt)}{row.endedAt ? ` · Ended ${dateLabel(row.endedAt)}` : ''}{row.endReason === 'TRANSFERRED' && row.transferToEnrollmentId ? ' · Transferred to another group' : ''}{row.transferFrom ? ` · Transferred from ${row.transferFrom.classGroup.name}` : ''}</span>{row.status === 'ACTIVE' && <span className="management-subline">{row.classGroup.activeEnrollmentCount}/{row.classGroup.capacity} active · {row.classGroup.remainingCapacity} spots available{row.classGroup.organization.timezone ? ` · ${row.classGroup.organization.timezone}` : ''}</span>}</div>
        <span className={`status-pill ${row.status === 'ACTIVE' ? 'status-active' : 'status-inactive'}`}>{row.status}</span>
        <ParticipationEditor enrollmentId={row.id} groupId={row.classGroup.id}/>
        <div className="management-actions">
          {row.status === 'ACTIVE' && <button className="secondary-button" disabled={busyId === row.id} onClick={() => void changeStatus(row, 'INACTIVE')}>Deactivate</button>}
          {row.status === 'INACTIVE' && row.student.status === 'ACTIVE' && row.classGroup.status === 'ACTIVE' && <button className="secondary-button" disabled={busyId === row.id || row.classGroup.isFull} onClick={() => void changeStatus(row, 'ACTIVE')}>Re-enroll</button>}
          {row.status === 'ACTIVE' && <><LookupSelect<ClassGroup> required endpoint="/class-groups/lookup" label={`Transfer ${row.student.firstName} ${row.student.lastName}`} status="ACTIVE" value={transferGroup} selectedOption={transferGroupOption} onChange={(id, option) => { setTransferGroup(id);setTransferSectionId(''); setTransferGroupOption(option); }} renderOption={(group) => `${group.name} · ${group.remainingCapacity} spots`} placeholder="Search destination groups" />{transferGroup&&<LookupSelect<{id:string;name:string}> label="Transfer regular section" endpoint={`/class-groups/${transferGroup}/attendance-sections`} value={transferSectionId} onChange={setTransferSectionId} renderOption={s=>s.name}/>}<button className="secondary-button" disabled={!transferGroup || transferGroup === row.classGroup.id || busyId === row.id} onClick={() => void transfer(row)}>{busyId === row.id ? 'Working…' : 'Transfer'}</button></>}
        </div>
      </article>)}
      {!loading && rows.length === 0 && <div className="management-state">No enrollments match these filters.</div>}
    </div>
  </section>;
}
