import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { requestIdentity } from '../identity/request-context';

export async function assertParentStudent(tx: Prisma.TransactionClient, organizationId: string, studentId?: string) {
  const scope = requestIdentity.getStore();
  if (!scope?.parentStudentId) return;
  if (!scope.accountId || (studentId !== undefined && studentId !== scope.parentStudentId) ||
      !await tx.guardianStudentGrant.findFirst({
        where: { accountId: scope.accountId, organizationId, relationship: { studentId: scope.parentStudentId, loginEnabled: true } },
        select: { relationshipId: true }
      })) throw new NotFoundException('Student is unavailable.');
}
