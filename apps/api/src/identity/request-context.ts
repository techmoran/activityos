import { AsyncLocalStorage } from 'node:async_hooks';
import type { ExternalPrincipal } from './clerk-identity.service';
import type { OrganizationRole } from '@prisma/client';

export type RequestIdentity = {
  accountId?: string;
  principal?: ExternalPrincipal;
  organizationId?: string;
  parentStudentId?: string;
  instructorId?:string;
  roles?: OrganizationRole[];
};

export const requestIdentity = new AsyncLocalStorage<RequestIdentity>();

export function hasWorkspaceAccess(roles: OrganizationRole[]) {
  return roles.includes('OWNER') || roles.includes('ADMINISTRATOR');
}

export function authenticatedWorkspace() {
  const identity = requestIdentity.getStore();
  return Boolean(identity?.accountId && identity.organizationId && hasWorkspaceAccess(identity.roles ?? []));
}
