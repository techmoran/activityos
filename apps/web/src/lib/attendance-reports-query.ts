'use client';
import { useCallback, useSyncExternalStore } from 'react';
export type ReportQuery = { fromDate: string; toDate: string; classGroupId: string; instructorId: string; studentId: string; groupPage: number; studentPage: number; pageSize: 10 | 25 | 50; grouping: 'week' | 'month' };
const event = 'activityos:attendance-report-query';
const subscribe = (callback: () => void) => { window.addEventListener(event, callback); window.addEventListener('popstate', callback); return () => { window.removeEventListener(event, callback); window.removeEventListener('popstate', callback); }; };
const snapshot = () => window.location.search;
export function parseReportQuery(search: string): ReportQuery {
  const p = new URLSearchParams(search), page = (key: string) => { const n = Number(p.get(key)); return Number.isInteger(n) && n > 0 ? n : 1; };
  const size = Number(p.get('pageSize'));
  return { fromDate: p.get('fromDate') ?? '', toDate: p.get('toDate') ?? '', classGroupId: p.get('classGroupId') ?? '', instructorId: p.get('instructorId') ?? '', studentId: p.get('studentId') ?? '', groupPage: page('groupPage'), studentPage: page('studentPage'), pageSize: [10,25,50].includes(size) ? size as 10 | 25 | 50 : 25, grouping: p.get('grouping') === 'month' ? 'month' : 'week' };
}
export function useAttendanceReportQuery() {
  const query = useSyncExternalStore(subscribe, snapshot, () => '');
  const update = useCallback((patch: Partial<ReportQuery>, resetPages = true) => {
    const p = new URLSearchParams(window.location.search);
    if (resetPages) { p.set('groupPage','1'); p.set('studentPage','1'); }
    for (const [key,value] of Object.entries(patch)) { if (value === '') p.delete(key); else p.set(key,String(value)); }
    window.history.replaceState(window.history.state,'',`${window.location.pathname}?${p}${window.location.hash}`); window.dispatchEvent(new Event(event));
  }, []);
  return [parseReportQuery(query), update] as const;
}
export function reportDatePreset(preset: 'last30' | 'month' | 'year', today: string) {
  return { fromDate: preset === 'last30' ? new Date(Date.parse(`${today}T00:00:00Z`)-29*86400000).toISOString().slice(0,10) : preset === 'month' ? `${today.slice(0,7)}-01` : `${today.slice(0,4)}-01-01`, toDate: today };
}
