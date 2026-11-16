// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EntityAutocomplete, type EntityOptionsLoader } from './entity-autocomplete';
type Entity = { id: string; name: string };
const first = { id: 'one', name: 'Dance Beginners' }, second = { id: 'two', name: 'Music Advanced' };
function result(data: Entity[], page = 1, total = data.length) { return { data, pagination: { page, pageSize: 25, totalRecords: total, totalPages: Math.ceil(total / 25) } }; }
const loader = () => vi.fn<EntityOptionsLoader<Entity>>(async (query) => result([first, second].filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))));
function Harness({ load = loader(), initial = null, error, disabled = false, onSubmit = vi.fn(), onEscape = vi.fn() }: { load?: EntityOptionsLoader<Entity>; initial?: Entity | null; error?: string; disabled?: boolean; onSubmit?: () => void; onEscape?: () => void }) {
 const [value, setValue] = useState<Entity | null>(initial);
 return <div onKeyDown={(event) => { if (event.key === 'Escape') onEscape(); }}><form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
  <EntityAutocomplete label="Entity" placeholder="Find entity" value={value} onChange={setValue} getLabel={(v) => v.name} loadOptions={load} error={error} disabled={disabled} required />
  <output data-testid="identity">{value?.id ?? 'none'}</output><button type="submit">Save</button>
 </form></div>;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('EntityAutocomplete', () => {
 it('filters remotely with a single labelled input, selects by mouse and keeps the stable ID', async () => {
  const load = loader(), user = userEvent.setup(); render(<Harness load={load} />);
  const input = screen.getByRole('combobox', { name: 'Entity' }); await user.type(input, 'dAnCe');
  await user.click(await screen.findByRole('option', { name: first.name }));
  expect(input).toHaveProperty('value', first.name); expect(screen.getByTestId('identity').textContent).toBe(first.id); expect(input.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('listbox')).toBeNull(); expect(document.querySelectorAll('select')).toHaveLength(0);
  expect(load).toHaveBeenCalledWith('dAnCe', 1, expect.any(AbortSignal));
 });
 it('editing selected text clears identity immediately; unselected text never becomes a selected ID', async () => {
  const user = userEvent.setup(); render(<Harness initial={first} />); const input = screen.getByRole('combobox');
  expect(input).toHaveProperty('value', first.name); await user.type(input, 'x');
  expect(screen.getByTestId('identity').textContent).toBe('none'); expect(input).toHaveProperty('value', first.name + 'x');
  await user.tab(); expect(screen.getByTestId('identity').textContent).toBe('none');
 });
 it('clears a selected value and reloads the empty browse query even when it was already open', async () => {
  const load = loader(), user = userEvent.setup(); render(<Harness initial={first} load={load} />); await user.click(screen.getByRole('combobox'));
  await screen.findByRole('option', { name: first.name }); await user.click(screen.getByRole('button', { name: 'Clear Entity' }));
  expect(screen.getByRole('combobox')).toHaveProperty('value', ''); expect(screen.getByTestId('identity').textContent).toBe('none');
  await screen.findByRole('option', { name: second.name }); expect(load).toHaveBeenCalledTimes(2);
 });
 it('supports arrows/Enter, active-descendant semantics and does not submit the enclosing form', async () => {
  const user = userEvent.setup(), submit = vi.fn(); render(<Harness onSubmit={submit} />); const input = screen.getByRole('combobox'); await user.click(input);
  await screen.findByRole('option', { name: first.name }); expect(screen.getByTestId('identity').textContent).toBe('none');
  await user.keyboard('{ArrowDown}{ArrowDown}'); expect(input.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: second.name }).id);
  await user.keyboard('{ArrowUp}{Enter}'); expect(input).toHaveProperty('value', first.name); expect(submit).not.toHaveBeenCalled();
  await user.keyboard('{Enter}'); expect(submit).not.toHaveBeenCalled();
 });
 it('Escape closes suggestions before the modal; Tab dismisses without selecting', async () => {
  const user = userEvent.setup(), escape = vi.fn(); render(<Harness onEscape={escape} />); const input = screen.getByRole('combobox'); await user.click(input); await screen.findByRole('listbox');
  await user.keyboard('{Escape}'); expect(screen.queryByRole('listbox')).toBeNull(); expect(escape).not.toHaveBeenCalled(); expect(document.activeElement).toBe(input);
  await user.keyboard('{Escape}'); expect(escape).toHaveBeenCalledOnce(); await user.click(input); await user.tab(); expect(screen.queryByRole('listbox')).toBeNull(); expect(screen.getByTestId('identity').textContent).toBe('none');
 });
 it('shows loading, empty and no-results states', async () => {
  const user = userEvent.setup(); render(<Harness load={async () => result([])} />); await user.click(screen.getByRole('combobox'));
  expect(screen.getByText('Loading suggestions…')).toBeTruthy(); await screen.findByText('No options available.');
  await user.type(screen.getByRole('combobox'), 'missing'); await screen.findByText('No matching results.');
 });
 it('exposes required, inline validation and disabled states without loading', async () => {
  const load = loader(); render(<Harness error="Select an entity." disabled load={load} />); const input = screen.getByRole('combobox');
  expect(input).toHaveProperty('disabled', true); expect(input.getAttribute('aria-required')).toBe('true'); expect(input.getAttribute('aria-invalid')).toBe('true'); expect(screen.getByRole('alert').textContent).toBe('Select an entity.'); expect(load).not.toHaveBeenCalled();
 });
 it('ignores out-of-order responses and aborts stale requests and unmounted work', async () => {
  let old!: (value: ReturnType<typeof result>) => void;
  const signals: AbortSignal[] = [];
  const load = vi.fn<EntityOptionsLoader<Entity>>((search, _, signal) => { signals.push(signal); return search === 'old' ? new Promise((resolve) => { old = resolve; }) : Promise.resolve(result([second])); });
  const { unmount } = render(<Harness load={load} />); const input = screen.getByRole('combobox'); fireEvent.change(input, { target: { value: 'old' } }); await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { value: 'new' } }); await screen.findByRole('option', { name: second.name }); old(result([first]));
  await waitFor(() => expect(screen.queryByRole('option', { name: first.name })).toBeNull()); expect(signals[0].aborted).toBe(true); unmount(); expect(signals.at(-1)?.aborted).toBe(true);
 });
 it('renders only one bounded page and supports keyboard paging', async () => {
  const load = vi.fn<EntityOptionsLoader<Entity>>(async (_, page) => result(Array.from({ length: 30 }, (_, i) => ({ id: String(page * 100 + i), name: `Page ${page} item ${i}` })), page, 50));
  const user = userEvent.setup(); render(<Harness load={load} />); await user.click(screen.getByRole('combobox')); await screen.findByRole('option', { name: 'Page 1 item 0' }); expect(screen.getAllByRole('option')).toHaveLength(25);
  await user.keyboard('{PageDown}'); await screen.findByRole('option', { name: 'Page 2 item 0' }); expect(screen.queryByRole('option', { name: 'Page 1 item 0' })).toBeNull(); expect(screen.getAllByRole('option')).toHaveLength(25);
 });
 it('reports remote failures and permits a fresh search', async () => {
  const load = vi.fn<EntityOptionsLoader<Entity>>(async (query) => { if (!query) throw Error('Lookup unavailable'); return result([first]); }); const user = userEvent.setup(); render(<Harness load={load} />);
  await user.click(screen.getByRole('combobox')); await screen.findByText('Lookup unavailable'); await user.type(screen.getByRole('combobox'), 'Dance'); await screen.findByRole('option', { name: first.name });
 });
});

