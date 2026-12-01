'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity, ArrowRight, Bell, CalendarDays, CircleHelp, Clock3,
  GraduationCap, ClipboardCheck, CreditCard, LoaderCircle, Menu, MoreHorizontal, Plus,
  Sparkles, Users, X
} from 'lucide-react';
import Link from 'next/link';
import { WorkspaceNavigation } from '@/components/management-shell';
import { ReportStatus, ReportTable } from '@/components/reporting-panels';
import { money } from '@/components/billing-common';
import { useReport, type DashboardReports } from '@/lib/reporting-api';
import { StudentModal } from '@/components/student-modal';

import { apiRequest } from '@/lib/management-api';
import { WorkspaceMenu, WorkspaceSummary } from '@/components/workspace-session';

type ActivityEntry = {
  id: string;
  entryType: 'PERSISTED' | 'PROJECTED';
  sessionId: string | null;
  occurrenceId: string | null;
  classGroupId: string;
  classGroupName: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  instructorId: string;
  instructorName: string;
  expectedStudentCount: number;
  status: string;
};
type Dashboard = {
  organization: { name: string; timezone: string };
  counts: { students: number; classGroups: number; instructors: number };
  weeklySchedule: { startDate: string; endDate: string; timeZone: string; count: number };
  todayActivity: { localDate: string; timeZone: string; entries: ActivityEntry[] };
};

async function fetchDashboardData(): Promise<Dashboard> {
  return apiRequest<Dashboard>('/dashboard/summary');
}

