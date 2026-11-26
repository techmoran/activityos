import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { recordApproval } from '../common/admin-approval';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { PrismaService } from '../prisma/prisma.service';
import { requestIdentity } from './request-context';

const assignableRoles = ['ADMINISTRATOR', 'INSTRUCTOR', 'FINANCE_MANAGER'] as const;
class AssignOrganizationRolesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(assignableRoles.length) @ArrayUnique()
  @IsIn(assignableRoles, { each: true })
  roles!: Array<typeof assignableRoles[number]>;
}

@Controller('organization/memberships')
export class MembershipsController {
  constructor(private readonly prisma: PrismaService) {}

  private owner() {
    const identity = requestIdentity.getStore();
    if (!identity?.organizationId || !identity.accountId || !identity.roles?.includes('OWNER')) {
      throw new ForbiddenException('Only organization owners can manage memberships.');
    }
    return { organizationId: identity.organizationId, accountId: identity.accountId };
  }

  @Get()
  async list() {
    const { organizationId } = this.owner();
    return { data: await this.prisma.organizationMembership.findMany({
      where: { organizationId },
      select: { accountId: true, createdAt: true, revokedAt: true, roles: { select: { role: true } } },
      orderBy: [{ createdAt: 'asc' }, { accountId: 'asc' }]
    }) };
  }

  private async lockOwner(tx: Prisma.TransactionClient, owner: ReturnType<MembershipsController['owner']>) {
    await lockOrganizationRow(tx, owner.organizationId);
    const stillOwner = await tx.organizationMembership.findFirst({
      where: { ...owner, revokedAt: null, roles: { some: { role: 'OWNER' } } }, select: { accountId: true }
    });
    if (!stillOwner) throw new ForbiddenException('Only organization owners can manage memberships.');
  }

  @Put(':accountId')
  async assign(@Param('accountId', new ParseUUIDPipe()) accountId: string, @Body() dto: AssignOrganizationRolesDto) {
    const owner = this.owner();
    const organizationId = owner.organizationId;
    return this.prisma.$transaction(async tx => {
      await this.lockOwner(tx, owner);
      const target = await tx.userAccount.findUnique({ where: { id: accountId }, select: { id: true } });
      if (!target) throw new NotFoundException('Account not found.');
      const where = { organizationId_accountId: { organizationId, accountId } };
      const membership = await tx.organizationMembership.findUnique({ where, select: { roles: { select: { role: true } } } });
      if (membership?.roles.some(({ role }) => role === 'OWNER')) {
        throw new ForbiddenException('Owner roles require a separate ownership transfer.');
      }
      await tx.organizationMembership.upsert({ where, create: { organizationId, accountId }, update: { revokedAt: null } });
      await tx.organizationRoleAssignment.deleteMany({ where: { organizationId, accountId, role: { notIn: dto.roles } } });
      await tx.organizationRoleAssignment.createMany({
        data: dto.roles.map(role => ({ organizationId, accountId, role })), skipDuplicates: true
      });
      await recordApproval(tx, organizationId, 'WORKSPACE_ROLES_ASSIGNED', accountId,
        { operatorName: owner.accountId, approvalReference: 'Verified workspace owner' }, undefined, { roles: dto.roles }, true);
      return { data: { accountId, roles: dto.roles } };
    });
  }

  @Delete(':accountId')
  async revoke(@Param('accountId', new ParseUUIDPipe()) accountId: string) {
    const owner = this.owner();
    return this.prisma.$transaction(async tx => {
      await this.lockOwner(tx, owner);
      const target = await tx.organizationMembership.findUnique({
        where: { organizationId_accountId: { organizationId: owner.organizationId, accountId } },
        select: { revokedAt: true, roles: { select: { role: true } } }
      });
      if (!target) throw new NotFoundException('Membership not found.');
      if (target.roles.some(({ role }) => role === 'OWNER')) {
        throw new ForbiddenException('Owner membership requires a separate ownership transfer.');
      }
      const revokedAt = target.revokedAt ?? new Date();
      if (!target.revokedAt) {
        await tx.organizationMembership.update({
          where: { organizationId_accountId: { organizationId: owner.organizationId, accountId } }, data: { revokedAt }
        });
        await recordApproval(tx, owner.organizationId, 'WORKSPACE_MEMBERSHIP_REVOKED', accountId,
          { operatorName: owner.accountId, approvalReference: 'Verified workspace owner' }, undefined, { revokedAt }, true);
      }
      return { data: { accountId, revokedAt } };
    });
  }
}
