import React from 'react';
import Link from 'next/link';
import { Building2, CalendarCheck, Bell, CreditCard, ShieldCheck, SlidersHorizontal, ArrowRight } from 'lucide-react';
import { ManagementShell } from './management-shell';
const items = [
  {name:'Organization Setup',description:'Resume your setup checklist and prepare staff logins.',icon:Building2,href:'/settings/setup'},
  { name: 'Organization Profile', description: 'Business details and scheduling preferences.', icon: Building2, href: '/settings/organization-profile' },
  { name: 'Absence & Make-up Policy', description: 'Manage your organization default, scheduled changes and policy history.', icon: CalendarCheck, href: '/settings/absence-make-up-policy' },
  { name: 'Notifications', description: 'Guardian invitations, class changes and make-up booking emails.', icon: Bell, href: '/settings/notifications' },
  { name: 'Holiday Calendar', description: 'Import holidays and manage dates your organization is closed.', icon: CalendarCheck, href: '/settings/holiday-calendar' },
  { name: 'Billing Settings', description: 'Set billing periods, discounts, payment terms and Zelle instructions.', icon: CreditCard, href: '/settings/billing-settings' },
  { name: 'Users & Permissions', description: 'Team access and administrator permissions.', icon: ShieldCheck,href:'/settings/users' },
  { name: 'General Preferences', description: 'Workspace preferences.', icon: SlidersHorizontal }
];
export function SettingsHub() {
  return <ManagementShell active="settings" title="Settings"><section className="welcome-row"><div><div className="eyebrow">ORGANIZATION SETTINGS</div><h1>Settings</h1><p>Choose an area to manage your organization.</p></div></section><div className="settings-hub">{items.map(item => {
    const content = <><item.icon size={24} aria-hidden="true" /><h2>{item.name}</h2><p>{item.description}</p>{item.href ? <span className="settings-card-action">{item.name==='Organization Profile'?'Manage profile':item.name==='Absence & Make-up Policy'?'Manage policy':'Open settings'} <ArrowRight size={16} /></span> : <span className="status-pill status-inactive">Coming Soon</span>}</>;
    return item.href ? <Link key={item.name} href={item.href} className="panel settings-card">{content}</Link> : <section key={item.name} className="panel settings-card settings-card-placeholder" aria-label={`${item.name} · Coming Soon`}>{content}</section>;
  })}</div></ManagementShell>;
}
