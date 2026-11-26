import { authenticatedWorkspace, requestIdentity } from '../identity/request-context';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/** Booking feature gate after workspace authorization. */
@Injectable()
export class DevelopmentBookingAdminGuard implements CanActivate {
  permits(request:{socket?:{remoteAddress?:string}}):boolean {
    if (process.env.MAKE_UP_BOOKING_ADMIN_ENABLED !== 'true') return false;
    if (authenticatedWorkspace()) return true;
    return !requestIdentity.getStore() && process.env.NODE_ENV === 'test' &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket?.remoteAddress ?? '');
  }
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ socket?: { remoteAddress?: string } }>();
    if (!this.permits(request)) {
      throw new ForbiddenException({ reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED', message:'Make-up booking administration requires an authorized workspace and the feature must be enabled.' });
    }
    return true;
  }
}
