import { createClerkClient } from '@clerk/backend';
import { ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

export type ExternalPrincipal = { provider: string; issuer: string; subject: string };
export type VerifiedPrincipal = ExternalPrincipal & { verifiedEmail: string };

@Injectable()
export class ClerkIdentityService {
  private client?: ReturnType<typeof createClerkClient>;

  private getClient() {
    const { CLERK_SECRET_KEY: secretKey, CLERK_PUBLISHABLE_KEY: publishableKey } = process.env;
    if (!publishableKey || !secretKey) throw new ServiceUnavailableException('Clerk authentication is not configured.');
    return this.client ??= createClerkClient({ secretKey, publishableKey, telemetry: { disabled: true, debug: false, samplingRate: 0 } });
  }

  async authenticate(authorization: string | undefined): Promise<ExternalPrincipal> {
    if (!authorization || !/^Bearer \S+$/i.test(authorization)) throw new UnauthorizedException('Sign in to continue.');
    const client = this.getClient();
    const issuer = process.env.CLERK_ISSUER;
    if (!issuer) throw new ServiceUnavailableException('Clerk issuer is not configured.');
    const authorizedParties = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',').map(origin => origin.trim());
    const request = new Request('http://activityos.internal', { headers: { authorization } });
    const state = await client.authenticateRequest(request, {
      jwtKey: process.env.CLERK_JWT_KEY, acceptsToken: 'session_token', authorizedParties
    }).catch(() => { throw new ServiceUnavailableException('Clerk session verification is unavailable.'); });
    const auth = state.toAuth();
    if (!state.isAuthenticated || !auth.userId || !auth.sessionId ||
        auth.sessionClaims.iss !== issuer || !authorizedParties.includes(auth.sessionClaims.azp ?? '') ||
        auth.sessionClaims.sts === 'pending') {
      throw new UnauthorizedException('Your session is invalid or has expired.');
    }
    return { provider: 'clerk', issuer, subject: auth.userId };
  }

  async verifiedEmail(subject: string): Promise<string> {
    if (!process.env.CLERK_SECRET_KEY) throw new ServiceUnavailableException('Clerk account verification is not configured.');
    const user = await this.getClient().users.getUser(subject).catch(() => {
      throw new ServiceUnavailableException('Unable to verify the Clerk account.');
    });
    const email = user.emailAddresses.find(address => address.id === user.primaryEmailAddressId);
    if (!email || email.verification?.status !== 'verified' || user.banned || user.locked) {
      throw new ForbiddenException('A verified primary email is required.');
    }
    return email.emailAddress;
  }
}
