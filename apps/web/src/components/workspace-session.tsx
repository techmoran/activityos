'use client';

import { useAuth, UserButton } from '@clerk/nextjs';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React, { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiRequest, setApiIdentity } from '@/lib/management-api';

export type Workspace = { id: string; name: string; timezone: string; roles: string[]; access: boolean;instructorAccess?:boolean };
export type WorkspaceDirectory = {
  accountId: string;
  workspaces: Workspace[];
  legal: { terms: { url: string; version: string }; privacy: { url: string; version: string } } | null;
};
type WorkspaceState = WorkspaceDirectory & { active?: Workspace; select: (id: string,destination?:string) => void };
const WorkspaceContext = createContext<WorkspaceState | null>(null);
export const useWorkspace = () => useContext(WorkspaceContext);
const roleLabel = (roles: string[]) => roles.map(role => ({
  OWNER: 'Owner', ADMINISTRATOR: 'Administrator', INSTRUCTOR: 'Instructor', FINANCE_MANAGER: 'Finance manager'
}[role] ?? role)).join(', ');

function WorkspaceLoading({ label }: { label: string }) {
  return <main className="identity-screen"><p role="status">{label}</p></main>;
}

function SignedInWorkspace({ children, userId, getToken }: {
  children: ReactNode; userId: string; getToken: () => Promise<string | null>;
}) {
  const pathname = usePathname();
  const key = `activityos.workspace.${userId}`;
  const [directory, setDirectory] = useState<WorkspaceDirectory>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState('');
  const [readyFor, setReadyFor] = useState<string>();
  const [switching, setSwitching] = useState(false);
  const active = directory?.workspaces.find(workspace => (workspace.access||workspace.instructorAccess) && workspace.id === selected);

  useEffect(() => {
    let current = true;
    const clear = setApiIdentity({ getToken });
    apiRequest<WorkspaceDirectory>('/workspaces').then(data => {
      if (!current) return;
      const saved = window.localStorage.getItem(key) ?? sessionStorage.getItem(key);
      const available = data.workspaces.filter(workspace => workspace.access||workspace.instructorAccess);
      const resolved = available.find(workspace => workspace.id === saved) ?? (available.length === 1 ? available[0] : undefined);
      if (resolved) window.localStorage.setItem(key, resolved.id);
      setSelected(resolved?.id);
      setDirectory(data);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'Could not load workspaces.');
    });
    return () => { current = false; clear(); };
  }, [getToken, key]);

  useEffect(() => {
    if (!directory) return;
    const clear = setApiIdentity({ getToken, organizationId: active?.id });
    setReadyFor(active?.id ?? '');
    return clear;
  }, [getToken, directory, active?.id]);

  useEffect(() => {
    function restored(event: PageTransitionEvent) { if (event.persisted) window.location.reload(); }
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);

  function select(id: string,destination='/') {
    window.localStorage.setItem(key, id);
    setSwitching(true);
    window.location.assign(['/','/settings/setup','/instructor'].includes(destination)?destination:'/');
  }

  if (error) return <main className="identity-screen"><section className="panel identity-panel">
    <h1>Workspace unavailable</h1><p role="alert">{error}</p>
    <button className="secondary-button" onClick={() => window.location.reload()}>Retry</button> <UserButton />
  </section></main>;
  if (!directory || readyFor !== (active?.id ?? '') || switching) return <WorkspaceLoading label="Loading workspace…" />;

  return <WorkspaceContext.Provider value={{ ...directory, active, select }}>
    {pathname === '/onboarding' || active ? <Fragment key={active?.id}>{active&&!active.access&&pathname!=='/instructor'&&!pathname.startsWith('/instructor/')?<InstructorRedirect/>:children}</Fragment> :
      <main className="identity-screen"><section className="panel identity-panel">
        <div className="identity-panel-heading"><h1>Choose a workspace</h1><UserButton /></div>
        {directory.workspaces.length === 0 && <p>Open My Family to view linked students, or create an organization to use the Admin Portal.</p>}
        <ul className="workspace-list">{directory.workspaces.map(workspace => <li key={workspace.id}>
          <button className="secondary-button" disabled={!workspace.access&&!workspace.instructorAccess} onClick={() => select(workspace.id)}>
            {workspace.name} · {roleLabel(workspace.roles)}
          </button>
        </li>)}</ul>
        <div className="family-actions"><Link className="primary-button" href="/onboarding">Create organization</Link><Link className="secondary-button" href="/family">My Family</Link></div>
      </section></main>}
  </WorkspaceContext.Provider>;
}

function InstructorRedirect(){useEffect(()=>{window.location.replace('/instructor')},[]);return <WorkspaceLoading label="Opening your assigned classes…"/>}

export function WorkspaceSession({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (/^\/pilot\/(terms|privacy)$/.test(pathname)) return children;
  return <AuthenticatedWorkspaceSession>{children}</AuthenticatedWorkspaceSession>;
}

function AuthenticatedWorkspaceSession({ children }: { children: ReactNode }) {
  const { isLoaded, userId, getToken } = useAuth();
  const pathname = usePathname();
  if (pathname === '/staff/invite' || pathname === '/family' || pathname === '/family/invite' || /^\/sign-(in|up)(\/|$)/.test(pathname) || /^\/dev-policies\/(terms|privacy)$/.test(pathname)) return children;
  if (!isLoaded || !userId) return <WorkspaceLoading label="Checking your session…" />;
  return <SignedInWorkspace key={userId} userId={userId} getToken={getToken}>{children}</SignedInWorkspace>;
}

export function WorkspaceSummary({ fallbackName }: { fallbackName?: string }) {
  const active = useWorkspace()?.active;
  const name = active?.name ?? fallbackName ?? 'Provider workspace';
  return <div className="org-switcher"><span className="org-avatar">{name.slice(0, 1)}</span>
    <span className="org-copy"><strong>{name}</strong><small>{active ? roleLabel(active.roles) : 'Organization workspace'}</small></span>
  </div>;
}

export function WorkspaceMenu() {
  const workspace = useWorkspace();
  if (!workspace) return <span className="top-avatar">DA</span>;
  return <div className="workspace-header">
    <details className="workspace-menu">
      <summary aria-label="Change workspace"><span>{workspace.active?.name ?? 'Workspaces'}</span><ChevronDown size={14} /></summary>
      <div className="panel workspace-menu-options">
        {workspace.workspaces.map(item => <button key={item.id} type="button"
          disabled={(!item.access&&!item.instructorAccess) || item.id === workspace.active?.id}
          aria-current={item.id === workspace.active?.id ? 'true' : undefined}
          onClick={() => workspace.select(item.id)}>
          <strong>{item.name}</strong><small>{roleLabel(item.roles)}</small>
        </button>)}
        <Link href="/onboarding">Create organization</Link>
        <Link href="/family">My Family</Link>
      </div>
    </details>
    <UserButton />
  </div>;
}
