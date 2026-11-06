// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StudentDirectory } from './student-directory';

vi.mock('@/components/management-shell', () => ({
  ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/students');
});

const maya = {
  id: 'student-1', firstName: 'Maya', lastName: 'Patel', email: 'maya@example.com', phone: null,
  status: 'ACTIVE' as const, createdAt: '2026-10-01T12:00:00.000Z',
  enrollments: [{ classGroup: { name: 'Ballet Level 1' } }]
};
const leo = {
  id: 'student-2', firstName: 'Leo', lastName: 'Chen', email: 'leo@example.com', phone: null,
  status: 'INACTIVE' as const, createdAt: '2026-10-02T12:00:00.000Z', enrollments: []
};
type FixtureStudent = {
  id: string; firstName: string; lastName: string; email: string | null; phone: string | null;
  status: 'ACTIVE' | 'INACTIVE'; createdAt: string; enrollments: { classGroup: { name: string } }[];
};

function response(data: unknown, ok = true, error?: unknown, pagination?: unknown) {
  return { ok, json: async () => ok ? { data, ...(pagination ? { pagination } : {}) } : { error } };
}

function mockStudentApi(initial: FixtureStudent[] = [maya, leo]) {
  const records = [...initial];
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      const student = { ...maya, ...body, id: 'student-new', createdAt: '2026-11-01T12:00:00.000Z', enrollments: [] };
      records.push(student);
      return response(student);
    }
    if (init?.method === 'PATCH') {
      const id = url.split('/').at(-1);
      const index = records.findIndex((student) => student.id === id);
      if (index >= 0) records[index] = { ...records[index], ...JSON.parse(String(init.body)) };
      return response(records[index]);
    }
    const parsed = new URL(url);
    const search = (parsed.searchParams.get('search') ?? '').toLowerCase();
    const status = parsed.searchParams.get('status');
    const matches = records.filter((student) =>
      (!status || student.status === status) &&
      (!search || `${student.firstName} ${student.lastName} ${student.email ?? ''}`.toLowerCase().includes(search))
    );
    const page = Number(parsed.searchParams.get('page') ?? 1);
    const pageSize = Number(parsed.searchParams.get('pageSize') ?? 25);
    return response(matches.slice((page - 1) * pageSize, page * pageSize), true, undefined, { page, pageSize, totalRecords: matches.length, totalPages: Math.ceil(matches.length / pageSize) });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, records };
}

