'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { LoaderCircle } from 'lucide-react';
import { ApiError, apiRequest } from '@/lib/management-api';
import { ManagementShell } from './management-shell';
import { StudentCreditBalance } from './student-credit-balance';
import { StudentGuardians } from './families-management';
import { EnrollmentManagement } from './enrollment-management';

type Student = { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; status: 'ACTIVE' | 'INACTIVE'; createdAt: string };

export function StudentDetails() {
  const params = useParams<{ id: string }>();
  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setStudent(await apiRequest<Student>(`/students/${params.id}`)); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Could not load this student.'); }
    finally { setLoading(false); }
  }, [params.id]);
  useEffect(() => {
    let active = true;
    apiRequest<Student>(`/students/${params.id}`).then((data) => { if (active) { setStudent(data); setError(''); } })
      .catch((err: unknown) => { if (active) setError(err instanceof ApiError ? err.message : 'Could not load this student.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params.id]);

  return <ManagementShell active="students" title="Student details">
    <div className="management-back"><Link href="/students">← All students</Link></div>
    {loading && <div className="management-state"><LoaderCircle className="spin" size={18} /> Loading student…</div>}
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => void load()}>Try again</button></div>}
    {!loading && student && <>
      <section className="welcome-row"><div><div className="eyebrow">STUDENT DETAILS</div><h1>{student.firstName} {student.lastName}</h1><p>{student.email ?? 'No email added'}{student.phone ? ` · ${student.phone}` : ''}</p></div><span className={`status-pill ${student.status === 'ACTIVE' ? 'status-active' : 'status-inactive'}`}>{student.status}</span></section>
      <div className="detail-stats"><div className="stat-card"><div className="stat-label">Student status</div><div className="stat-value small-value">{student.status}</div><div className="stat-note">Enrollment depends on an active student record.</div></div><div className="stat-card"><div className="stat-label">Student since</div><div className="stat-value small-value">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(student.createdAt))}</div><div className="stat-note">Profile created date</div></div></div>
      <section className="panel absence-panel"><h2>Make-up bookings</h2><p>Use available credits to book eligible classes and review upcoming or cancelled bookings.</p><Link href={`/make-up-bookings?studentId=${student.id}`}>Manage make-up bookings →</Link></section>
      <section className="panel absence-panel"><h2>Attendance and make-up history</h2><Link href={`/attendance/history?studentId=${student.id}`}>Original absence and replacement history</Link><p><Link href={`/attendance/reports?studentId=${student.id}`}>Attendance reports</Link></p></section>
      <section className="panel absence-panel"><h2>Billing account</h2><Link href={`/payments?tab=accounts&student=${student.id}`}>Manage billing account →</Link></section>
      <StudentGuardians studentId={student.id} />
      <StudentCreditBalance key={student.id} studentId={student.id} />
      <EnrollmentManagement studentId={student.id} />
    </>}
  </ManagementShell>;
}
