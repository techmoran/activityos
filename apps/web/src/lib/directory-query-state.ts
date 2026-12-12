'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type DirectoryQueryState = {
  page: number;
  pageSize: 10 | 25 | 50;
  search: string;
  status: string;
  invitation: string;
  instructorId: string;
  studentId: string;
  classGroupId: string;
  destinationSessionId: string;
  expiresWithin: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
};

const CHANGE_EVENT = 'activityos:directory-query-change';
const PAGE_SIZES = [10, 25, 50] as const;
const getSnapshot = () => typeof window === 'undefined' ? '' : window.location.search;
const subscribe = (callback: () => void) => {
  window.addEventListener('popstate', callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('popstate', callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
};
const getServerSnapshot = () => '';

function parse(search: string, defaults: Partial<DirectoryQueryState>): DirectoryQueryState {
  const params = new URLSearchParams(search);
  const rawPage = Number(params.get('page'));
  const rawSize = Number(params.get('pageSize'));
  return {
    page: Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1,
    pageSize: PAGE_SIZES.includes(rawSize as 10 | 25 | 50) ? rawSize as 10 | 25 | 50 : 25,
    search: params.get('search') ?? '',
    invitation: params.get('invitation') ?? '',
    status: params.get('status') ?? defaults.status ?? '',
    instructorId: params.get('instructorId') ?? '',
    studentId: params.get('studentId') ?? '',
    classGroupId: params.get('classGroupId') ?? '',
    destinationSessionId: params.get('destinationSessionId') ?? '',
    expiresWithin: params.get('expiresWithin') ?? '',
    sortBy: params.get('sortBy') ?? defaults.sortBy ?? '',
    sortOrder: params.get('sortOrder') === 'desc' ? 'desc' : 'asc',
  };
}

export function useDirectoryQueryState(defaults: Partial<DirectoryQueryState> = {}) {
  const search = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const state = parse(search, defaults);
  const update = useCallback((patch: Partial<DirectoryQueryState>, resetPage = false) => {
    const params = new URLSearchParams(window.location.search);
    if (resetPage) params.set('page', '1');
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === undefined || value === null) params.delete(key);
      else params.set(key, String(value));
    }
    const query = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [state, update] as const;
}

