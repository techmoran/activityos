import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';

/** This gate limits new organizations, never staff/guardian invitation acceptance. */
export async function requireOrganizationRegistrationApproval(verifiedEmail: () => Promise<string>) {
  const mode = process.env.ACTIVITYOS_REGISTRATION_MODE;
  if (mode === 'public' || (!mode && process.env.NODE_ENV !== 'production')) return;
  if (mode !== 'invite-only') {
    throw new ServiceUnavailableException('New organization registration is not available. Contact ActivityOS for access.');
  }
  const approved = (process.env.ACTIVITYOS_PILOT_OWNER_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!approved.length) throw new ForbiddenException('Organization setup is invite-only. Contact ActivityOS to arrange your pilot.');
  // Read the current verified primary address from Clerk, not a form field or cached identity.
  const email = (await verifiedEmail()).trim().toLowerCase();
  if (!approved.includes(email)) throw new ForbiddenException('Organization setup is invite-only. Sign in with your approved pilot email or contact ActivityOS.');
}
