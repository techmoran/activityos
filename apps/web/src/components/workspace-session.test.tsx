// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '@/lib/management-api';
import {ManagementShell} from './management-shell';
import { WorkspaceMenu, WorkspaceSession, WorkspaceSummary } from './workspace-session';

const auth = vi.hoisted(() => ({
  isLoaded: true,
  userId: 'fixture-user' as string | null,
  getToken: vi.fn(async () => 'fixture-session')
}));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => auth,
  UserButton: () => <button>Account menu</button>
}));
const route=vi.hoisted(()=>({path:'/'}));
vi.mock('next/navigation', () => ({ usePathname: () => route.path }));

const owner = { id: 'organization-1', name: 'Owner Workspace', timezone: 'America/Chicago', roles: ['OWNER'], access: true };
const admin = { id: 'organization-2', name: 'Admin Workspace', timezone: 'America/Toronto', roles: ['ADMINISTRATOR'], access: true };
const restricted = { id: 'organization-3', name: 'Instructor Workspace', timezone: 'America/Toronto', roles: ['INSTRUCTOR'], access: false };

function respond(workspaces: typeof owner[]) {
  const fetchMock = vi.fn(async (_path: string, _init?: RequestInit) => new Response(JSON.stringify({
    data: { accountId: 'fixture-account', workspaces, legal: null }
  })));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  auth.userId = 'fixture-user';
  auth.isLoaded = true;
});

describe('Workspace session', () => {
  it('selects the only permitted workspace and sends its ID and a session token to business requests', async () => {
    const fetchMock = respond([owner, restricted]);
    render(<WorkspaceSession><WorkspaceSummary /><WorkspaceMenu /><main>Business content</main></WorkspaceSession>);
    await screen.findByText('Business content');
    expect(screen.getAllByText('Owner').length).toBeGreaterThan(0);
    expect(screen.getByText('Instructor Workspace').closest('button')).toHaveProperty('disabled', true);
    await apiRequest('/students');
    const [, options] = fetchMock.mock.calls[1];
    const headers = new Headers(options?.headers);
    expect(headers.get('authorization')).toBe('Bearer fixture-session');
    expect(headers.get('x-activityos-organization')).toBe(owner.id);
  });

  it('requires an explicit choice when several workspaces are available and clears content when context changes', async () => {
    respond([owner, admin]);
    const tree = <WorkspaceSession><main>Business content</main></WorkspaceSession>;
    render(tree);
    await screen.findByRole('heading', { name: 'Choose a workspace' });
    expect(screen.queryByText('Business content')).toBeNull();
    cleanup();
    window.localStorage.setItem('activityos.workspace.fixture-user', admin.id);
    const next = render(<WorkspaceSession><WorkspaceSummary /><main>Business content</main></WorkspaceSession>);
    await screen.findByText('Admin Workspace');
    auth.userId = null;
    next.rerender(<WorkspaceSession><WorkspaceSummary /><main>Business content</main></WorkspaceSession>);
    await waitFor(() => expect(screen.queryByText('Business content')).toBeNull());
    auth.userId = 'fixture-user';
    next.rerender(<WorkspaceSession><WorkspaceSummary /><main>Business content</main></WorkspaceSession>);
    await screen.findByText('Admin Workspace');
    expect(screen.getByText('Business content')).toBeTruthy();
  });
});

it('allows an explicitly linked instructor workspace with only instructor navigation',async()=>{route.path='/instructor';try{respond([{...restricted,instructorAccess:true} as typeof owner]);render(<WorkspaceSession><ManagementShell active="sessions" title="My Classes"><p>Assigned instructor classes</p></ManagementShell></WorkspaceSession>);await screen.findByText('Assigned instructor classes');expect(screen.getByRole('link',{name:'My Classes'}).getAttribute('href')).toBe('/instructor');expect(screen.queryByRole('link',{name:'Settings'})).toBeNull();expect(screen.queryByRole('link',{name:'Students'})).toBeNull();expect(screen.queryByRole('link',{name:'Payments'})).toBeNull()}finally{route.path='/'}});
