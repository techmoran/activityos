'use client';
import { useCallback, useSyncExternalStore } from 'react';
export type MatrixPeriod = 'last30' | 'month' | 'previousMonth' | 'custom';
const changeEvent = 'activityos:attendance-matrix-query';
const subscribe = (fn: () => void) => { window.addEventListener(changeEvent, fn); window.addEventListener('popstate', fn); return () => { window.removeEventListener(changeEvent, fn); window.removeEventListener('popstate', fn); }; };
export function matrixPeriodRange(period: MatrixPeriod, today: string) {
  if (period === 'previousMonth') {
    const last = new Date(Date.parse(`${today.slice(0,7)}-01T00:00:00Z`)-86400000).toISOString().slice(0,10);
    return { fromDate: `${last.slice(0,7)}-01`, toDate: last };
  }
  return { fromDate: period === 'month' ? `${today.slice(0,7)}-01` : new Date(Date.parse(`${today}T00:00:00Z`)-29*86400000).toISOString().slice(0,10), toDate: today };
}
export function parseMatrixQuery(search: string) {
  const p = new URLSearchParams(search), page = Number(p.get('page')), size = Number(p.get('pageSize'));
  const period = p.get('period');
  return { classGroupId: p.get('classGroupId') ?? '', period: (['last30','month','previousMonth','custom'].includes(period ?? '') ? period : p.has('fromDate') || p.has('toDate') ? 'custom' : 'last30') as MatrixPeriod,
    fromDate: p.get('fromDate') ?? '', toDate: p.get('toDate') ?? '', page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: ([10,25,50].includes(size) ? size : 25) as 10 | 25 | 50 };
}
export function useMatrixQuery() {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => '');
  const update = useCallback((patch: Record<string, string | number>, resetPage = true) => {
    const p = new URLSearchParams(window.location.search);
    if (resetPage) p.set('page','1');
    Object.entries(patch).forEach(([key,value]) => { if (value === '') p.delete(key); else p.set(key,String(value)); });
    window.history.replaceState(window.history.state,'',`${window.location.pathname}?${p}${window.location.hash}`);
    window.dispatchEvent(new Event(changeEvent));
  }, []);
  return [parseMatrixQuery(search), update] as const;
}
