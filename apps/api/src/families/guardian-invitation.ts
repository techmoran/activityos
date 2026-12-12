import { createHmac, timingSafeEqual } from 'node:crypto';
import { GoneException, ServiceUnavailableException } from '@nestjs/common';

export function guardianPreviewEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.GUARDIAN_MAIL_MODE === 'preview' &&
    process.env.WEB_ORIGIN === 'http://localhost:3000';
}

function signature(id: string) {
  const secret = process.env.GUARDIAN_INVITATION_SECRET;
  if (!secret || secret.length < 32) throw new ServiceUnavailableException('Invitation links are temporarily unavailable.');
  return createHmac('sha256', secret).update('activityos:guardian-invitation:v1:' + id).digest();
}

export function invitationId(token: string) {
  const [id, encoded] = token.split('.');
  const supplied = Buffer.from(encoded, 'base64url');
  const expected = signature(id);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new GoneException('This invitation is unavailable.');
  }
  return id;
}

export function invitationLink(id: string) {
  const origin = process.env.GUARDIAN_INVITATION_ORIGIN ?? (guardianPreviewEnabled() ? 'http://localhost:3000' : '');
  const url = new URL('/family/invite', origin);
  const localDevelopment = process.env.NODE_ENV === 'development' && process.env.WEB_ORIGIN === 'http://localhost:3000' && url.origin === 'http://localhost:3000';
  if (url.username || url.password || (url.protocol !== 'https:' && !localDevelopment)) {
    throw new ServiceUnavailableException('Invitation links require an HTTPS origin.');
  }
  url.hash = id + '.' + signature(id).toString('base64url');
  return url.href;
}
