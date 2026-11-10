import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreditListDto, RevokeCreditDto } from './credit.dto';
import { terminalFingerprint } from './credit-lifecycle';

describe('Credit lifecycle contracts', () => {
  const key = randomUUID();
  it('fingerprints the operation, tenant, credit, student and normalized reason', () => {
    const fingerprint = terminalFingerprint('REVOKE', 'org', 'credit', 'student', 'Reviewed');
    expect(terminalFingerprint('REVOKE', 'org', 'credit', 'student', 'Reviewed')).toBe(fingerprint);
    for (const other of [terminalFingerprint('EXPIRE', 'org', 'credit', 'student'), terminalFingerprint('REVOKE', 'other', 'credit', 'student', 'Reviewed'), terminalFingerprint('REVOKE', 'org', 'other', 'student', 'Reviewed'), terminalFingerprint('REVOKE', 'org', 'credit', 'other', 'Reviewed'), terminalFingerprint('REVOKE', 'org', 'credit', 'student', 'Changed')]) expect(other).not.toBe(fingerprint);
  });
  it('normalizes reasons before validation and persistence', async () => {
    const dto = plainToInstance(RevokeCreditDto, { idempotencyKey: key, reason: '  Reviewed  ' });
    expect(await validate(dto)).toHaveLength(0); expect(dto.reason).toBe('Reviewed');
  });
  it.each(['', '   ', null, 123, 'a'.repeat(1001)])('rejects invalid revocation reason %j', async reason => {
    expect(await validate(plainToInstance(RevokeCreditDto, { idempotencyKey: key, reason }))).not.toHaveLength(0);
  });
  it.each([10,25,50])('supports bounded page size %i', async pageSize => {
    expect(await validate(plainToInstance(CreditListDto, { pageSize: String(pageSize) }))).toHaveLength(0);
  });
  it.each([{ page: 0 }, { page: 1.5 }, { pageSize: 100 }, { pageSize: 0 }, { studentId: 'bad' }, { sortOrder: 'bad' }])('rejects invalid list input %j', async input => {
    expect(await validate(plainToInstance(CreditListDto, input))).not.toHaveLength(0);
  });
  it('defaults to page one and 25 entries', () => {
    expect(plainToInstance(CreditListDto, {})).toMatchObject({ page: 1, pageSize: 25, sortOrder: 'asc' });
  });
});
