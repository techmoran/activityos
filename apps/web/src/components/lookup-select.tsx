'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiRequestPaginated } from '@/lib/management-api';
import { EntityAutocomplete } from './entity-autocomplete';

export type LookupRecord = { id: string };

/** Compatibility adapter: the same ID contract, backed by the common autocomplete. */
export function LookupSelect<T extends LookupRecord>({
  endpoint, label, value, onChange, renderOption, status = 'ALL', selectedOption, disabled, placeholder = 'Search…', required = false, error,
}: {
  endpoint: string; label: string; value: string; onChange: (value: string, option: T | null) => void;
  renderOption: (option: T) => string; status?: string; selectedOption?: T | null; disabled?: boolean;
  placeholder?: string; required?: boolean; error?: string;
}) {
  const [remembered, setRemembered] = useState<{ scope: string; option: T } | null>(null);
  const [resolutionError, setResolutionError] = useState<{ scope: string; id: string; message: string } | null>(null);
  const scope = `${endpoint}:${status}`;
  const selected = selectedOption?.id === value ? selectedOption : remembered?.scope === scope && remembered.option.id === value ? remembered.option : null;
  const paramsFor = useCallback((search: string, page: number) => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (!(endpoint === '/students/lookup' && status === 'ALL')) params.set('status', status);
    if (search) params.set('search', search);
    return params;
  }, [endpoint, status]);
  const loadOptions = useCallback((search: string, page: number, signal: AbortSignal) =>
    apiRequestPaginated<T>(`${endpoint}?${paramsFor(search, page)}`, { signal }), [endpoint, paramsFor]);

  useEffect(() => {
    if (!value || selected || disabled) return;
    const controller = new AbortController();
    const params = paramsFor('', 1); params.set('id', value); params.set('pageSize', '25');
    apiRequestPaginated<T>(`${endpoint}?${params}`, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const option = result.data.find(item => item.id === value);
      if (option) setRemembered({ scope, option });
      else setResolutionError({ scope, id: value, message: 'The selected record is unavailable. Clear it or choose another suggestion.' });
    }).catch(cause => {
      if (!controller.signal.aborted) setResolutionError({ scope, id: value, message: cause instanceof Error ? cause.message : 'Could not load the selected record.' });
    });
    return () => controller.abort();
  }, [value, selected, disabled, endpoint, paramsFor, scope]);

  const failure = resolutionError?.scope === scope && resolutionError.id === value && !selected ? resolutionError.message : '';
  return <div className="lookup-select">
    <EntityAutocomplete<T> label={label} placeholder={value && !selected ? failure ? 'Search or clear the unavailable selection…' : 'Loading selected label…' : placeholder}
      value={selected} pendingSelectionId={value && !selected ? value : undefined} required={required} disabled={disabled}
      error={error || failure} preserveSelectionWhileEditing={!required} getLabel={renderOption} loadOptions={loadOptions}
      onChange={option => {
        if (option) setRemembered({ scope, option });
        if ((option?.id ?? '') !== value) onChange(option?.id ?? '', option);
      }} />
  </div>;
}
