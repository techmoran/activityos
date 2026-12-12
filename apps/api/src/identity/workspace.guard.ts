import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { isUUID } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { ClerkIdentityService } from './clerk-identity.service';
import { IdentityService } from './identity.service';
import { hasWorkspaceAccess, requestIdentity } from './request-context';

const access = Symbol('activityos-access');
export const InstructorAccess = () => SetMetadata(access, 'instructor');
export const IdentityOnly = () => SetMetadata(access, 'identity');
export const PublicHealth = () => SetMetadata(access, 'public');

@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly clerk: ClerkIdentityService,
    private readonly accounts: IdentityService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const level = this.reflector.getAllAndOverride<string>(access, [context.getHandler(), context.getClass()]);
    if (level === 'public') return true;
    const request = context.switchToHttp().getRequest<Request>();
    const principal = await this.clerk.authenticate(request.headers.authorization);
    const identity = requestIdentity.getStore();
    if (!identity) throw new ForbiddenException('Request identity is unavailable.');
    if (level === 'identity') {
      identity.principal = principal;
      identity.accountId = await this.accounts.resolveAccount(principal);
      return true;
    }
    const organizationId = request.headers['x-activityos-organization'];
    if (typeof organizationId !== 'string' || !isUUID(organizationId)) {
      throw new ForbiddenException('Select an authorized organization workspace.');
    }
    const externalIdentity = await this.prisma.externalIdentity.findUnique({
      where: { provider_issuer_subject: principal }, select: { accountId: true }
    });
    if (!externalIdentity) throw new ForbiddenException('You do not have access to this workspace.');
    const { accountId } = externalIdentity;
    const membership = await this.prisma.organizationMembership.findUnique({
      where: { organizationId_accountId: { organizationId, accountId } },
      select: { revokedAt: true, roles: { select: { role: true } } }
    });
    const roles = membership?.roles.map(({ role }) => role) ?? [];
    if (!membership || membership.revokedAt || (!hasWorkspaceAccess(roles)&&!(level==='instructor'&&roles.includes('INSTRUCTOR')))) {
      throw new ForbiddenException('You do not have access to this workspace.');
    }
    if(level==='instructor'){
      const binding=await this.prisma.staffInstructorAccount.findUnique({where:{organizationId_accountId:{organizationId,accountId}}});
      if(!binding||!roles.includes('INSTRUCTOR')||!await this.prisma.instructor.findFirst({where:{id:binding.instructorId,organizationId,status:'ACTIVE'},select:{id:true}}))throw new ForbiddenException('An active instructor login is required.');
      identity.instructorId=binding.instructorId;
    }
    Object.assign(identity, { accountId, organizationId, roles });
    return true;
  }
}
