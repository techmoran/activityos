import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { guardianPreviewEnabled, invitationLink } from './guardian-invitation';

type InvitationMessage = { id: string; recipient: string; organization: string };

@Injectable()
export class GuardianMailAdapter {
  async send(message: InvitationMessage) {
    if (guardianPreviewEnabled()) return;
    const endpoint = new URL(process.env.GUARDIAN_MAIL_WEBHOOK_URL ?? '');
    const secret = process.env.GUARDIAN_MAIL_WEBHOOK_SECRET;
    if (process.env.GUARDIAN_MAIL_MODE !== 'webhook' || endpoint.protocol !== 'https:' ||
        endpoint.username || endpoint.password || !secret) throw new Error('Guardian delivery is not configured.');
    const url = invitationLink(message.id);
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret, 'Idempotency-Key': message.id },
      body: JSON.stringify({
        type: 'activityos.guardian-invitation', to: message.recipient, organization: message.organization,
        invitationUrl: url, subject: 'Your ActivityOS parent invitation',
        text: `${message.organization} invited you to My Family in ActivityOS. Open your invitation within seven days: ${url}`
      })
    });
    if (!response.ok) throw new Error('Invitation delivery failed.');
  }
}

@Injectable()
export class GuardianMailWorker implements OnModuleInit, OnModuleDestroy {
  private running = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly db: PrismaService, private readonly adapter: GuardianMailAdapter) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    if (!guardianPreviewEnabled() && process.env.GUARDIAN_MAIL_MODE !== 'webhook') return;
    this.timer = setInterval(() => void this.drain().catch(() => undefined), 15000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      for (let i = 0; i < 10; i++) {
        const [item] = await this.db.$queryRaw<Array<{ id: string; attempts: number }>>`
          WITH candidate AS (
            SELECT n.invitation_id FROM guardian_notifications n
            JOIN guardian_invitations i ON i.id = n.invitation_id
            WHERE n.delivered_at IS NULL AND n.failed_at IS NULL AND n.next_attempt_at <= now()
              AND (n.lease_until IS NULL OR n.lease_until <= now())
              AND i.revoked_at IS NULL AND i.accepted_at IS NULL AND i.expires_at > now()
            ORDER BY n.next_attempt_at, n.invitation_id LIMIT 1 FOR UPDATE OF n SKIP LOCKED
          )
          UPDATE guardian_notifications n SET attempts = n.attempts + 1, lease_until = now() + interval '60 seconds'
          FROM candidate WHERE n.invitation_id = candidate.invitation_id
          RETURNING n.invitation_id AS id, n.attempts
        `;
        if (!item) break;
        const invitation = await this.db.guardianInvitation.findFirst({
          where: { id: item.id, revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } },
          select: { email: true, guardian: { select: { organization: { select: { name: true } } } } }
        });
        if (!invitation) continue;
        const where = { invitationId: item.id, attempts: item.attempts };
        try {
          await this.adapter.send({ id: item.id, recipient: invitation.email, organization: invitation.guardian.organization.name });
        } catch {
          const delay = Math.min(3600, 30 * 2 ** (item.attempts - 1)) * 1000;
          await this.db.guardianNotification.updateMany({ where, data: {
            leaseUntil: null, nextAttemptAt: new Date(Date.now() + delay), ...(item.attempts >= 5 ? { failedAt: new Date() } : {})
          } });
          continue;
        }
        await this.db.guardianNotification.updateMany({ where, data: { leaseUntil: null, deliveredAt: new Date() } });
      }
    } finally { this.running = false; }
  }
}
