import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/** Temporary local admin boundary, not authentication or production authorization. */
@Injectable()
export class DevelopmentBookingAdminGuard implements CanActivate {
  permits(request:{socket?:{remoteAddress?:string}}):boolean {
    return ['development','test'].includes(process.env.NODE_ENV??'') && process.env.MAKE_UP_BOOKING_ADMIN_ENABLED==='true' && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.socket?.remoteAddress??'');
  }
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ socket?: { remoteAddress?: string } }>();
    if (!this.permits(request)) {
      throw new ForbiddenException({ reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED', message:'Make-up booking requires explicitly enabled local development administration. Production requires authentication and authorization.' });
    }
    return true;
  }
}
