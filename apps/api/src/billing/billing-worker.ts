import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from './billing.service';

@Injectable()
export class BillingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(private readonly db: PrismaService, private readonly billing: BillingService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    const work = () => void this.drain().catch(() => this.logger.error('Could not poll billing schedules. The worker will retry.'));
    this.timer = setInterval(work, 60000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      const enabled = await this.db.billingSettings.findMany({where: {automaticFrom: {not: null}}, select: {organizationId: true}});
      for (const {organizationId} of enabled) {
        try {
          await this.billing.automatic(organizationId);
        } catch (error) {
          this.logger.warn(`Draft billing for ${organizationId} will retry. ${error instanceof Error ? error.message.split('\n')[0] : ''}`);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