describe('StudentDirectory', () => {
  it('loads students with their class-group information and profile links', async () => {
    mockStudentApi();
    render(<StudentDirectory />);

    expect(await screen.findByText('Maya Patel')).toBeTruthy();
    expect(screen.getByText('Ballet Level 1')).toBeTruthy();
    expect(screen.getByText('Not enrolled')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Maya Patel/ }).getAttribute('href')).toBe('/students/student-1');
  });

  it('searches by name or email', async () => {
    window.history.replaceState({}, '', '/students?page=2&pageSize=10&retain=search');
    const { calls } = mockStudentApi();
    const user = userEvent.setup();
    render(<StudentDirectory />);
    await screen.findByText('Maya Patel');

    await user.type(screen.getByRole('textbox', { name: 'Search students by name or email' }), 'leo@example.com');

    expect(await screen.findByText('Leo Chen')).toBeTruthy();
    await waitFor(() => expect(calls.some(({ url }) => url.includes('search=leo%40example.com'))).toBe(true));
    await waitFor(() => expect(new URL(window.location.href).searchParams.get('page')).toBe('1'));
    expect(new URL(window.location.href).searchParams.get('retain')).toBe('search');
    expect(screen.queryByText('Maya Patel')).toBeNull();
  });

  it('initializes from URL state and preserves unrelated action parameters', async () => {
    window.history.replaceState({}, '', '/students?action=create&page=2&pageSize=10&search=leo&status=INACTIVE&keep=1');
    const { calls } = mockStudentApi();
    render(<StudentDirectory />);
    expect(screen.getByRole('textbox', { name: 'Search students by name or email' })).toHaveProperty('value', 'leo');
    expect(screen.getByRole('combobox', { name: 'Filter by status' })).toHaveProperty('value', 'INACTIVE');
    await waitFor(() => expect(calls.some(({ url }) => url.includes('page=2') && url.includes('pageSize=10') && url.includes('search=leo'))).toBe(true));
    expect(new URL(window.location.href).searchParams.get('action')).toBe('create');
    expect(new URL(window.location.href).searchParams.get('keep')).toBe('1');
  });

  it('supports server paging and resets to page one when a filter or page size changes', async () => {
    const many = Array.from({ length: 60 }, (_, index) => ({ ...maya, id: `student-${index + 1}`, firstName: `Student${String(index + 1).padStart(2, '0')}` }));
    const { calls } = mockStudentApi(many);
    const user = userEvent.setup();
    render(<StudentDirectory />);
    expect(await screen.findByText('Student01 Patel')).toBeTruthy();
    expect(screen.getByText('Showing 1–25 of 60')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(await screen.findByText('Student26 Patel')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('page')).toBe('2');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '50');
    await waitFor(() => expect(new URL(window.location.href).searchParams.get('page')).toBe('1'));
    expect(await screen.findByText('Student01 Patel')).toBeTruthy();
    expect(calls.some(({ url }) => url.includes('pageSize=50'))).toBe(true);
  });

  it('returns to the only valid page when the last result page becomes empty', async () => {
    window.history.replaceState({}, '', '/students?page=4&pageSize=10&status=ACTIVE');
    mockStudentApi([]);
    render(<StudentDirectory />);
    expect(await screen.findByText('No students match these filters.')).toBeTruthy();
    await waitFor(() => expect(new URL(window.location.href).searchParams.get('page')).toBe('1'));
  });

  it('filters by student status', async () => {
    window.history.replaceState({}, '', '/students?page=2&pageSize=10');
    const { calls } = mockStudentApi();
    const user = userEvent.setup();
    render(<StudentDirectory />);
    await screen.findByText('Maya Patel');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by status' }), 'INACTIVE');

    expect(await screen.findByText('Leo Chen')).toBeTruthy();
    await waitFor(() => expect(new URL(window.location.href).searchParams.get('page')).toBe('1'));
    await waitFor(() => expect(calls.some(({ url }) => url.includes('status=INACTIVE'))).toBe(true));
    expect(screen.queryByText('Maya Patel')).toBeNull();
  });

  it('clears search and status filters', async () => {
    const { calls } = mockStudentApi();
    const user = userEvent.setup();
    render(<StudentDirectory />);
    await screen.findByText('Maya Patel');
    await user.type(screen.getByRole('textbox', { name: 'Search students by name or email' }), 'missing');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by status' }), 'INACTIVE');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(await screen.findByText('Maya Patel')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Search students by name or email' })).toHaveProperty('value', '');
    expect(screen.getByRole('combobox', { name: 'Filter by status' })).toHaveProperty('value', '');
    await waitFor(() => expect(calls.some(({ url }) => url.includes('/students?') && !url.includes('search=') && !url.includes('status='))).toBe(true));
  });

  it('adds a student through the shared StudentModal and refreshes the directory', async () => {
    const { calls } = mockStudentApi([]);
    const user = userEvent.setup();
    render(<StudentDirectory />);
    expect(await screen.findByText('No students yet. Add your first student to get started.')).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Add student' })[0]);
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'First name' }), 'Anjali');
    await user.type(within(dialog).getByRole('textbox', { name: 'Last name' }), 'Rao');
    await user.click(within(dialog).getByRole('button', { name: 'Add student' }));

    await waitFor(() => expect(screen.getByText('Anjali Rao')).toBeTruthy(), { timeout: 2500 });
    expect(calls.some(({ init }) => init?.method === 'POST')).toBe(true);
    expect(calls.filter(({ url, init }) => url.includes('/students?') && !init?.method).length).toBeGreaterThan(1);
  });

  it('edits a student through the shared StudentModal and refreshes the directory', async () => {
    const { calls } = mockStudentApi([maya]);
    const user = userEvent.setup();
    render(<StudentDirectory />);
    await screen.findByText('Maya Patel');
    await user.click(screen.getByRole('button', { name: 'More options for Maya Patel' }));
    await user.click(screen.getByRole('button', { name: 'Edit student' }));
    const dialog = screen.getByRole('dialog');
    const firstName = within(dialog).getByRole('textbox', { name: 'First name' });
    await user.clear(firstName);
    await user.type(firstName, 'Mary');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(screen.getByText('Mary Patel')).toBeTruthy(), { timeout: 2500 });
    expect(calls.some(({ url, init }) => url.endsWith('/students/student-1') && init?.method === 'PATCH')).toBe(true);
    expect(calls.filter(({ url, init }) => url.includes('/students?') && !init?.method).length).toBeGreaterThan(1);
  });

  it('shows loading, empty, and error states', async () => {
    let resolveRequest!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { resolveRequest = resolve; })));
    const loadingRender = render(<StudentDirectory />);
    expect(screen.getByText('Loading students…')).toBeTruthy();
    await waitFor(() => expect(resolveRequest).toBeTypeOf('function'));
    resolveRequest(response([]));
    expect(await screen.findByText('No students yet. Add your first student to get started.')).toBeTruthy();
    loadingRender.unmount();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(null, false, { message: 'Directory unavailable.' })));
    render(<StudentDirectory />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Directory unavailable.')).toBeTruthy();
    expect(screen.getByText('Student information could not be loaded. Use Try again above to retry.')).toBeTruthy();
  });
});
