import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import styles from './notice.module.css';

export const metadata: Metadata = {
  title: { template: '%s — ActivityOS Test Environment', default: 'ActivityOS Test Environment' },
  robots: { index: false, follow: false }
};

export default function PilotNoticeLayout({ children }: { children: React.ReactNode }) {
  return <main className={styles.page}><article className={`panel ${styles.panel}`}>
    <header><strong>ActivityOS</strong><p>Invite-only test environment</p></header>
    {children}
    <footer><nav aria-label="Test environment notices"><Link href="/pilot/terms">Test Terms</Link><Link href="/pilot/privacy">Privacy Notice</Link><Link href="/sign-in">Sign in</Link></nav></footer>
  </article></main>;
}
