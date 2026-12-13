// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import TestTermsPage from './terms/page';
import TestPrivacyPage from './privacy/page';
import PilotNoticeLayout, { metadata } from './layout';
import { WorkspaceSession } from '@/components/workspace-session';
const { path, auth } = vi.hoisted(() => ({ path: { current: '/pilot/terms' }, auth: vi.fn(() => { throw new Error('Public notices must not initialize workspace authentication'); }) }));
vi.mock('next/navigation', () => ({ usePathname: () => path.current }));
vi.mock('@clerk/nextjs', () => ({ useAuth: auth, UserButton: () => null }));
afterEach(() => { cleanup(); auth.mockClear(); });
for (const [name, Page, pathName] of [['Test Terms', TestTermsPage, '/pilot/terms'], ['Privacy Notice', TestPrivacyPage, '/pilot/privacy']] as const) {
  it(`renders ${name} and its version without a sign-in or workspace`, () => {
    path.current = pathName;
    render(<WorkspaceSession><PilotNoticeLayout><Page /></PilotNoticeLayout></WorkspaceSession>);
    expect(screen.getByRole('heading', { name })).toBeTruthy();
    expect(screen.getByText('uat-2026-12-13')).toBeTruthy();
    expect(auth).not.toHaveBeenCalled();
    const navigation = screen.getByRole('navigation', { name: 'Test environment notices' });
    expect(navigation.querySelector('a[href="/pilot/terms"]')).toBeTruthy();
    expect(navigation.querySelector('a[href="/pilot/privacy"]')).toBeTruthy();
  });
}
it('keeps test notices out of search indexing', () => expect(metadata.robots).toEqual({ index: false, follow: false }));
