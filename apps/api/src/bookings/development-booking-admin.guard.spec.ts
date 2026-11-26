import { ExecutionContext } from '@nestjs/common';
import { requestIdentity } from '../identity/request-context';
import { DevelopmentBookingAdminGuard } from './development-booking-admin.guard';

describe('Booking workspace authorization and feature gate', () => {
  const previous = process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ socket: { remoteAddress: '127.0.0.1' } }) })
  } as ExecutionContext;
  const guard = new DevelopmentBookingAdminGuard();

  afterEach(() => {
    if (previous === undefined) delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;
    else process.env.MAKE_UP_BOOKING_ADMIN_ENABLED = previous;
  });

  it.each(['OWNER', 'ADMINISTRATOR'] as const)('allows an authorized %s when enabled', role => {
    process.env.MAKE_UP_BOOKING_ADMIN_ENABLED = 'true';
    expect(requestIdentity.run({ accountId: 'account', organizationId: 'workspace', roles: [role] },
      () => guard.canActivate(context))).toBe(true);
  });

  it.each(['INSTRUCTOR', 'FINANCE_MANAGER'] as const)('denies a workspace role without booking permission: %s', role => {
    process.env.MAKE_UP_BOOKING_ADMIN_ENABLED = 'true';
    expect(() => requestIdentity.run({ accountId: 'account', organizationId: 'workspace', roles: [role] },
      () => guard.canActivate(context))).toThrow();
  });

  it('denies unauthenticated HTTP requests from loopback', () => {
    process.env.MAKE_UP_BOOKING_ADMIN_ENABLED = 'true';
    expect(() => requestIdentity.run({}, () => guard.canActivate(context))).toThrow();
  });

  it('preserves the disabled booking feature gate even for owners', () => {
    delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;
    expect(() => requestIdentity.run({ accountId: 'account', organizationId: 'workspace', roles: ['OWNER'] },
      () => guard.canActivate(context))).toThrow();
  });
});
