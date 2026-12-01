import React from "react";
import Link from 'next/link';

const views = [['attendance', 'Attendance'], ['make-ups', 'Make-ups'], ['enrollment', 'Enrollment'], ['financial', 'Financial Reports']] as const;
export function ReportingNavigation({active}: {active: typeof views[number][0]}) {
  return <nav className="attendance-section-navigation" aria-label="Reporting views">
    {views.map(([path, title]) => <Link key={path} className={path === active ? 'primary-button' : 'secondary-button'}
      href={'/reporting/' + path} aria-current={path === active ? 'page' : undefined}>{title}</Link>)}
  </nav>;
}
