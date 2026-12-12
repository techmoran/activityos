'use client';

import Link from 'next/link';
import React from 'react';
import { WorkspaceMenu, WorkspaceSummary,useWorkspace } from './workspace-session';
import { useState } from 'react';
import { Activity, BarChart3, CalendarDays, Clock3, CreditCard, GraduationCap, LayoutDashboard, Menu, Settings2, Users, X } from 'lucide-react';

type ActivePage = 'overview' | 'families' | 'instructors' | 'classes' | 'students' | 'sessions' | 'attendance' | 'credits' | 'bookings' | 'make-ups' | 'reporting' | 'payments' | 'settings';

export function ManagementShell({ active, title, children }: { active: ActivePage; title: string; children: React.ReactNode }) {
  const instructor=useWorkspace()?.active?.access===false;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  return <div className="app-shell">
    {mobileNavOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
    <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
      <div className="brand-row"><div className="brand-mark"><Activity size={20} strokeWidth={2.5} /></div><span className="brand-name">activity<span>os</span></span><button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}><X size={18} /></button></div>
      <WorkspaceSummary />
      <WorkspaceNavigation active={active}/>
      <div className="sidebar-bottom"><div className="help-card"><strong>Need a hand?</strong><p>We’re here to help you get set up.</p><a href="mailto:support@activityos.ai">Visit help center →</a></div><div className="profile-row"><span className="profile-avatar">DA</span><span className="profile-copy"><strong>{instructor?'Instructor':'Dance Admin'}</strong><small>{instructor?'Assigned classes & attendance':'Administrator'}</small></span></div></div>
    </aside>
    <main className="main-area"><header className="topbar"><button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={21} /></button><div className="breadcrumbs"><Link href="/">Workspace</Link><span className="crumb-slash">/</span><strong>{title}</strong></div><div className="topbar-actions"><div className="local-badge"><span />Local development</div><WorkspaceMenu /></div></header><div className="content-wrap">{children}</div></main>
  </div>;
}

export function WorkspaceNavigation({active, studentCount}: {active: ActivePage; studentCount?: number | string}) {
  const workspace=useWorkspace();
  if(workspace?.active&&!workspace.active.access&&workspace.active.instructorAccess)return <><div className="nav-label">INSTRUCTOR</div><nav className="main-nav" aria-label="Instructor navigation"><Link className="nav-link active" href="/instructor"><CalendarDays size={18}/><span>My Classes</span></Link></nav></>;
  return <>
      <div className="nav-label">WORKSPACE</div>
      <nav className="main-nav" aria-label="Main navigation">
        <Link className={`nav-link ${active === 'overview' ? 'active' : ''}`} href="/"><LayoutDashboard size={18} /><span>Overview</span></Link>
        <Link className={`nav-link ${active === 'students' ? 'active' : ''}`} href="/students"><Users size={18} /><span>Students</span>{studentCount !== undefined && <span className="nav-count">{studentCount}</span>}</Link>
        <Link className={`nav-link ${active === 'families' ? 'active' : ''}`} href="/families"><Users size={18} /><span>Families</span></Link>
        <Link className={`nav-link ${active === 'classes' ? 'active' : ''}`} href="/class-groups"><CalendarDays size={18} /><span>Class groups</span></Link>
        <Link className={`nav-link ${active === 'instructors' ? 'active' : ''}`} href="/instructors"><GraduationCap size={18} /><span>Instructors</span></Link>
      </nav>
      <div className="nav-label nav-label-lower">MANAGE</div>
      <nav className="main-nav" aria-label="Management navigation">
        <Link className={`nav-link ${active === 'sessions' ? 'active' : ''}`} href="/class-sessions"><Clock3 size={18} /><span>Class Sessions</span></Link>
        <Link className={`nav-link ${active === 'attendance' ? 'active' : ''}`} href="/attendance"><Users size={18} /><span>Attendance</span></Link>
        <Link className={`nav-link ${['credits', 'bookings', 'make-ups'].includes(active) ? 'active' : ''}`} href="/make-ups"><CalendarDays size={18} /><span>Make-ups</span></Link>
        <Link className={`nav-link ${active === 'reporting' ? 'active' : ''}`} href="/reporting"><BarChart3 size={18} /><span>Reporting</span></Link>
        <Link className={`nav-link ${active === 'payments' ? 'active' : ''}`} href="/payments"><CreditCard size={18} /><span>Payments</span></Link>
        <Link className={`nav-link ${active === 'settings' ? 'active' : ''}`} href="/settings"><Settings2 size={18} /><span>Settings</span></Link>
      </nav>
  </>;
}