function displayError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
function dateLabel(value: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}
function localTime(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2020, 0, 1, hour, minute)));
}

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activityError, setActivityError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    setActivityError('');
    try {
      const data = await fetchDashboardData();
      setDashboard(data);
      if (!data.todayActivity || !Array.isArray(data.todayActivity.entries)) {
        setActivityError('Today’s activity is temporarily unavailable.');
      }
    } catch (err) {
      setError(displayError(err));
      setActivityError(displayError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchDashboardData().then((data) => {
      if (!active) return;
      setDashboard(data);
      if (!data.todayActivity || !Array.isArray(data.todayActivity.entries)) {
        setActivityError('Today’s activity is temporarily unavailable.');
      }
    }).catch((err: unknown) => {
      if (active) {
        const message = displayError(err);
        setError(message);
        setActivityError(message);
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const entries = dashboard?.todayActivity?.entries ?? [];
  const reports = useReport<DashboardReports>('/reporting/dashboard');
  const metrics = reports.data;
  const reportPeriod = metrics ? `fromDate=${metrics.fromDate}&toDate=${metrics.toDate}` : '';
  const attendanceQueue = '/attendance/operations?attention=NEEDS_ATTENTION' + (reportPeriod ? '&' + reportPeriod : '');
  const percentage = (rate: number | null | undefined) => rate == null ? '—' : rate.toLocaleString(undefined, {style:'percent',maximumFractionDigits:1});

  return (
    <div className="app-shell">
      {mobileNavOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-row"><div className="brand-mark"><Activity size={20} strokeWidth={2.5} /></div><span className="brand-name">activity<span>os</span></span><button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}><X size={18} /></button></div>
        <WorkspaceSummary fallbackName={dashboard?.organization.name} />
        <WorkspaceNavigation active="overview" studentCount={loading ? '—' : dashboard?.counts.students ?? '—'}/>
        <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><strong>Need a hand?</strong><p>We’re here to help you get set up.</p><a href="mailto:support@activityos.ai">Visit help center <ArrowRight size={13} /></a></div><button className="profile-row"><span className="profile-avatar">DA</span><span className="profile-copy"><strong>Dance Admin</strong><small>Administrator</small></span><MoreHorizontal size={18} /></button></div>
      </aside>

      <main className="main-area" id="overview">
        <header className="topbar"><button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={21} /></button><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div><div className="topbar-actions"><div className="local-badge"><span />Local development</div><button className="icon-button notification-button" aria-label="Notifications"><Bell size={19} /><i /></button><WorkspaceMenu /></div></header>
        <div className="content-wrap dashboard-content">
          <section className="welcome-row dashboard-welcome"><div><div className="eyebrow"><Sparkles size={14} /> PROVIDER OVERVIEW</div><h1>{dashboard?.organization.name ?? 'Your organization'} <span className="wave">✳</span></h1><p>Your activity operations at a glance.</p></div><button className="primary-button" onClick={() => setFormOpen(true)}><Plus size={17} /> Add student</button></section>
          {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void loadDashboard()}>Try again</button></div>}

          <section className="stats-grid dashboard-kpis" aria-label="Business dashboard metrics">
            <KpiCard href="/students?status=ACTIVE" icon={<Users size={18} />} label="Total students" value={dashboard?.counts.students} loading={loading} note="Active students" accent="violet" />
            <KpiCard href="/instructors?status=ACTIVE" icon={<GraduationCap size={19} />} label="Instructors" value={dashboard?.counts.instructors} loading={loading} note="Active teaching team" accent="peach" />
            <KpiCard href="/class-groups?status=ACTIVE" icon={<CalendarDays size={18} />} label="Class groups" value={dashboard?.counts.classGroups} loading={loading} note="Active groups" accent="blue" />
            <KpiCard href="/class-sessions" icon={<Clock3 size={18} />} label="Classes this week" value={dashboard?.weeklySchedule.count} loading={loading} note={dashboard?.weeklySchedule ? `${dashboard.weeklySchedule.startDate} – ${dashboard.weeklySchedule.endDate} · ${dashboard.weeklySchedule.timeZone}` : 'Current organization-local week'} accent="mint" />
            <KpiCard href={'/reporting/attendance' + (reportPeriod ? '?' + reportPeriod : '')} icon={<ClipboardCheck size={18}/>} label="Attendance rate" value={percentage(metrics?.attendance.rate)} loading={reports.loading}
              note={metrics ? `${metrics.attendance.numerator} / ${metrics.attendance.denominator} counted · Last 30 days` : 'Last 30 organization-local days'} accent="blue"/>
          </section>
          <ReportStatus loading={reports.loading} error={reports.error} retry={reports.reload}/>
          <div className="dashboard-zone-note">Weekly reporting uses the organization timezone: <strong>{dashboard?.weeklySchedule.timeZone ?? dashboard?.organization.timezone ?? '—'}</strong></div>

          <section className="dashboard-main-grid">
            <section className="panel dashboard-panel attention-panel" aria-labelledby="attention-title">
              <div className="panel-header"><div><h2 id="attention-title">Needs Your Attention</h2><p>Items that need administrator follow-up</p></div><span className="dashboard-section-icon"><Bell size={16}/></span></div>
              {metrics && <div className="attention-list">{([
                ['Pending attendance',metrics.pendingAttendance,attendanceQueue,'Ended classes in the last 30 days'],
                ['Available make-ups nearing expiry',metrics.expiringMakeUps,'/make-ups?status=AVAILABLE&expiresWithin=7','Expires through the next 7 days'],
                ['Pending or failed guardian invitations',metrics.openInvitations,'/families?invitation=OPEN','Open invitations by guardian'],
                ['Overdue invoices',metrics.financial.overdueCount,'/payments?tab=invoices&status=OVERDUE','Current unpaid balance past its due date'],
                ['Draft invoices',metrics.financial.draftCount,'/payments?tab=invoices&status=DRAFT','Awaiting review and issuance']
              ] as const).map(([label,count,href,description])=><Link className="attention-item" href={href} key={label}>
                <strong className="attention-time">{count}</strong><span className="attention-copy"><strong>{label}</strong><small>{description}</small></span><ArrowRight size={14}/>
              </Link>)}</div>}
            </section>

            <section className="panel dashboard-panel activity-panel" aria-labelledby="today-title">
              <div className="panel-header"><div><h2 id="today-title">Today’s Activity</h2><p>{dashboard?.todayActivity ? `${dateLabel(dashboard.todayActivity.localDate, { weekday: 'long', month: 'long', day: 'numeric' })} · ${dashboard.todayActivity.timeZone}` : 'Organization-local schedule'}</p></div><Link className="dashboard-text-link" href="/class-sessions">Open calendar <ArrowRight size={13} /></Link></div>
              {loading && <DashboardState label="Loading today’s classes…" />}
              {!loading && activityError && <DashboardState label={activityError} error />}
              {!loading && !activityError && entries.length === 0 && <DashboardState label="There are no classes scheduled today." />}
              {!loading && !activityError && entries.length > 0 && <div className="today-activity-list">{entries.map((entry) => <article className="today-activity-row" key={entry.id}>
                <div className="today-activity-time"><strong>{localTime(entry.startTime)}</strong><span>{localTime(entry.endTime)}</span></div>
                <div className="today-activity-details"><Link href={entry.sessionId ? `/class-sessions?sessionId=${entry.sessionId}` : `/class-sessions?date=${entry.sessionDate}&classGroupId=${entry.classGroupId}`}><strong>{entry.classGroupName}</strong></Link><span>{entry.instructorName} · {entry.expectedStudentCount} expected students</span>{entry.timeZone !== dashboard?.todayActivity.timeZone && <small>Local time: {entry.timeZone}</small>}</div>
                <div className="today-activity-meta"><span className={`status-pill ${entry.status === 'CANCELLED' ? 'status-inactive' : 'status-active'}`}>{entry.status.toLowerCase().replaceAll('_', ' ')}</span><small>{entry.entryType === 'PERSISTED' ? 'Saved session' : 'Recurring projection'}</small></div>
              </article>)}</div>}
            </section>
          </section>

          {metrics && <>
            <section className="panel dashboard-panel">
              <div className="panel-header"><div><h2>Upcoming classes</h2><p>Next 7 days through {metrics.upcomingTo} · Up to 12 classes</p></div><Link href="/class-sessions">Open schedule</Link></div>
              <ReportTable label="Upcoming classes" columns={['Class', 'Date', 'Start time', 'Time zone', 'Tutor', 'Location']} empty={!metrics.upcoming.length?'No upcoming classes in the next 7 days.':undefined}>
                {metrics.upcoming.map(row=><tr key={row.id}><th scope="row"><Link className="dashboard-class-link" href={row.sessionId ? `/class-sessions?sessionId=${row.sessionId}` : `/class-sessions?date=${row.sessionDate}&classGroupId=${row.groupId}`}>{row.group}</Link></th>
                  <td>{row.date}</td><td>{localTime(row.start)}</td>
                  <td title={row.timezone}>{new Intl.DateTimeFormat('en-US', {timeZone: row.timezone, timeZoneName: 'short'})
                    .formatToParts(new Date(row.startsAt)).find(part => part.type === 'timeZoneName')?.value ?? row.timezone}</td>
                  <td>{row.tutor}</td><td>{row.location || 'Not set'}</td></tr>)}
              </ReportTable>
            </section>
            <section className="panel dashboard-panel">
              <div className="panel-header"><div><h2>Financial summary</h2><p>Invoiced and net collections this month · Outstanding and overdue now</p></div><Link href="/reporting/financial">Open financial reports</Link></div>
              <ReportTable label="Financial summary" columns={['Currency','Invoiced','Collected','Outstanding','Overdue']}>
                {metrics.financial.groups.map(group=><tr key={group.currency}><th scope="row">{group.currency}</th>
                  {[group.billed,group.collected,group.outstanding,group.overdue].map((value,index)=><td key={index}>{money(value,group.currency)}</td>)}</tr>)}
              </ReportTable>
            </section>
          </>}

          <section className="dashboard-quick-actions" aria-labelledby="quick-actions-title"><div className="dashboard-quick-heading"><div><div className="eyebrow">GET THINGS DONE</div><h2 id="quick-actions-title">Quick actions</h2></div></div><div className="quick-action-grid"><button className="quick-action" onClick={() => setFormOpen(true)}><span className="quick-action-icon violet"><Users size={17} /></span><span><strong>Add student</strong><small>Create a student profile</small></span><ArrowRight size={15} /></button><Link className="quick-action" href="/instructors?action=create"><span className="quick-action-icon peach"><GraduationCap size={17} /></span><span><strong>Add instructor</strong><small>Grow your teaching team</small></span><ArrowRight size={15} /></Link><Link className="quick-action" href="/class-sessions?action=create"><span className="quick-action-icon blue"><Plus size={17} /></span><span><strong>Schedule a class</strong><small>Create a session</small></span><ArrowRight size={15} /></Link>
          <Link className="quick-action" href={attendanceQueue}><span className="quick-action-icon mint"><ClipboardCheck size={17}/></span><span><strong>Take attendance</strong><small>Open the attendance queue</small></span><ArrowRight size={15}/></Link>
          <Link className="quick-action" href="/payments?tab=invoices#generate-invoices"><span className="quick-action-icon violet"><CreditCard size={17}/></span><span><strong>Generate invoices</strong><small>Preview a draft billing run</small></span><ArrowRight size={15}/></Link></div></section>

          <footer className="page-footer"><span>© 2026 activityos.ai</span><span><i className={`footer-status ${error ? 'footer-status-error' : ''}`} /> {error ? 'API unavailable' : dashboard ? 'Connected to API' : 'Connecting to API'}</span><span>Made for activity providers <span className="footer-heart">♥</span></span></footer>
        </div>
      </main>
      {formOpen && <StudentModal student={null} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); void loadDashboard(); }} />}
    </div>
  );
}

function KpiCard({ href, icon, label, value, loading, note, accent }: { href: string; icon: React.ReactNode; label: string; value?: number | string; loading: boolean; note: string; accent: string }) {
  return <Link href={href} className="stat-card dashboard-kpi-card"><div className="stat-top"><span className={`stat-icon ${accent}`}>{icon}</span><ArrowRight size={15} className="kpi-arrow" /></div><div className="stat-label">{label}</div><div className="stat-value">{loading ? <span className="skeleton skeleton-number" /> : value ?? '—'}</div><div className="stat-note">{note}</div></Link>;
}

function DashboardState({ label, error = false }: { label: string; error?: boolean }) {
  return <div className={`dashboard-state ${error ? 'dashboard-state-error' : ''}`} role={error ? 'alert' : 'status'}>{error ? label : <><LoaderCircle className="spin" size={16} />{label}</>}</div>;
}
