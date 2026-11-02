import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Shared lock used by student status updates and enrollment create/transfer. */
export async function lockOrganizationStudent(tx: Prisma.TransactionClient, organizationId: string, studentId: string): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "students"
    WHERE "id" = ${studentId}::uuid AND "organization_id" = ${organizationId}::uuid
    FOR UPDATE
  `;
  if (rows.length === 0) throw new NotFoundException('Student not found');
}
