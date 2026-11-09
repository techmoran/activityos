'use client';
import { useCallback, useSyncExternalStore } from 'react';
export type WorkspaceQuery = { fromDate: string; toDate: string; classGroupId: string; attendanceState: string; entryType: string; attention: string; scheduleStatus: string; page: number; pageSize: 10 | 25 | 50 };
const event = 'activityos:attendance-query';
const snapshot = () => window.location.search;
const subscribe = (callback: () => void) => { window.addEventListener('popstate', callback); window.addEventListener(event, callback); return () => { window.removeEventListener('popstate', callback); window.removeEventListener(event, callback); }; };
export function parseWorkspaceQuery(search: string): WorkspaceQuery {
  const p = new URLSearchParams(search), size = Number(p.get('pageSize')), page = Number(p.get('page'));
  const choice = (key: string, allowed: string[]) => allowed.includes(p.get(key) ?? '') ? p.get(key)! : 'ALL';
  return { fromDate: p.get('fromDate') ?? '', toDate: p.get('toDate') ?? '', classGroupId: p.get('classGroupId') ?? '',
    attendanceState: choice('attendanceState', ['ALL', 'NOT_STARTED', 'DRAFT', 'SUBMITTED']), entryType: choice('entryType', ['ALL', 'PERSISTED', 'PROJECTED']), attention: choice('attention', ['ALL', 'NEEDS_ATTENTION']), scheduleStatus: choice('scheduleStatus', ['ALL', 'SCHEDULED', 'COMPLETED', 'CANCELLED']),
    page: Number.isInteger(page) && page > 0 ? page : 1, pageSize: [10, 25, 50].includes(size) ? size as 10 | 25 | 50 : 25 };
}
export function useAttendanceWorkspaceQuery() {
  const search = useSyncExternalStore(subscribe, snapshot, () => '');
  const update = useCallback((patch: Partial<WorkspaceQuery>, resetPage = true) => {
    const params = new URLSearchParams(window.location.search);
    if (resetPage) params.set('page', '1');
    for (const [key, value] of Object.entries(patch)) { if (value === '') params.delete(key); else params.set(key, String(value)); }
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params}${window.location.hash}`);
    window.dispatchEvent(new Event(event));
  }, []);
  return [parseWorkspaceQuery(search), update] as const;
}
export function workspaceRequestQuery(query: WorkspaceQuery) { return new URLSearchParams(Object.entries(query).filter(([, value]) => value !== '').map(([key, value]) => [key, String(value)])).toString(); }
export function attendanceDateRange(preset: 'today' | 'week' | 'last7', today: string) {
  const shift = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  if (preset === 'week') { const offset = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; return { fromDate: shift(-offset), toDate: shift(6 - offset) }; }
  return { fromDate: preset === 'last7' ? shift(-6) : today, toDate: today };
}
