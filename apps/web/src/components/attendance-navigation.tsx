import React from 'react';
import Link from 'next/link';
export function AttendanceNavigation({ active }: { active: 'matrix' | 'workspace' | 'reports' }) {
  return <nav className="attendance-section-navigation" aria-label="Attendance views">
    <Link href="/attendance" className={active === 'matrix' ? 'primary-button' : 'secondary-button'} aria-current={active === 'matrix' ? 'page' : undefined}>Class attendance</Link>
    <Link href="/attendance/operations" className={active === 'workspace' ? 'primary-button' : 'secondary-button'} aria-current={active === 'workspace' ? 'page' : undefined}>Operations</Link>
    <Link href="/attendance/reports" className={active === 'reports' ? 'primary-button' : 'secondary-button'} aria-current={active === 'reports' ? 'page' : undefined}>Reports</Link>
  </nav>;
}
