export type PolicyRule = {
  id: string; version: number; effectiveFrom?: string; effectiveTo?: string | null;
  minimumNoticeHours: number; creditsEnabled?: boolean | null;
  eligibleAbsenceStatuses?: Array<'ABSENT' | 'EXCUSED'>;
  creditQuantity?: number | null; creditLifetimeDays?: number | null;
  scope?: 'ORGANIZATION' | 'CLASS_GROUP';
};
export type PolicyVersion = Partial<PolicyRule> & {
  id: string; version: number; effectiveFrom: string; effectiveTo: string | null;
  mode?: 'OVERRIDE' | 'INHERIT';
  legacyCreditApproval?: { id: string; reason: string; approvedAt: string } | null;
};
export type PolicyPreview = {
  asOf: string; source: 'ORGANIZATION' | 'CLASS_GROUP' | 'UNCONFIGURED';
  selectionMode: 'OVERRIDE' | 'INHERIT'; resolvedPolicy: PolicyRule | null;
};
export function policyDate(value?: string | null, timeZone?: string) {
  if (!value) return 'Not recorded';
  if (!Number.isFinite(Date.parse(value))) return 'Date unavailable';
  return timeZone ? `${new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))} · ${timeZone} (${value})` : `${value} · explicit offset`;
}
export function validPolicyBoundary(value: string, now = Date.now()) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return false;
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return calendar.getUTCFullYear() === year && calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day && Number.isFinite(Date.parse(value)) && Date.parse(value) > now;
}
