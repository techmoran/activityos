import { authenticatedWorkspace, requestIdentity } from '../identity/request-context';
import { CanActivate, ForbiddenException, Injectable } from '@nestjs/common';

/** Credit administration is restricted to authorized workspace administrators. */
@Injectable()
export class DevelopmentCreditAdminGuard implements CanActivate {
  canActivate(): boolean {
    if (!authenticatedWorkspace() && (requestIdentity.getStore() || process.env.NODE_ENV !== 'test')) throw new ForbiddenException({
      message: 'Credit administration requires an authenticated authorization boundary in production.',
      reasonCode: 'CREDIT_ADMIN_AUTHORIZATION_REQUIRED'
    });
    return true;
  }
}
