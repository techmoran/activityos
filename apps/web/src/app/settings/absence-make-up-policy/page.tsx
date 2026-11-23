
import Link from 'next/link';
import { ManagementShell } from '@/components/management-shell';
import { PolicyManagement } from '@/components/policy-management';
export default function PolicyPage() {
  return <ManagementShell active="settings" title="Absence & Make-up Policy"><div className="management-back"><Link href="/settings">← Settings</Link></div><PolicyManagement /></ManagementShell>;
}