it('required validity depends on a selected record, while optional empty input remains valid', async () => {
  const user = userEvent.setup(); const firstRender = render(<Harness />); const input = screen.getByRole('combobox') as HTMLInputElement;
  await user.type(input, 'unselected'); expect(input.checkValidity()).toBe(false);
  await user.clear(input); await user.type(input, 'Dance'); await user.click(await screen.findByRole('option', { name: first.name })); expect(input.checkValidity()).toBe(true);
  firstRender.unmount(); render(<EntityAutocomplete<Entity> label="Optional" value={null} onChange={() => undefined} getLabel={(r) => r.name} loadOptions={loader()} />);
  expect((screen.getByRole('combobox') as HTMLInputElement).checkValidity()).toBe(true);
});

it('explains unselected draft text only after leaving the field, and associates the error', async () => {
 const user = userEvent.setup(); render(<Harness />); const input = screen.getByRole('combobox');
 expect(input.getAttribute('aria-invalid')).toBe('false'); await user.type(input, 'unknown'); expect(screen.queryByRole('alert')).toBeNull();
 await user.tab(); const alert = screen.getByRole('alert'); expect(alert.textContent).toBe('Select an option from the suggestions.');
 expect(input.getAttribute('aria-invalid')).toBe('true'); expect(input.getAttribute('aria-describedby')).toBe(alert.id);
});
