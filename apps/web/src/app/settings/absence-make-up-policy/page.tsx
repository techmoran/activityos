import Link from 'next/link';
import { ManagementShell } from '@/components/management-shell';
import { OrganizationPolicyPanel } from '@/components/organization-policy-panel';
export default function PolicyPage() {
  return <ManagementShell active="settings" title="Absence & Make-up Policy"><div className="management-back"><Link href="/settings">← Settings</Link></div><OrganizationPolicyPanel /></ManagementShell>;
}
