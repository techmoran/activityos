'use client';
import React, { useEffect, useId, useRef } from 'react';

export function BookingConfirmDialog({ title, children, busy, onClose }: { title: string; children: React.ReactNode; busy: boolean; onClose: () => void }) {
  const id = useId(), panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => prior?.focus();
  }, []);
  return <div className="modal-backdrop"><section className="student-modal booking-dialog" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={e => {
    if (e.key === 'Escape' && !busy) { e.preventDefault(); onClose(); }
    if (e.key !== 'Tab') return;
    const nodes = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),a[href]') ?? []);
    const first = nodes[0], last = nodes.at(-1);
    if (!first) { e.preventDefault(); return; }
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) { e.preventDefault(); first.focus(); }
  }}><h2 id={id}>{title}</h2>{children}</section></div>;
}
