import { claimExistingOrganization } from '../src/identity/claim-existing-organization';
import { createClerkClient } from '@clerk/backend';
import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
import { resolve } from 'node:path';

const apiEnvPath = resolve(__dirname, '../.env');
const apiEnv = config({ path: apiEnvPath }).parsed;
config({ path: resolve(__dirname, '../../../.env') });

async function claimOwner(prisma: PrismaClient) {
  const [slug, subject, email] = process.argv.slice(2);
  if (!slug || !subject || !email || process.argv.length !== 5) {
    throw new Error('Usage: pnpm identity:claim-owner <organization-slug> <clerk-user-id> <verified-primary-email>');
  }
  const issuer = process.env.CLERK_ISSUER?.trim() || apiEnv?.CLERK_ISSUER?.trim();
  const secretKey = process.env.CLERK_SECRET_KEY?.trim() || apiEnv?.CLERK_SECRET_KEY?.trim();
  if (!issuer || !secretKey) {
    const missing = [!issuer && 'CLERK_ISSUER', !secretKey && 'CLERK_SECRET_KEY'].filter(Boolean);
    throw new Error(`Set ${missing.join(' and ')} in ${apiEnvPath}.`);
  }
  const clerk = createClerkClient({ secretKey });
  const user = await clerk.users.getUser(subject);
  const primaryEmail = user.emailAddresses.find(address => address.id === user.primaryEmailAddressId);
  if (user.banned || user.locked || primaryEmail?.verification?.status !== 'verified' ||
      primaryEmail.emailAddress.toLowerCase() !== email.trim().toLowerCase()) {
    throw new Error('The specified Clerk user must have the matching verified primary email.');
  }
  return claimExistingOrganization(prisma, slug, { provider: 'clerk', issuer, subject });
}

const prisma = new PrismaClient();
void claimOwner(prisma).then(name => console.log(`Owner membership verified for ${name}.`))
  .catch((error: unknown) => { console.error(error instanceof Error ? error.message : 'Owner claim failed.'); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
