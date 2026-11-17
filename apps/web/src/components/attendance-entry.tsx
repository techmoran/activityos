'use client';
import React, { useSyncExternalStore } from 'react';
import { AttendanceMatrixPage } from './attendance-matrix';
import { AttendanceWorkspace } from './attendance-workspace';
const subscribe = (fn: () => void) => { window.addEventListener('popstate',fn); window.addEventListener('activityos:attendance-query',fn); return () => { window.removeEventListener('popstate',fn); window.removeEventListener('activityos:attendance-query',fn); }; };
export function AttendanceEntry() {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => '');
  // Preserve legacy queue links with operational filters; unqualified /attendance opens reporting.
  const params = new URLSearchParams(search);
  const legacy = ['attendanceState','entryType','scheduleStatus','attention'].some(key => params.has(key));
  return legacy ? <AttendanceWorkspace /> : <AttendanceMatrixPage />;
}
