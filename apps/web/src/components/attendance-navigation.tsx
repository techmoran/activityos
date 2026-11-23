import React from 'react';
import Link from 'next/link';
export function AttendanceNavigation({ active }: { active: 'matrix' | 'workspace' | 'reports' | 'makeups' | 'history' | 'absences' | 'credits' }) {
  return <nav className="attendance-section-navigation" aria-label="Attendance views">
    <Link href="/attendance" className={active === 'matrix' ? 'primary-button' : 'secondary-button'} aria-current={active === 'matrix' ? 'page' : undefined}>Class attendance</Link>
    <Link href="/attendance/operations" className={active === 'workspace' ? 'primary-button' : 'secondary-button'} aria-current={active === 'workspace' ? 'page' : undefined}>Attendance queue</Link>
    <Link href="/attendance/reports" className={active === 'reports' ? 'primary-button' : 'secondary-button'} aria-current={active === 'reports' ? 'page' : undefined}>Reports</Link>
    <Link href="/attendance/make-ups" className={active==='makeups'?'primary-button':'secondary-button'} aria-current={active==='makeups'?'page':undefined}>Make-up bookings</Link>
    <Link href="/absences" className={active==='absences'?'primary-button':'secondary-button'} aria-current={active==='absences'?'page':undefined}>Absence notices</Link>
    <Link href="/make-up-credits" className={active==='credits'?'primary-button':'secondary-button'} aria-current={active==='credits'?'page':undefined}>Make-up credits</Link>
    <Link href="/attendance/history" className={active==='history'?'primary-button':'secondary-button'} aria-current={active==='history'?'page':undefined}>Original and replacement history</Link>
  </nav>;
}
