'use client';

import {useEffect, useState} from 'react';
import {apiRequest} from './management-api';

export type EnrollmentTrend = {month: string; entered: number; ended: number};
export type Finance = {
  from: string; to: string; draftCount: number; overdueCount: number;
  groups: Array<{currency: string; billed: number; collected: number; outstanding: number; overdue: number; discounts: number;
    adjustments: number; creditNotes: number; unapplied: number; trends: Array<{month: string; amount: number}>;
    accounts: Array<{id: string; name: string; outstanding: number; overdue: number}>}>;
};
export type DashboardReports = {
  fromDate: string; toDate: string; timezone: string; attendance: {rate: number | null; numerator: number; denominator: number};
  pendingAttendance: number; expiringMakeUps: number; openInvitations: number; financial: Finance;
  upcomingTo: string;
  upcoming: Array<{id: string; sessionId: string | null; groupId: string; date: string; sessionDate: string; group: string; start: string; startsAt: string; timezone: string; tutor: string; location: string | null}>;
};
export type DateRange = {from: string; to: string};

export function useReport<T>(path: string) {
  const [response, setResponse] = useState<{key: string; value?: T; error?: string}>();
  const [version, setVersion] = useState(0);
  const key = path + ':' + version;
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<T>(path, {signal: controller.signal}).then(value => {
      if (!controller.signal.aborted) setResponse({key, value});
    }).catch(error => {
      if (!controller.signal.aborted) setResponse({key, error: error instanceof Error ? error.message : 'The report could not be loaded.'});
    });
    return () => controller.abort();
  }, [key, path]);
  return {data: response?.key === key ? response.value : undefined, error: response?.key === key ? response.error : undefined,
    loading: response?.key !== key, reload: () => setVersion(value => value + 1)};
}
