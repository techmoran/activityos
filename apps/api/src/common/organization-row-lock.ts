import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Acquire before student/group locks, including before INSERT's implicit FK locks. */
export async function lockOrganizationRow(tx: Prisma.TransactionClient, organizationId: string): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM organizations WHERE id=${organizationId}::uuid FOR UPDATE
  `;
  if (!rows.length) throw new NotFoundException('Organization not found');
}
