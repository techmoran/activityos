import { ExecutionContext } from '@nestjs/common';
import { DevelopmentBookingAdminGuard } from './development-booking-admin.guard';

describe('Local development booking authorization boundary',()=>{
  const oldMode=process.env.NODE_ENV,oldFlag=process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;
  const ctx=(address:string)=>({switchToHttp:()=>({getRequest:()=>({socket:{remoteAddress:address},headers:{'x-forwarded-for':'127.0.0.1'}})})}) as ExecutionContext;
  afterEach(()=>{if(oldMode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldMode;if(oldFlag===undefined)delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;else process.env.MAKE_UP_BOOKING_ADMIN_ENABLED=oldFlag;});
  it.each(['127.0.0.1','::1','::ffff:127.0.0.1'])('permits only explicitly enabled local development: %s',ip=>{process.env.NODE_ENV='development';process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';expect(new DevelopmentBookingAdminGuard().canActivate(ctx(ip))).toBe(true);});
  it.each(['production','staging',''])('denies mode %s even with opt-in and loopback',mode=>{process.env.NODE_ENV=mode;process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';expect(()=>new DevelopmentBookingAdminGuard().canActivate(ctx('127.0.0.1'))).toThrow();});
  it('denies without opt-in',()=>{process.env.NODE_ENV='development';delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;expect(()=>new DevelopmentBookingAdminGuard().canActivate(ctx('127.0.0.1'))).toThrow();});
  it('ignores spoofed forwarded headers from non-loopback sockets',()=>{process.env.NODE_ENV='development';process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';expect(()=>new DevelopmentBookingAdminGuard().canActivate(ctx('192.0.2.1'))).toThrow();});
});
