import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { ExternalPrincipal } from './clerk-identity.service';

/** Platform operator command. The caller must independently verify the external principal. */
export async function claimExistingOrganization(prisma: PrismaClient, slug: string, principal: ExternalPrincipal) {
  return prisma.$transaction(async tx => {
    const [organization] = await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT id, name FROM organizations WHERE slug=${slug} FOR UPDATE
    `;
    if (!organization) throw new Error('Organization slug not found.');
    const identity = await tx.externalIdentity.findUnique({
      where: { provider_issuer_subject: principal }, select: { accountId: true }
    });
    if (!identity) throw new Error('That user must sign in to ActivityOS once before claiming an organization.');
    const accountId = identity.accountId;
    const organizationId = organization.id;
    const owners = await tx.organizationRoleAssignment.findMany({ where: { organizationId, role: 'OWNER' },
      select: { accountId: true, membership: { select: { revokedAt: true } } } });
    if (owners.some(owner => owner.accountId === accountId && !owner.membership.revokedAt)) return organization.name;
    if (owners.length) throw new Error('This organization already has ownership history. Use an explicit ownership transfer.');
    await tx.organizationMembership.upsert({
      where: { organizationId_accountId: { organizationId, accountId } },
      create: { organizationId, accountId }, update: { revokedAt: null }
    });
    await tx.organizationRoleAssignment.create({ data: { organizationId, accountId, role: 'OWNER' } });
    await tx.$executeRaw`
      INSERT INTO admin_configuration_events (organization_id,operation,target_id,command_key,operator_name,approval_reference,fingerprint,evidence)
      VALUES (${organizationId}::uuid,'EXISTING_ORGANIZATION_OWNER_CLAIM',${accountId}::uuid,gen_random_uuid(),
        'ActivityOS database operator','Explicit verified Clerk subject claim',${createHash('sha256').update(accountId).digest('hex')},jsonb_build_object('accountId',${accountId}::text))
    `;
    return organization.name;
  });
}
