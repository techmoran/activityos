import { CanActivate, ForbiddenException, Injectable } from '@nestjs/common';

/** No authentication exists yet. Deny these admin mutations entirely in production. */
@Injectable()
export class DevelopmentCreditAdminGuard implements CanActivate {
  canActivate(): boolean {
    if (process.env.NODE_ENV === 'production') throw new ForbiddenException({
      message: 'Credit administration requires an authenticated authorization boundary in production.',
      reasonCode: 'CREDIT_ADMIN_AUTHORIZATION_REQUIRED'
    });
    return true;
  }
}
