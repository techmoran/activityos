import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    // The occurrence identity migration is pending. Keep legacy session queries
    // compatible with the current database until that migration is separately applied.
    super({ omit: { classSession: { sourceOccurrenceDate: true } } });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
