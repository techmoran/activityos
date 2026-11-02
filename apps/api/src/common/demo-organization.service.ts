import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DemoOrganizationService {
  constructor(private readonly prisma: PrismaService) {}

  async getId(): Promise<string> {
    const slug = process.env.DEMO_ORGANIZATION_SLUG ?? 'demo-dance-academy';
    const organization = await this.prisma.organization.findUnique({ where: { slug }, select: { id: true } });
    if (!organization) {
      throw new ServiceUnavailableException('The demo organization is not seeded. Run pnpm db:seed.');
    }
    return organization.id;
  }
}
