import { ApiError } from './management-api';
export type BookingPerson = { id: string; firstName: string; lastName: string };
export type BookingSession = { location?:string|null; level?:string|null; id: string; sessionDate: string; startsAt: string; endsAt: string; timeZone: string; status: string; instructor?: BookingPerson };
export type EligibleBookingSession = { regularSeat?:boolean; session: BookingSession & { classGroup: { id: string; name: string } }; occurrence: { rootSessionId: string }; attendanceSectionId?:string|null;attendanceSectionName?:string|null;compatibilityId: string|null; capacity: { limit: number; occupied: number; remaining: number } };
export type Booking = {
 source?:{issuanceBasis?:string;absenceId:string;startsAt:string;endsAt:string;timeZone:string;state:string;reviewId:string|null;reviewStatus:string|null};
  id: string; status: 'CONFIRMED' | 'CANCELLED_RESTORED' | 'CANCELLED_FORFEITED' | 'PROVIDER_CANCELLED' | 'SOURCE_INVALIDATED'; confirmedAt: string;
  student: BookingPerson; credit: { id: string; issuedAt: string; expiresAt: string }; classGroup: { id: string; name: string };
  currentSession: BookingSession; confirmedSession: BookingSession; occurrence: { rootSessionId: string };
  cancellation: { evaluatedAt: string; studentCutoffAt: string; studentRefundEligible: boolean; studentCancellationAllowed: boolean; blockedReason: string | null; restorationWouldExpire: boolean; cancelledAt: string | null; reason: string | null };
  events?: { id: string; type: string; occurredAt: string; reason: string | null }[];
  ledger?: { id: string; transactionType: string; occurredAt: string; quantity: number; reason: string | null }[];
};
export type BookingReceipt = { booking: Booking; duplicate: boolean; confirmationEvent?: { id: string; occurredAt: string }; cancellationOutcome?: { restored: boolean; forfeited: boolean; expiredOnRestore: boolean; availableQuantityReturned: number; sourceUnavailable?:boolean;debtOffset?:boolean } };
export const personName = (p: BookingPerson) => `${p.firstName} ${p.lastName}`;
export const sessionLabel = (s: BookingSession) => `${new Date(s.startsAt).toLocaleString(undefined, { timeZone: s.timeZone, dateStyle: 'medium', timeStyle: 'short' })}–${new Date(s.endsAt).toLocaleTimeString(undefined, { timeZone: s.timeZone, hour: 'numeric', minute: '2-digit' })} (${s.timeZone})`;
export function bookingError(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'Booking administration is unavailable or not authorized in this environment.';
    if (e.status === 404) return 'This booking or student is not accessible in your organization.';
    if (e.status === 503) return 'Make-up booking is unavailable until its approved deployment is complete.';
    if (e.status === 409) return `${e.message} The seat, credit or booking state may have changed. Refresh and reselect if needed.`;
    if (e.status && e.status < 500) return Object.values(e.fields ?? {}).join(' ') || e.message;
  }
  return 'The result could not be confirmed. Retry the same action safely; its request key has been retained.';
}
// Retained across dialog close and reload. IDs are selectors, never tenant authority.
export function retainedCommand(identity: string, reason?: string): { key: string; reason?: string } {
  const storage = 'activityos:booking-command:' + identity;
  const saved = sessionStorage.getItem(storage);
  if (saved) return JSON.parse(saved);
  const command = { key: crypto.randomUUID(), ...(reason === undefined ? {} : { reason }) };
  sessionStorage.setItem(storage, JSON.stringify(command));
  return command;
}
export function clearCommand(identity: string) { sessionStorage.removeItem('activityos:booking-command:' + identity); }
export function pendingCommand(identity: string): { key: string; reason?: string } | null {
  const saved = sessionStorage.getItem('activityos:booking-command:' + identity);
  return saved ? JSON.parse(saved) : null;
}
