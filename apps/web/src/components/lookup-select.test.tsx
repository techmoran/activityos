// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LookupSelect } from './lookup-select';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
type Row = { id: string; name: string };
const rows = Array.from({ length: 26 }, (_, i) => ({ id: `row-${i+1}`, name: i === 25 ? 'Beyond first page' : `Option ${i+1}` }));
function mockLookup() {
  const calls: URL[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input)); calls.push(url);
    const search = url.searchParams.get('search')?.toLowerCase() ?? '', id = url.searchParams.get('id');
    const matches = rows.filter(r => (!id || r.id === id) && r.name.toLowerCase().includes(search));
    const page = Number(url.searchParams.get('page') ?? 1), pageSize = Number(url.searchParams.get('pageSize') ?? 25);
    return new Response(JSON.stringify({ data: matches.slice((page-1)*pageSize,page*pageSize), pagination: { page, pageSize, totalRecords: matches.length, totalPages: Math.ceil(matches.length/pageSize) } }));
  }); vi.stubGlobal('fetch',fetcher); return { calls, fetcher };
}
function Harness({ required = false, initial = '', selectedOption, onCommit = vi.fn(), disabled = false }: { required?: boolean; initial?: string; selectedOption?: Row; onCommit?: (id: string, item: Row | null) => void; disabled?: boolean }) {
  const [id,setId] = useState(initial);
  return <form onSubmit={e=>e.preventDefault()}><LookupSelect<Row> label="Entity" endpoint="/students/lookup" value={id} selectedOption={selectedOption} required={required} disabled={disabled}
    onChange={(next,item)=>{setId(next);onCommit(next,item);}} renderOption={r=>r.name}/><output data-testid="id">{id}</output><button type="submit">Save</button></form>;
}
describe('LookupSelect single-field adapter',()=>{
  it('searches beyond the first page, selects a stable ID, and has no separate select',async()=>{
    const {calls}=mockLookup(),user=userEvent.setup();render(<Harness/>);const input=screen.getByRole('combobox',{name:'Entity'});
    await user.type(input,'beyond');expect(input).toHaveProperty('value','beyond');await user.click(await screen.findByRole('option',{name:'Beyond first page'}));
    expect(input).toHaveProperty('value','Beyond first page');expect(screen.getByTestId('id').textContent).toBe('row-26');expect(document.querySelectorAll('select')).toHaveLength(0);
    expect(calls.every(u=>u.searchParams.get('pageSize')==='25'&&!u.searchParams.has('status'))).toBe(true);
  });
  it('uses bounded next/previous pages instead of accumulating an unbounded list',async()=>{
    const {calls}=mockLookup(),user=userEvent.setup();render(<Harness/>);await user.click(screen.getByRole('combobox'));
    await screen.findByRole('option',{name:'Option 25'});await user.click(screen.getByRole('button',{name:'Next suggestions'}));await screen.findByRole('option',{name:'Beyond first page'});
    expect(screen.getAllByRole('option')).toHaveLength(1);expect(calls.some(u=>u.searchParams.get('page')==='2')).toBe(true);
    await user.click(screen.getByRole('button',{name:'Previous suggestions'}));await screen.findByRole('option',{name:'Option 1'});
  });
  it.each([['/students/lookup','ALL',null],['/students/lookup','INACTIVE','INACTIVE'],['/students/lookup','ACTIVE','ACTIVE'],['/class-groups/lookup','ALL','ALL'],['/instructors/lookup','ACTIVE','ACTIVE']])('retains %s status contract %s',async(endpoint,status,expected)=>{
    const {calls}=mockLookup();render(<LookupSelect<Row> label="Entity" endpoint={endpoint!} status={status!} value="" onChange={vi.fn()} renderOption={r=>r.name}/>);
    await userEvent.click(screen.getByRole('combobox'));await screen.findByRole('option',{name:'Option 1'});expect(calls[0].searchParams.get('status')).toBe(expected);
  });
  it('does not commit draft filter text or reset context; Escape/blur restores the committed label',async()=>{
    mockLookup();const commit=vi.fn(),user=userEvent.setup();render(<Harness initial="row-1" selectedOption={rows[0]} onCommit={commit}/>);const input=screen.getByRole('combobox');
    await user.clear(input);await user.type(input,'different draft');expect(commit).not.toHaveBeenCalled();expect(screen.getByTestId('id').textContent).toBe('row-1');
    await user.keyboard('{Escape}');expect(input).toHaveProperty('value','Option 1');
    await user.clear(input);await user.type(input,'beyond');await user.tab();expect(input).toHaveProperty('value','Option 1');expect(commit).not.toHaveBeenCalled();
  });
  it('commits a different filter only after selection, and explicitly clears on Clear',async()=>{
    mockLookup();const commit=vi.fn(),user=userEvent.setup();render(<Harness initial="row-1" selectedOption={rows[0]} onCommit={commit}/>);const input=screen.getByRole('combobox');
    await user.clear(input);await user.type(input,'beyond');await user.click(await screen.findByRole('option',{name:'Beyond first page'}));expect(commit).toHaveBeenLastCalledWith('row-26',rows[25]);
    await user.click(screen.getByRole('button',{name:'Clear Entity'}));expect(commit).toHaveBeenLastCalledWith('',null);expect(input).toHaveProperty('value','');
  });
  it('required forms invalidate edited IDs and cannot submit arbitrary text',async()=>{
    mockLookup();const commit=vi.fn(),user=userEvent.setup();render(<Harness required initial="row-1" selectedOption={rows[0]} onCommit={commit}/>);const input=screen.getByRole('combobox') as HTMLInputElement;
    await user.type(input,'x');expect(commit).toHaveBeenCalledWith('',null);expect(screen.getByTestId('id').textContent).toBe('');expect(input.checkValidity()).toBe(false);
    await user.clear(input);await user.type(input,'beyond');await screen.findByRole('option',{name:'Beyond first page'});await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(()=>expect(screen.queryByRole('listbox')).toBeNull());
  });
  it('hydrates an external ID beyond page one using the same scoped read-only lookup',async()=>{
    const {calls}=mockLookup();render(<Harness initial="row-26"/>);
    await waitFor(()=>expect(screen.getByRole('combobox')).toHaveProperty('value','Beyond first page'));
    expect(calls).toHaveLength(1);expect(calls[0].pathname).toMatch(/\/students\/lookup$/);expect(calls[0].searchParams.get('id')).toBe('row-26');expect(calls[0].searchParams.get('pageSize')).toBe('25');
  });
  it('keeps a selected label when it is absent from search results and ignores stale selectedOption IDs',async()=>{
    mockLookup();const {rerender}=render(<LookupSelect<Row> label="Entity" endpoint="/students/lookup" value="row-26" selectedOption={rows[25]} onChange={vi.fn()} renderOption={r=>r.name}/>);
    expect(screen.getByRole('combobox')).toHaveProperty('value','Beyond first page');
    rerender(<LookupSelect<Row> label="Entity" endpoint="/students/lookup" value="row-2" selectedOption={rows[25]} onChange={vi.fn()} renderOption={r=>r.name}/>);
    await waitFor(()=>expect(screen.getByRole('combobox')).toHaveProperty('value','Option 2'));
  });
  it('displays selected-record resolution errors without silently clearing the committed ID',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:{message:'Lookup offline'}}),{status:503})));const commit=vi.fn();render(<Harness initial="missing" onCommit={commit}/>);
    expect(await screen.findByRole('alert')).toHaveProperty('textContent','Lookup offline');expect(commit).not.toHaveBeenCalled();expect(screen.getByTestId('id').textContent).toBe('missing');
  });
  it('does not fetch while disabled and exposes validation on the combobox',()=>{
    const {fetcher}=mockLookup();render(<LookupSelect<Row> label="Entity" endpoint="/students/lookup" value="" onChange={vi.fn()} renderOption={r=>r.name} disabled required error="Choose a student"/>);
    expect(screen.getByRole('combobox')).toHaveProperty('disabled',true);expect(screen.getByRole('combobox').getAttribute('aria-invalid')).toBe('true');expect(fetcher).not.toHaveBeenCalled();
  });
  it('ignores stale hydration responses after external value changes',async()=>{
    let finish!: (r:Response)=>void;const {fetcher}=mockLookup();fetcher.mockImplementation(async input=>String(input).includes('id=row-1')?new Promise<Response>(resolve=>{finish=resolve;}):new Response(JSON.stringify({data:[rows[1]]})));
    const {rerender}=render(<LookupSelect<Row> label="Entity" endpoint="/students/lookup" value="row-1" onChange={vi.fn()} renderOption={r=>r.name}/>);
    rerender(<LookupSelect<Row> label="Entity" endpoint="/students/lookup" value="row-2" onChange={vi.fn()} renderOption={r=>r.name}/>);
    await waitFor(()=>expect(screen.getByRole('combobox')).toHaveProperty('value','Option 2'));finish(new Response(JSON.stringify({data:[rows[0]]})));await Promise.resolve();expect(screen.getByRole('combobox')).toHaveProperty('value','Option 2');
  });
});
