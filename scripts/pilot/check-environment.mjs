import { pathToFileURL } from 'node:url';

// Read-only: no database connection, migration, secret values or email transmission.
export function checkEnvironment(env, kind = 'api') {
  const errors = [];
  const requireValue = key => { if (!env[key]?.trim()) errors.push(`${key} is required`); };
  const https = key => {
    try { const u = new URL(env[key]); if (u.protocol !== 'https:' || u.username || u.password || u.hostname.endsWith('.invalid') || ['localhost','127.0.0.1'].includes(u.hostname)) throw new Error(); return u; }
    catch { errors.push(`${key} must be a public HTTPS URL`); }
  };
  if (env.NODE_ENV !== 'production') errors.push('NODE_ENV must be production');
  if (env.ACTIVITYOS_LOCAL_POLICIES === 'true') errors.push('Local test policies must be disabled');
  if (kind === 'web') {
    if (!env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith('pk_live_')) errors.push('Production Clerk public key is required');
    if (!env.CLERK_SECRET_KEY?.startsWith('sk_live_')) errors.push('Production Clerk secret key is required');
    https('NEXT_PUBLIC_API_URL');
  } else {
    if (!env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_live_')) errors.push('Production Clerk public key is required');
    if (!env.CLERK_SECRET_KEY?.startsWith('sk_live_')) errors.push('Production Clerk secret key is required');
    https('CLERK_ISSUER');
    const origin = https('WEB_ORIGIN'); const invite = https('GUARDIAN_INVITATION_ORIGIN');
    if (origin && (origin.href !== origin.origin + '/' || env.WEB_ORIGIN !== origin.origin)) errors.push('WEB_ORIGIN must be one exact origin');
    if (origin && invite && (invite.origin !== origin.origin || invite.href !== invite.origin + '/')) errors.push('Invitation origin must match the web origin');
    https('ACTIVITYOS_TERMS_URL'); https('ACTIVITYOS_PRIVACY_URL');
    requireValue('ACTIVITYOS_TERMS_VERSION'); requireValue('ACTIVITYOS_PRIVACY_VERSION');
    if (env.ACTIVITYOS_REGISTRATION_MODE !== 'invite-only') errors.push('Pilot registration must be invite-only');
    const approved=(env.ACTIVITYOS_PILOT_OWNER_EMAILS ?? '').split(',').map(x=>x.trim()).filter(Boolean);
    if (!approved.length || approved.some(x=>!/^\S+@[^\s@]+\.[^\s@]+$/.test(x))) errors.push('Approved pilot owner emails are required');
    if ((env.GUARDIAN_INVITATION_SECRET?.length ?? 0) < 32) errors.push('Invitation signing secret must have at least 32 characters');
    try { const u=new URL(env.DATABASE_URL); if (!['postgres:','postgresql:'].includes(u.protocol) || ['localhost','127.0.0.1','::1'].includes(u.hostname) || u.pathname !== '/activityos_pilot') throw new Error(); }
    catch { errors.push('DATABASE_URL must point to the separate activityos_pilot database'); }
    if (env.API_HOST !== '0.0.0.0') errors.push('Hosted API_HOST must be 0.0.0.0');
    if (env.GUARDIAN_MAIL_MODE && env.GUARDIAN_MAIL_MODE !== 'resend') errors.push('Hosted mail mode must be paused or resend');
    if (env.GUARDIAN_MAIL_MODE === 'resend') {
      if (!env.RESEND_API_KEY?.startsWith('re_')) errors.push('Resend key is required for delivery');
      requireValue('RESEND_FROM');
    }
  }
  return errors;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const kind=process.argv[2];
  if (!['api','web'].includes(kind)) { console.error('Usage: node scripts/pilot/check-environment.mjs api|web'); process.exitCode=1; }
  else { const errors=checkEnvironment(process.env,kind); for(const error of errors)console.error(error); console.log(errors.length ? 'Pilot configuration blocked; no changes made.' : 'Pilot configuration checks passed (not a connectivity or launch certification).'); process.exitCode=errors.length?1:0; }
}
