// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InstructorDirectory } from './instructor-management';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'instructor-1' }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, '', '/instructors'); });

describe('InstructorDirectory pagination', () => {
  it('loads URL-selected pages and resets to page one when search changes', async () => {
    window.history.replaceState({}, '', '/instructors?action=create&page=2&pageSize=10&status=ALL&retain=1');
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input)); calls.push(url.toString());
      const page = Number(url.searchParams.get('page') ?? 1);
      const search = url.searchParams.get('search') ?? '';
      const data = [{ id: 'instructor-2', firstName: search ? 'Search' : 'Inez', lastName: 'Rao', email: 'inez@example.com', phone: null, status: 'ACTIVE', classGroups: [] }];
      return { ok: true, json: async () => ({ data, pagination: { page, pageSize: 10, totalRecords: 11, totalPages: 2 } }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<InstructorDirectory />);
    expect(await screen.findByText('Inez Rao')).toBeTruthy();
    await waitFor(() => expect(calls.some((url) => new URL(url).searchParams.get('page') === '2')).toBe(true));
    expect(new URL(window.location.href).searchParams.get('retain')).toBe('1');
    await user.type(screen.getByRole('textbox', { name: 'Search instructors' }), 'search');
    await waitFor(() => expect(new URL(window.location.href).searchParams.get('page')).toBe('1'));
    expect(await screen.findByText('Search Rao')).toBeTruthy();
    expect(calls.some((url) => new URL(url).searchParams.get('pageSize') === '10' && new URL(url).searchParams.get('search') === 'search')).toBe(true);
  });
});
