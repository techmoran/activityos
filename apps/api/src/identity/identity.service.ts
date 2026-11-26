import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ClerkIdentityService, ExternalPrincipal } from './clerk-identity.service';

@Injectable()
export class IdentityService {
  constructor(private readonly prisma: PrismaService, private readonly clerk: ClerkIdentityService) {}

  async resolveAccount(principal: ExternalPrincipal): Promise<string> {
    const where = { provider_issuer_subject: principal };
    const existing = await this.prisma.externalIdentity.findUnique({ where, select: { accountId: true } });
    if (existing) return existing.accountId;

    const verifiedEmail = await this.clerk.verifiedEmail(principal.subject);
    return this.prisma.$transaction(async tx => {
      // Serialize first login for this immutable identity. A retry must reuse the same account.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(principal)}, 0))`;
      const linked = await tx.externalIdentity.findUnique({ where, select: { accountId: true } });
      if (linked) return linked.accountId;
      const identity = await tx.externalIdentity.create({
        data: { ...principal, verifiedEmail, account: { create: {} } },
        select: { accountId: true }
      });
      return identity.accountId;
    });
  }
}
