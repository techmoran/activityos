import { PublicHealth } from '../identity/workspace.guard';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
@PublicHealth()
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async getHealth(): Promise<{ data: { status: string; database: string } }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { data: { status: 'ok', database: 'connected' } };
    } catch {
      throw new ServiceUnavailableException('Database is unavailable');
    }
  }
}
