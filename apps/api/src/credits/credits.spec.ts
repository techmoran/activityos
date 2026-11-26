import { requestIdentity } from '../identity/request-context';
import { DevelopmentCreditAdminGuard } from './development-credit-admin.guard';
import { issueFingerprint } from './credits.service';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IssueCreditDto, ApproveLegacyCreditPolicyDto } from './credit.dto';
import { CreateAbsencePolicyDto } from '../absences/dto/absence.dto';

describe('Credit administration contracts', () => {
  it('fingerprints the tenant, absence and student deterministically', () => {
    expect(issueFingerprint('org', 'absence', 'student')).toBe(issueFingerprint('org', 'absence', 'student'));
    expect(issueFingerprint('other', 'absence', 'student')).not.toBe(issueFingerprint('org', 'absence', 'student'));
    expect(issueFingerprint('org', 'other', 'student')).not.toBe(issueFingerprint('org', 'absence', 'student'));
  });
  it('requires organization authorization for credit administration', () => {
    const guard = new DevelopmentCreditAdminGuard();
    expect(() => requestIdentity.run({}, () => guard.canActivate())).toThrow();
    expect(() => requestIdentity.run({ accountId: 'account', organizationId: 'org', roles: ['FINANCE_MANAGER'] }, () => guard.canActivate())).toThrow();
    expect(requestIdentity.run({ accountId: 'account', organizationId: 'org', roles: ['ADMINISTRATOR'] }, () => guard.canActivate())).toBe(true);
  });
  it('rejects invalid keys, blank approvals and unsupported rules', async () => {
    expect(await validate(plainToInstance(IssueCreditDto, { idempotencyKey: 'bad' }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(ApproveLegacyCreditPolicyDto, { reason: '  ' }))).not.toHaveLength(0);
    for (const change of [{ creditsEnabled: null }, { creditsEnabled: 'true' }, { creditQuantity: 2 }, { creditLifetimeDays: 0 }]) expect(await validate(plainToInstance(CreateAbsencePolicyDto, { effectiveFrom: '2035-01-01T00:00:00Z', ...change }))).not.toHaveLength(0);
  });
});
