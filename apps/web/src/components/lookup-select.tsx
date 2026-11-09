'use client';

import React, { useEffect, useState } from 'react';
import { apiRequestPaginated, PaginationMetadata } from '@/lib/management-api';

export type LookupRecord = { id: string };

export function LookupSelect<T extends LookupRecord>({
  endpoint, label, value, onChange, renderOption, status = 'ALL', selectedOption, disabled, placeholder = 'Search…',
}: {
  endpoint: string;
  label: string;
  value: string;
  onChange: (value: string, option: T | null) => void;
  renderOption: (option: T) => string;
  status?: string;
  selectedOption?: T | null;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<T[]>([]);
  const [pagination, setPagination] = useState<PaginationMetadata | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true); setError('');
      const params = new URLSearchParams({ page: '1', pageSize: '25', status });
      // Students use an omitted status for all; other lookups require explicit ALL.
      if (endpoint === '/students/lookup' && status === 'ALL') params.delete('status');
      if (search.trim()) params.set('search', search.trim());
      apiRequestPaginated<T>(`${endpoint}?${params}`).then((result) => {
        if (active) { setItems(result.data); setPagination(result.pagination); setPage(1); }
      }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load options.'); })
        .finally(() => { if (active) setLoading(false); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [endpoint, search, status]);

  async function loadMore() {
    if (!pagination || page >= pagination.totalPages || loading) return;
    const nextPage = page + 1;
    setLoading(true); setError('');
    const params = new URLSearchParams({ page: String(nextPage), pageSize: '25', status });
    if (endpoint === '/students/lookup' && status === 'ALL') params.delete('status');
    if (search.trim()) params.set('search', search.trim());
    try {
      const result = await apiRequestPaginated<T>(`${endpoint}?${params}`);
      setItems((current) => [...current, ...result.data.filter((row) => !current.some((existing) => existing.id === row.id))]);
      setPagination(result.pagination); setPage(nextPage);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load more options.'); }
    finally { setLoading(false); }
  }

  const visibleItems = selectedOption && value && !items.some((item) => item.id === value) ? [selectedOption, ...items] : items;
  return <div className="lookup-select">
    <label>{label}<input aria-label={`${label} search`} placeholder={placeholder} value={search} onChange={(event) => setSearch(event.target.value)} disabled={disabled} /></label>
    <select aria-label={label} value={value} disabled={disabled || loading && items.length === 0} onChange={(event) => {
      const next = event.target.value;
      onChange(next, visibleItems.find((item) => item.id === next) ?? null);
    }}>
      <option value="">Choose…</option>{visibleItems.map((item) => <option key={item.id} value={item.id}>{renderOption(item)}</option>)}
    </select>
    {loading && <small role="status">Loading options…</small>}
    {error && <small className="lookup-error" role="alert">{error}</small>}
    {!loading && pagination && page < pagination.totalPages && <button type="button" className="text-link lookup-more" onClick={() => void loadMore()}>Load more options ({items.length} of {pagination.totalRecords})</button>}
    {!loading && pagination?.totalRecords === 0 && <small>No matching options.</small>}
  </div>;
}

