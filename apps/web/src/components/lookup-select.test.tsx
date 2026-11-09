// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LookupSelect } from './lookup-select';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Row = { id: string; name: string };
function mockLookup() {
  const rows = Array.from({ length: 26 }, (_, index) => ({ id: `row-${index + 1}`, name: index === 25 ? 'Beyond first page' : `Option ${index + 1}` }));
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input)); calls.push(url.toString());
    const search = url.searchParams.get('search')?.toLowerCase() ?? '';
    const matches = rows.filter((row) => row.name.toLowerCase().includes(search));
    const page = Number(url.searchParams.get('page') ?? 1);
    const pageSize = Number(url.searchParams.get('pageSize') ?? 25);
    const data = matches.slice((page - 1) * pageSize, page * pageSize);
    return { ok: true, json: async () => ({ data, pagination: { page, pageSize, totalRecords: matches.length, totalPages: Math.ceil(matches.length / pageSize) } }) };
  }));
  return calls;
}

describe('LookupSelect', () => {
  it('supports server search beyond the initial 25 options with bounded requests', async () => {
    const calls = mockLookup();
    const user = userEvent.setup();
    render(<LookupSelect<Row> endpoint="/class-groups/lookup" label="Class group" status="ALL" value="" onChange={vi.fn()} renderOption={(row) => row.name} />);
    await screen.findByRole('option', { name: 'Option 1' });
    await user.type(screen.getByRole('textbox', { name: 'Class group search' }), 'beyond');
    expect(await screen.findByRole('option', { name: 'Beyond first page' })).toBeTruthy();
    expect(calls.every((url) => new URL(url).searchParams.get('pageSize') === '25')).toBe(true);
    expect(calls.every((url) => new URL(url).searchParams.get('status') === 'ALL')).toBe(true);
  });

  it('loads the next bounded page when requested', async () => {
    const calls = mockLookup();
    const user = userEvent.setup();
    render(<LookupSelect<Row> endpoint="/students/lookup" label="Student" status="ACTIVE" value="" onChange={vi.fn()} renderOption={(row) => row.name} />);
    await screen.findByRole('option', { name: 'Option 25' });
    await user.click(screen.getByRole('button', { name: 'Load more options (25 of 26)' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Beyond first page' })).toBeTruthy());
    expect(calls.every((url) => new URL(url).searchParams.get('status') === 'ACTIVE')).toBe(true);
  });

  it('omits the student ALL sentinel on initial, next-page and searched requests', async () => {
    const calls = mockLookup();
    const user = userEvent.setup();
    render(<LookupSelect<Row> endpoint="/students/lookup" label="Student" status="ALL" value="" onChange={vi.fn()} renderOption={(row) => row.name} />);
    await screen.findByRole('option', { name: 'Option 25' });
    await user.click(screen.getByRole('button', { name: 'Load more options (25 of 26)' }));
    await screen.findByRole('option', { name: 'Beyond first page' });
    expect(calls.some((url) => new URL(url).searchParams.get('page') === '2')).toBe(true);
    await user.type(screen.getByRole('textbox', { name: 'Student search' }), 'beyond');
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Option 1' })).toBeNull());
    expect(calls.some((url) => new URL(url).searchParams.get('search') === 'beyond')).toBe(true);
    expect(calls.every((url) => !new URL(url).searchParams.has('status'))).toBe(true);
    expect(calls.every((url) => new URL(url).searchParams.get('pageSize') === '25')).toBe(true);
  });

  it('preserves an explicit inactive student filter', async () => {
    const calls = mockLookup();
    render(<LookupSelect<Row> endpoint="/students/lookup" label="Student" status="INACTIVE" value="" onChange={vi.fn()} renderOption={(row) => row.name} />);
    await screen.findByRole('option', { name: 'Option 1' });
    expect(new URL(calls[0]).searchParams.get('status')).toBe('INACTIVE');
  });
});
