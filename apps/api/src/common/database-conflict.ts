import { BadRequestException, ConflictException, HttpException } from '@nestjs/common';

/** Only recognized database failure surfaces are translated. Never return database text. */
export function databaseConflict(error: unknown): HttpException | undefined {
  if (!error || typeof error !== 'object') return;
  const e = error as { code?: string; message?: string; meta?: { code?: string; message?: string; database_error?: string; target?: unknown } };
  const state = e.code === 'P2010' ? e.meta?.code : undefined;
  const text = [e.message, e.meta?.message, e.meta?.database_error].filter(Boolean).join(' ');
  const conflict = (reasonCode: string, message: string) => new ConflictException({ reasonCode, message });
  if (e.code === 'P2034' || ['40P01', '40001', '55P03', '57014'].includes(state ?? '')) {
    return conflict('RETRYABLE_CONCURRENCY_CONFLICT', 'A concurrent operation prevented this change. Refresh and retry the same command.');
  }
  if (e.code === 'P2003' || state === '23503') {
    return new BadRequestException({ reasonCode: 'INVALID_REFERENCE', message: 'A selected reference is invalid for this organization.' });
  }
  // Prisma model queries may surface trigger CHECK failures as P2004 (or an unknown
  // request error); raw SQL uses P2010/23514. Restrict matching to known trigger text.
  const triggerFailure = e.code === 'P2004' || state === '23514' || (!e.code && /PrismaClientUnknownRequestError/.test((error as object).constructor?.name ?? ''));
  if (triggerFailure) {
    if (/Destination occurrence is full|Booked occurrence invalid or over capacity|Session capacity is below|Session capacity cannot exceed/.test(text)) {
      return conflict('OCCURRENCE_CAPACITY_CONFLICT', 'This change would exceed a booked class session’s capacity or invalidate its availability.');
    }
    if (/Credit is consumed or terminal|Matching unrestored consumption required|Expired credit cannot be revoked or consumed/.test(text)) {
      return conflict('CREDIT_STATE_CONFLICT', 'This credit is already consumed, restored, or no longer available.');
    }
  }
  if ((e.code === 'P2002' || state === '23505') && /make_up_booking_active_student_occurrence|make_up_booking_active_credit|make_up_booking_idempotency_key|make_up_booking_event_command_key|credit_transaction_reversal_once/.test(text + JSON.stringify(e.meta?.target ?? ''))) {
    return conflict('BOOKING_UNIQUE_CONFLICT', 'This booking command conflicts with an existing booking or credit operation.');
  }
  if (e.code === 'P2002' || state === '23505') {
    // PostgreSQL/Prisma raw errors can omit the constraint name and retain only
    // "Key (columns)=(values) already exists". Match exact known column sets;
    // never return the values or treat an arbitrary unique violation as expected.
    const columns = Array.isArray(e.meta?.target) ? e.meta.target
      : /Key\s*\(([^)]+)\)=/.exec(e.meta?.message ?? '')?.[1].split(',').map(s => s.trim());
    const key = columns?.slice().sort().join(',');
    if (key === 'occurrence_root_session_id,organization_id,student_id' || key === 'consumption_id') {
      return conflict('BOOKING_UNIQUE_CONFLICT', 'This booking command conflicts with an existing booking or credit operation.');
    }
    if (key === 'idempotency_key,organization_id') return conflict('IDEMPOTENCY_CONFLICT', 'This command key already belongs to an existing operation. Refresh before retrying.');
    if (key === 'credit_id') return conflict('CREDIT_OPERATION_CONFLICT', 'This credit already funds a booking or has a conflicting ledger operation.');
  }
}
