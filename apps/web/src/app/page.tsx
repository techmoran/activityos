'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity, ArrowRight, Bell, CalendarDays, Check, ChevronDown,
  CircleHelp, Clock3, GraduationCap, LayoutDashboard, LoaderCircle, Menu,
  MoreHorizontal, Plus, Search, Settings2, Sparkles, Users, X
} from 'lucide-react';
import { getInitials } from '@/lib/student-display';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type Student = {
  id: string; firstName: string; lastName: string; email: string | null;
  createdAt: string; enrollments: { classGroup: { name: string } }[];
};
type Group = { id: string; name: string; capacity: number; instructorName: string; enrolledCount: number };
type Dashboard = {
  organization: { name: string };
  counts: { students: number; classGroups: number; instructors: number };
  recentStudents: Student[];
  classGroups: Group[];
};

async function fetchDashboardData(): Promise<Dashboard> {
  const response = await fetch(`${API_URL}/dashboard/summary`, { cache: 'no-store' });
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message ?? 'Could not load the dashboard.');
  return body.data as Dashboard;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value));
}

function displayError(error: unknown) {
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [search, setSearch] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setDashboard(await fetchDashboardData());
    } catch (err) {
      setError(displayError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchDashboardData().then((data) => {
      if (active) setDashboard(data);
    }).catch((err: unknown) => {
      if (active) setError(displayError(err));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const students = dashboard?.recentStudents.filter((student) =>
    `${student.firstName} ${student.lastName}`.toLowerCase().includes(search.toLowerCase())
  ) ?? [];

  return (
    <div className="app-shell">
      {mobileNavOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><Activity size={20} strokeWidth={2.5} /></div>
          <span className="brand-name">activity<span>os</span></span>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}><X size={18} /></button>
        </div>

        <button className="org-switcher">
          <span className="org-avatar">D</span>
          <span className="org-copy"><strong>{dashboard?.organization.name ?? 'Loading organization…'}</strong><small>Provider workspace</small></span>
          <ChevronDown size={15} />
        </button>

        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <a className="nav-link active" href="#overview"><LayoutDashboard size={18} /><span>Overview</span></a>
          <a className="nav-link" href="#students"><Users size={18} /><span>Students</span><span className="nav-count">{dashboard?.counts.students ?? '—'}</span></a>
          <a className="nav-link" href="#classes"><CalendarDays size={18} /><span>Class groups</span></a>
          <a className="nav-link" href="#instructors"><GraduationCap size={18} /><span>Instructors</span></a>
        </nav>

        <div className="nav-label nav-label-lower">MANAGE</div>
        <nav className="main-nav" aria-label="Management navigation">
          <a className="nav-link muted-link" href="#schedule"><Clock3 size={18} /><span>Schedule</span><span className="soon-pill">Soon</span></a>
          <a className="nav-link muted-link" href="#settings"><Settings2 size={18} /><span>Settings</span></a>
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><CircleHelp size={17} /></div>
            <strong>Need a hand?</strong>
            <p>We’re here to help you get set up.</p>
            <a href="mailto:support@activityos.ai">Visit help center <ArrowRight size={13} /></a>
          </div>
          <button className="profile-row">
            <span className="profile-avatar">DA</span>
            <span className="profile-copy"><strong>Dance Admin</strong><small>Administrator</small></span>
            <MoreHorizontal size={18} />
          </button>
        </div>
      </aside>

      <main className="main-area" id="overview">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={21} /></button>
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div>
          <div className="topbar-actions">
            <div className="local-badge"><span />Local development</div>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={19} /><i /></button>
            <span className="top-avatar">DA</span>
          </div>
        </header>

        <div className="content-wrap">
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><Sparkles size={14} /> YOUR PROVIDER OVERVIEW</div>
              <h1>Good morning, Dance Admin <span className="wave">✳</span></h1>
              <p>Here’s what’s happening at your school today.</p>
            </div>
            <button className="primary-button" onClick={() => setFormOpen(true)}><Plus size={17} /> Add student</button>
          </section>

          {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void loadDashboard()}>Try again</button></div>}

          <section className="stats-grid" aria-label="School totals">
            <StatCard icon={<Users size={18} />} label="Total students" value={dashboard?.counts.students} loading={loading} note="Active students" accent="violet" />
            <StatCard icon={<CalendarDays size={18} />} label="Class groups" value={dashboard?.counts.classGroups} loading={loading} note="Active groups" accent="blue" />
            <StatCard id="instructors" icon={<GraduationCap size={19} />} label="Instructors" value={dashboard?.counts.instructors} loading={loading} note="On your teaching team" accent="peach" />
            <div className="stat-card stat-highlight">
              <div className="stat-top"><span className="stat-icon mint"><Activity size={18} /></span><span className="stat-period">THIS SCHOOL</span></div>
              <div className="stat-value small-value">{dashboard?.organization.name ?? '—'}</div>
              <div className="stat-note">Your activity management hub</div>
            </div>
          </section>

          <section className="overview-grid">
            <div className="panel students-panel" id="students">
              <div className="panel-header">
                <div><h2>Recently added students</h2><p>Your latest registrations</p></div>
                <a className="text-link" href="#students">View all <ArrowRight size={14} /></a>
              </div>
              <div className="table-toolbar"><div className="search-box"><Search size={15} /><input aria-label="Search recent students" placeholder="Search students" value={search} onChange={(event) => setSearch(event.target.value)} /></div><button className="filter-button">Recent <ChevronDown size={14} /></button></div>
              <div className="student-table-wrap">
                <table className="student-table">
                  <thead><tr><th>STUDENT</th><th>CLASS GROUP</th><th>DATE ADDED</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {loading && <tr><td colSpan={4} className="table-message"><LoaderCircle className="spin" size={18} /> Loading students…</td></tr>}
                    {!loading && !error && students.map((student, index) => (
                      <tr key={student.id}>
                        <td><div className="student-cell"><span className={`student-avatar avatar-${index % 5}`}>{getInitials(student.firstName, student.lastName)}</span><span><strong>{student.firstName} {student.lastName}</strong><small>{student.email ?? 'No email added'}</small></span></div></td>
                        <td><span className="class-tag">{student.enrollments[0]?.classGroup.name ?? 'Not enrolled'}</span></td>
                        <td className="date-cell">{formatDate(student.createdAt)}</td>
                        <td><button className="row-more" aria-label={`More options for ${student.firstName}`}><MoreHorizontal size={17} /></button></td>
                      </tr>
                    ))}
                    {!loading && !error && students.length === 0 && <tr><td colSpan={4} className="table-empty">{search ? 'No recent students match your search.' : 'No students yet. Add your first student to get started.'}</td></tr>}
                    {!loading && error && <tr><td colSpan={4} className="table-empty">Student data is unavailable.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="panel-footer"><span>Showing {loading ? '—' : students.length} of the latest 5 students</span><button className="pagination-button" disabled>Previous</button><button className="pagination-button" disabled>Next</button></div>
            </div>

            <div className="panel classes-panel" id="classes">
              <div className="panel-header">
                <div><h2>Class groups</h2><p>Enrollment at a glance</p></div>
                <button className="more-button" aria-label="Class group options"><MoreHorizontal size={19} /></button>
              </div>
              <div className="classes-list">
                {loading && <div className="class-state"><LoaderCircle className="spin" size={18} /> Loading class groups…</div>}
                {!loading && !error && dashboard?.classGroups.map((group, index) => {
                  const percentage = group.capacity > 0 ? Math.min(100, Math.round((group.enrolledCount / group.capacity) * 100)) : 0;
                  return <div className="class-item" key={group.id}>
                    <div className="class-color" data-color={index % 3}><CalendarDays size={17} /></div>
                    <div className="class-info"><div className="class-title-row"><strong>{group.name}</strong><span>{group.enrolledCount}/{group.capacity}</span></div><div className="class-meta">{group.instructorName}<span>·</span>{group.capacity - group.enrolledCount} spots left</div><div className="progress-track"><div className="progress-fill" style={{ width: `${percentage}%` }} /></div></div>
                  </div>;
                })}
                {!loading && !error && dashboard?.classGroups.length === 0 && <div className="class-state">No class groups have been added yet.</div>}
                {!loading && error && <div className="class-state">Class group data is unavailable.</div>}
              </div>
              <a className="classes-link" href="#classes">View all class groups <ArrowRight size={14} /></a>
            </div>
          </section>

          <section className="bottom-banner">
            <div className="banner-art"><div className="banner-orbit orbit-one" /><div className="banner-orbit orbit-two" /><span><Sparkles size={22} /></span></div>
            <div className="banner-copy"><span className="banner-kicker">A LITTLE MORE PEACE OF MIND</span><h3>Less coordination. More participation.</h3><p>Keep your school’s people and programs organized in one place.</p></div>
            <div className="banner-decoration"><span /><span /><span /><span /><span /></div>
            <a className="banner-link" href="#students">Explore your workspace <ArrowRight size={15} /></a>
          </section>

          <footer className="page-footer"><span>© 2026 activityos.ai</span><span><i className={`footer-status ${error ? 'footer-status-error' : ''}`} /> {error ? 'API unavailable' : dashboard ? 'Connected to API' : 'Connecting to API'}</span><span>Made for activity providers <span className="footer-heart">♥</span></span></footer>
        </div>
      </main>

      {formOpen && <AddStudentModal onClose={() => setFormOpen(false)} onCreated={() => { setFormOpen(false); void loadDashboard(); }} />}
    </div>
  );
}

function StatCard({ id, icon, label, value, loading, note, accent }: { id?: string; icon: React.ReactNode; label: string; value?: number; loading: boolean; note: string; accent: string }) {
  return <div id={id} className="stat-card"><div className="stat-top"><span className={`stat-icon ${accent}`}>{icon}</span></div><div className="stat-label">{label}</div><div className="stat-value">{loading ? <span className="skeleton skeleton-number" /> : value ?? '—'}</div><div className="stat-note">{note}</div></div>;
}

function AddStudentModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/students`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName, lastName, email: email || undefined, phone: phone || undefined })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? 'Could not add student.');
      setSuccess(true);
      window.setTimeout(onCreated, 650);
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="student-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className="modal-heading"><div className="modal-icon"><Users size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>
      <div className="modal-intro"><h2 id="modal-title">Add a student</h2><p>Add a student profile to your school directory. You can update their details later.</p></div>
      {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>Student added</strong><p>The dashboard is updating with the new student.</p></div></div> : <form onSubmit={handleSubmit}>
        <div className="form-grid"><label>First name <span>*</span><input required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="e.g. Maya" autoFocus /></label><label>Last name <span>*</span><input required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="e.g. Patel" /></label></div>
        <label>Email address <small>OPTIONAL</small><input type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="family@example.com" /></label>
        <label>Phone number <small>OPTIONAL</small><input type="tel" maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="(555) 000-0000" /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? <><LoaderCircle className="spin" size={16} /> Saving…</> : <><Plus size={16} /> Add student</>}</button></div>
      </form>}
    </section>
  </div>;
}
