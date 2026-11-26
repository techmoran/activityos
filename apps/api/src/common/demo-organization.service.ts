import { requestIdentity } from '../identity/request-context';
import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export function organizationScopeWhere() {
  const context = requestIdentity.getStore();
  if (context?.organizationId) return { id: context.organizationId };
  // Isolated integration fixtures run without the HTTP authorization boundary.
  if (context || process.env.NODE_ENV !== 'test') throw new ForbiddenException('An authorized organization workspace is required.');
  return { slug: process.env.DEMO_ORGANIZATION_SLUG ?? 'demo-dance-academy' };
}

@Injectable()
export class DemoOrganizationService {
  constructor(private readonly prisma: PrismaService) {}

  async getId(): Promise<string> {
    const context = requestIdentity.getStore();
    if (context?.organizationId) return context.organizationId;
    const organization = await this.prisma.organization.findUnique({ where: organizationScopeWhere(), select: { id: true } });
    if (!organization) {
      throw new ServiceUnavailableException('The demo organization is not seeded. Run pnpm db:seed.');
    }
    return organization.id;
  }
}
