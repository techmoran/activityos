import {sendResendMail} from '../notifications/resend-mail';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { guardianPreviewEnabled, invitationLink } from './guardian-invitation';

type InvitationMessage = { id: string; recipient: string; organization: string };

@Injectable()
export class GuardianMailAdapter {
  async send(message: InvitationMessage) {
    if (guardianPreviewEnabled()) return;
    const url = invitationLink(message.id);
    const subject = 'Your ActivityOS parent invitation';
    const text = `${message.organization} invited you to My Family in ActivityOS. Open your invitation within seven days: ${url}`;
    if (process.env.GUARDIAN_MAIL_MODE === 'resend') {
      return sendResendMail({to:message.recipient,subject,text,key:'guardian-invitation/'+message.id});
    }
    const endpoint = new URL(process.env.GUARDIAN_MAIL_WEBHOOK_URL ?? '');
    const secret = process.env.GUARDIAN_MAIL_WEBHOOK_SECRET;
    if (process.env.GUARDIAN_MAIL_MODE !== 'webhook' || endpoint.protocol !== 'https:' ||
        endpoint.username || endpoint.password || !secret) throw new Error('Guardian delivery is not configured.');
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret, 'Idempotency-Key': message.id },
      body: JSON.stringify({ type: 'activityos.guardian-invitation', to: message.recipient, organization: message.organization, invitationUrl: url, subject, text })
    });
    if (!response.ok) throw new Error('Invitation delivery failed.');
  }
}

@Injectable()
export class GuardianMailWorker implements OnModuleInit, OnModuleDestroy {
  private running = false;
  private readonly logger = new Logger(GuardianMailWorker.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly db: PrismaService, private readonly adapter: GuardianMailAdapter) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    if (!['webhook','resend'].includes(process.env.GUARDIAN_MAIL_MODE ?? '')) return;
    this.timer = setInterval(() => void this.drain().catch(() => undefined), 15000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async drain() {
    if (this.running || guardianPreviewEnabled()) return;
    if (!['webhook','resend'].includes(process.env.GUARDIAN_MAIL_MODE ?? '') && !(process.env.NODE_ENV === 'test' && process.env.GUARDIAN_MAIL_MODE === 'fixture')) return;
    this.running = true;
    try {
      // Resend retains idempotency keys for 24 hours. After an interrupted
      // ambiguous attempt ages out, require an explicit resend/new invitation.
      if (process.env.GUARDIAN_MAIL_MODE === 'resend') await this.db.$executeRaw`
        UPDATE guardian_notifications n SET failed_at=now(),lease_until=NULL
        FROM guardian_invitations i WHERE i.id=n.invitation_id AND n.delivered_at IS NULL AND n.failed_at IS NULL
          AND EXISTS(SELECT FROM organizations o WHERE o.id=i.organization_id AND o.guardian_invitation_emails_enabled) AND n.attempts>0 AND (n.lease_until IS NULL OR n.lease_until<=now()) AND i.created_at<now()-interval '23 hours'`;
      for (let i = 0; i < 10; i++) {
        const [item] = await this.db.$queryRaw<Array<{ id: string; attempts: number }>>`
          WITH candidate AS (
            SELECT n.invitation_id FROM guardian_notifications n
            JOIN guardian_invitations i ON i.id = n.invitation_id
            JOIN organizations o ON o.id=i.organization_id AND o.guardian_invitation_emails_enabled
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
          const receipt = await this.adapter.send({ id: item.id, recipient: invitation.email, organization: invitation.guardian.organization.name });
          if (receipt) this.logger.log(`Invitation ${item.id} accepted by ${receipt.provider}: ${receipt.id}`);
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
