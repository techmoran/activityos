import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isValidIanaTimezone } from '../class-sessions/session-time';

/** Call only for empty history while holding the organization row lock. */
export async function createInitialTimezoneSnapshot(
  tx: Prisma.TransactionClient,
  organizationId: string,
  timezone: string
) {
  if (!isValidIanaTimezone(timezone)) {
    throw new ConflictException('Use a valid organization IANA timezone before initializing timezone history.');
  }
  const rows = await tx.$queryRaw<Array<{ instant: Date }>>`SELECT clock_timestamp() AS "instant"`;
  if (!rows[0]?.instant) throw new ConflictException('Unable to establish the organization timezone baseline');

  // This records when the configured timezone was observed, without inferring historical dates.
  return tx.organizationTimezoneVersion.create({
    data: { organizationId, timezone, effectiveFrom: rows[0].instant, provenance: 'INITIAL_SNAPSHOT' }
  });
}
