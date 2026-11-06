'use client';

import Link from 'next/link';
import React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, MoreHorizontal, Plus, Search } from 'lucide-react';
import { getInitials } from '@/lib/student-display';
import { StudentModal } from '@/components/student-modal';
import { ManagementShell } from '@/components/management-shell';
import { apiRequestPaginated, PaginationMetadata } from '@/lib/management-api';
import { useDirectoryQueryState } from '@/lib/directory-query-state';
import { DirectoryPagination } from '@/components/directory-pagination';

type Student = {
  id: string; firstName: string; lastName: string; email: string | null; phone: string | null; status: 'ACTIVE' | 'INACTIVE';
  createdAt: string; enrollments: { classGroup: { name: string } }[];
};

async function fetchStudents(search: string, status: string, page: number, pageSize: number, sortBy: string, sortOrder: string) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sortBy, sortOrder });
  if (search.trim()) params.set('search', search.trim());
  if (status) params.set('status', status);
  return apiRequestPaginated<Student>(`/students?${params}`);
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
  const [query, updateQuery] = useDirectoryQueryState({ status: '' });
  const { page, pageSize, search, status: statusFilter, sortBy, sortOrder } = query;
  const [pagination, setPagination] = useState<PaginationMetadata>({ page, pageSize, totalRecords: 0, totalPages: 0 });
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchStudents(search, statusFilter, page, pageSize, sortBy || 'lastName', sortOrder);
      setStudents(result.data); setPagination(result.pagination);
      if (page > Math.max(1, result.pagination.totalPages)) updateQuery({ page: Math.max(1, result.pagination.totalPages) });
    }
    catch (cause) { setError(displayError(cause)); }
    finally { setLoading(false); }
  }, [search, statusFilter, page, pageSize, sortBy, sortOrder, updateQuery]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => fetchStudents(search, statusFilter, page, pageSize, sortBy || 'lastName', sortOrder).then((result) => {
      if (active) {
        setStudents(result.data); setPagination(result.pagination); setError('');
        if (page > Math.max(1, result.pagination.totalPages)) updateQuery({ page: Math.max(1, result.pagination.totalPages) });
      }
    }).catch((cause: unknown) => {
      if (active) setError(displayError(cause));
    }).finally(() => {
      if (active) setLoading(false);
    }), 120);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search, statusFilter, page, pageSize, sortBy, sortOrder, updateQuery]);

  return <ManagementShell active="students" title="Students">
    <section className="welcome-row">
      <div><div className="eyebrow">STUDENT MANAGEMENT</div><h1>Students</h1><p>Search and manage your school directory.</p></div>
      <button className="primary-button" onClick={() => setFormOpen(true)}><Plus size={17} /> Add student</button>
    </section>

    {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void load()}>Try again</button></div>}

    <section className="panel students-panel student-directory-panel">
      <div className="panel-header"><div><h2>Student directory</h2><p>Search by name or email and filter by status.</p></div><button className="text-link" onClick={() => setFormOpen(true)}>Add student <Plus size={14} /></button></div>
      <div className="table-toolbar">
        <div className="search-box"><Search size={15} /><input aria-label="Search students by name or email" placeholder="Search name or email" value={search} onChange={(event) => { setLoading(true); updateQuery({ search: event.target.value }, true); }} /></div>
        <label className="status-filter"><span className="sr-only">Filter by status</span><select aria-label="Filter by status" value={statusFilter} onChange={(event) => { setLoading(true); updateQuery({ status: event.target.value }, true); }}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>
        <button className="clear-filters" onClick={() => { setLoading(true); updateQuery({ search: '', status: '' }, true); }}>Clear filters</button>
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
      <DirectoryPagination pagination={pagination} onPageChange={(next) => { setLoading(true); updateQuery({ page: next }); }} onPageSizeChange={(next) => { setLoading(true); updateQuery({ pageSize: next }, true); }} />
    </section>

    {(formOpen || editingStudent) && <StudentModal student={editingStudent} onClose={() => { setFormOpen(false); setEditingStudent(null); }} onSaved={() => { setFormOpen(false); setEditingStudent(null); void load(); }} />}
  </ManagementShell>;
}
