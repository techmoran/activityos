'use client';

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ApiError, apiRequest, jsonBody} from '@/lib/management-api';

export const frequencies = [[1, 'Monthly'], [3, 'Quarterly'], [6, 'Semi-annual'], [12, 'Annual']] as const;
export const day = (value: string) => value.slice(0, 10);
export const person = (record: {firstName: string; lastName: string}) => `${record.firstName} ${record.lastName}`;
export const field = (form: FormData, name: string) => String(form.get(name) ?? '');
export const formValues = (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return new FormData(event.currentTarget);
};
export function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.fields) return Object.values(error.fields).join(' ') || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}
export const currencyDigits = (currency: string) => new Intl.NumberFormat(undefined, {style: 'currency', currency}).resolvedOptions().maximumFractionDigits ?? 2;
export const amountStep = (currency: string) => 10 ** -currencyDigits(currency);
export const majorAmount = (amount: number, currency: string) => amount / 10 ** currencyDigits(currency);
export function minorAmount(value: string, currency: string) {
  const digits = currencyDigits(currency);
  const [whole, fraction = ''] = value.replace(/^[+-]/, '').split('.');
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(value) || fraction.length > digits) throw new Error(`Enter a valid amount in ${currency}.`);
  const units = Number(whole + fraction.padEnd(digits, '0'));
  if (!Number.isSafeInteger(units)) throw new Error('The amount is too large.');
  return value.startsWith('-') ? -units : units;
}
export function money(amount: number, currency: string) {
  const formatter = new Intl.NumberFormat(undefined, {style: 'currency', currency});
  return formatter.format(amount / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2));
}
export function writeBilling<T>(path: string, method: string, value?: unknown) {
  return apiRequest<T>('/billing' + path, {method, ...(value === undefined ? {} : jsonBody(value))});
}
export function useBillingData<T>(path: string | null) {
  const [data, setData] = useState<{path: string; value: T}>();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    apiRequest<T>('/billing' + path, {signal: abort.signal}).then(value => {
      if (!abort.signal.aborted) {setData({path, value}); setError('');}
    }).catch(error => { if (!abort.signal.aborted) setError(errorMessage(error)); });
    return () => abort.abort();
  }, [path, version]);
  return {data: data?.path === path ? data?.value : undefined, error, reload};
}
export function useBillingAction() {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(work: () => Promise<void>, success?: string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true); setError(''); setNotice('');
    try { await work(); if (success) setNotice(success); }
    catch (err) { setError(errorMessage(err)); }
    finally { locked.current = false; setBusy(false); }
  }
  return {busy, error, notice, run};
}
export function BillingMessages({error, notice}: {error?: string; notice?: string}) {
  return <>{error && <p className="error-banner" role="alert">{error}</p>}{notice && <p className="success-message" role="status">{notice}</p>}</>;
}
export function Frequency({inherit = false, value = 1}: {inherit?: boolean; value?: number | null}) {
  return <select name="frequency" defaultValue={value ?? ''}>{inherit && <option value="">Organization default</option>}
    {frequencies.map(([months, label]) => <option key={months} value={months}>{label}</option>)}</select>;
}
