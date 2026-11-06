'use client';

import Link from 'next/link';
import React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, MoreHorizontal, Plus, Search } from 'lucide-react';
import { getInitials } from '@/lib/student-display';
import { StudentModal } from '@/components/student-modal';
import { ManagementShell } from '@/components/management-shell';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type Student = {
  id: string; firstName: string; lastName: string; email: string | null; phone: string | null; status: 'ACTIVE' | 'INACTIVE';
  createdAt: string; enrollments: { classGroup: { name: string } }[];
};

async function fetchStudents(search: string, status: string): Promise<Student[]> {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (status) params.set('status', status);
  const response = await fetch(`${API_URL}/students${params.size ? `?${params}` : ''}`, { cache: 'no-store' });
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message ?? 'Could not load students.');
  return body.data as Student[];
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value));
}

function displayError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function StudentDirectory() {
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setStudents(await fetchStudents(search, statusFilter)); }
    catch (cause) { setError(displayError(cause)); }
    finally { setLoading(false); }
  }, [search, statusFilter]);

  useEffect(() => {
    let active = true;
    fetchStudents(search, statusFilter).then((data) => {
      if (active) { setStudents(data); setError(''); }
    }).catch((cause: unknown) => {
      if (active) setError(displayError(cause));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [search, statusFilter]);

  return <ManagementShell active="students" title="Students">
    <section className="welcome-row">
      <div><div className="eyebrow">STUDENT MANAGEMENT</div><h1>Students</h1><p>Search and manage your school directory.</p></div>
      <button className="primary-button" onClick={() => setFormOpen(true)}><Plus size={17} /> Add student</button>
    </section>

    {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void load()}>Try again</button></div>}

    <section className="panel students-panel student-directory-panel">
      <div className="panel-header"><div><h2>Student directory</h2><p>Search by name or email and filter by status.</p></div><button className="text-link" onClick={() => setFormOpen(true)}>Add student <Plus size={14} /></button></div>
      <div className="table-toolbar">
        <div className="search-box"><Search size={15} /><input aria-label="Search students by name or email" placeholder="Search name or email" value={search} onChange={(event) => { setLoading(true); setSearch(event.target.value); }} /></div>
        <label className="status-filter"><span className="sr-only">Filter by status</span><select aria-label="Filter by status" value={statusFilter} onChange={(event) => { setLoading(true); setStatusFilter(event.target.value); }}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>
        <button className="clear-filters" onClick={() => { setLoading(true); setSearch(''); setStatusFilter(''); }}>Clear filters</button>
      </div>
      <div className="student-table-wrap">
        <table className="student-table">
          <thead><tr><th>STUDENT</th><th>CLASS GROUP</th><th>DATE ADDED</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={4} className="table-message"><LoaderCircle className="spin" size={18} /> Loading students…</td></tr>}
            {!loading && !error && students.map((student, index) => <tr key={student.id}>
              <td><Link className="student-cell student-detail-link" href={`/students/${student.id}`}><span className={`student-avatar avatar-${index % 5}`}>{getInitials(student.firstName, student.lastName)}</span><span><strong>{student.firstName} {student.lastName}</strong><small>{student.email ?? 'No email added'}</small></span></Link></td>
              <td><span className="class-tag">{student.enrollments[0]?.classGroup.name ?? 'Not enrolled'}</span></td>
              <td className="date-cell">{formatDate(student.createdAt)}</td>
              <td className="row-actions"><button className="row-more" aria-label={`More options for ${student.firstName} ${student.lastName}`} aria-expanded={openMenuId === student.id} onClick={() => setOpenMenuId(openMenuId === student.id ? null : student.id)}><MoreHorizontal size={17} /></button>{openMenuId === student.id && <div className="row-menu"><button onClick={() => { setEditingStudent(student); setOpenMenuId(null); }}>Edit student</button></div>}</td>
            </tr>)}
            {!loading && !error && students.length === 0 && <tr><td colSpan={4} className="table-empty">{search || statusFilter ? 'No students match these filters.' : 'No students yet. Add your first student to get started.'}</td></tr>}
            {!loading && error && <tr><td colSpan={4} className="table-empty">Student information could not be loaded. Use Try again above to retry.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="panel-footer"><span>Showing {loading ? '—' : students.length} student{students.length === 1 ? '' : 's'}</span><span>{students.length} result{students.length === 1 ? '' : 's'}</span></div>
    </section>

    {(formOpen || editingStudent) && <StudentModal student={editingStudent} onClose={() => { setFormOpen(false); setEditingStudent(null); }} onSaved={() => { setFormOpen(false); setEditingStudent(null); void load(); }} />}
  </ManagementShell>;
}
