import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { recordApproval } from '../common/admin-approval';
import { requestIdentity } from '../identity/request-context';
import { ClerkIdentityService } from '../identity/clerk-identity.service';
import { registrationPolicies } from '../identity/registration-policies';
import { PrismaService } from '../prisma/prisma.service';
import { AcceptGuardianInvitationDto, GuardianContactDto, GuardianPolicyDto, GuardianRelationshipDto } from './guardian.dto';
import { guardianPreviewEnabled, invitationId, invitationLink } from './guardian-invitation';

type Tx = Prisma.TransactionClient;
const studentSummary = { id: true, firstName: true, lastName: true } as const;
const contact = { id: true, firstName: true, lastName: true, email: true, phone: true } as const;
const linkFields = { id: true, studentId: true, guardianId: true, relationship: true, primaryContact: true, loginEnabled: true,
  grant: { select: { grantedAt: true } }, student: { select: studentSummary } } as const;
const active = { revokedAt: null, acceptedAt: null } as const;
const normalized = (email?: string | null) => email?.trim().toLowerCase() || null;

@Injectable()
export class GuardiansService {
  constructor(private readonly db: PrismaService, private readonly clerk: ClerkIdentityService) {}

  private async audit(tx: Tx, organizationId: string, operation: string, target: string, evidence: object) {
    const actor = requestIdentity.getStore()?.accountId ?? 'ActivityOS';
    await recordApproval(tx, organizationId, operation, target,
      { operatorName: actor, approvalReference: 'Guardian access' }, undefined, evidence, true);
  }

  private async write<T>(organizationId: string, action: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await lockOrganizationRow(tx, organizationId);
      return action(tx);
    });
  }

  private async queue(tx: Tx, organizationId: string, guardianId: string, email: string | null, force = false) {
    const links = await tx.guardianStudent.findMany({
      where: { organizationId, guardianId, loginEnabled: true, grant: null }, select: { id: true }, orderBy: { id: 'asc' }
    });
    const relationshipIds = links.map(({ id }) => id);
    if (!relationshipIds.length || !email) {
      await tx.guardianInvitation.updateMany({ where: { organizationId, guardianId, ...active }, data: { revokedAt: new Date() } });
      return;
    }
    const now = new Date();
    const previous = await tx.guardianInvitation.findFirst({
      where: { organizationId, guardianId, ...active, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' }
    });
    if (!force && previous?.email === email && relationshipIds.join() === previous.relationshipIds.join()) return;
    await tx.guardianInvitation.updateMany({ where: { organizationId, guardianId, ...active }, data: { revokedAt: now } });
    const invitation = await tx.guardianInvitation.create({
      data: { organizationId, guardianId, email, relationshipIds, expiresAt: new Date(now.getTime() + 7 * 86400000),
        notification: { create: {} } }
    });
    await this.audit(tx, organizationId, 'GUARDIAN_INVITATION_QUEUED', invitation.id, { guardianId, relationshipIds, resend: force });
  }

  async addWithin(tx: Tx, organizationId: string, studentId: string, dto: GuardianRelationshipDto) {
    let guardian;
    if (dto.guardianId) {
      guardian = await tx.guardian.findUnique({ where: { id_organizationId: { id: dto.guardianId, organizationId } } });
      if (!guardian) throw new NotFoundException('Guardian not found.');
    } else {
      const { firstName, lastName, phone } = dto;
      const email = normalized(dto.email);
      if (!firstName || !lastName) throw new BadRequestException('Enter the guardian’s first and last name.');
      if (dto.loginEnabled && !email) throw new BadRequestException('An email is required for parent portal login.');
      if (email && await tx.guardian.findUnique({ where: { organizationId_email: { organizationId, email } } })) {
        throw new ConflictException('A guardian already has this email. Choose Link existing guardian.');
      }
      guardian = await tx.guardian.create({ data: { organizationId, firstName, lastName, email, phone } });
    }
    if (dto.loginEnabled && !guardian.email) throw new BadRequestException('An email is required for parent portal login.');
    if (await tx.guardianStudent.count({ where: { organizationId, guardianId: guardian.id } }) >= 100) {
      throw new ConflictException('This guardian already has the maximum of 100 student links.');
    }
    const where = { guardianId_studentId: { guardianId: guardian.id, studentId } };
    if (await tx.guardianStudent.findUnique({ where })) throw new ConflictException('This guardian is already linked to the student.');
    const link = await tx.guardianStudent.create({
      data: { organizationId, guardianId: guardian.id, studentId, relationship: dto.relationship,
        primaryContact: dto.primaryContact, loginEnabled: dto.loginEnabled }
    });
    await this.audit(tx, organizationId, 'GUARDIAN_LINKED', link.id, { studentId, guardianId: guardian.id, loginEnabled: dto.loginEnabled });
    await this.queue(tx, organizationId, guardian.id, guardian.email);
    return link;
  }

  async add(organizationId: string, studentId: string, dto: GuardianRelationshipDto) {
    return this.write(organizationId, async tx => {
      if (!await tx.student.findUnique({ where: { id_organizationId: { id: studentId, organizationId } }, select: { id: true } })) {
        throw new NotFoundException('Student not found.');
      }
      return this.addWithin(tx, organizationId, studentId, dto);
    });
  }

  async changeLink(organizationId: string, id: string, dto?: GuardianRelationshipDto) {
    return this.write(organizationId, async tx => {
      const where = { id_organizationId: { id, organizationId } };
      const link = await tx.guardianStudent.findUnique({ where, include: { guardian: { select: { email: true } } } });
      if (!link) throw new NotFoundException('Guardian relationship not found.');
      if (dto?.loginEnabled && !link.guardian.email) throw new BadRequestException('An email is required for parent portal login.');
      if (!dto?.loginEnabled) await tx.guardianStudentGrant.deleteMany({ where: { organizationId, relationshipId: id } });
      if (!dto) await tx.guardianStudent.delete({ where });
      else await tx.guardianStudent.update({ where, data: {
        relationship: dto.relationship, primaryContact: dto.primaryContact, loginEnabled: dto.loginEnabled
      } });
      const operation = !dto ? 'GUARDIAN_UNLINKED' : !dto.loginEnabled && link.loginEnabled ? 'GUARDIAN_LOGIN_REVOKED' : 'GUARDIAN_RELATIONSHIP_UPDATED';
      await this.audit(tx, organizationId, operation, id, { studentId: link.studentId, guardianId: link.guardianId, loginEnabled: dto?.loginEnabled ?? false });
      if (dto && !link.loginEnabled && dto.loginEnabled) await this.queue(tx, organizationId, link.guardianId, link.guardian.email, true);
      else if (!dto?.loginEnabled) {
        // Outstanding invitations retain permissions for independently enabled students.
        const remaining = await tx.guardianStudent.findMany({ where: { organizationId, guardianId: link.guardianId, loginEnabled: true }, select: { id: true } });
        const live = new Set(remaining.map(item => item.id));
        const invitations = await tx.guardianInvitation.findMany({ where: { organizationId, guardianId: link.guardianId, ...active } });
        for (const invitation of invitations) {
          if (!invitation.relationshipIds.some(id => live.has(id))) await tx.guardianInvitation.update({
            where: { id: invitation.id }, data: { revokedAt: new Date() }
          });
        }
      }
      return { id };
    });
  }

  async editContact(organizationId: string, id: string, dto: GuardianContactDto) {
    return this.write(organizationId, async tx => {
      const where = { id_organizationId: { id, organizationId } };
      const guardian = await tx.guardian.findUnique({ where, include: { links: { select: { id: true, loginEnabled: true } } } });
      if (!guardian) throw new NotFoundException('Guardian not found.');
      const email = dto.email === undefined ? guardian.email : normalized(dto.email);
      if (!email && guardian.links.some(link => link.loginEnabled)) throw new BadRequestException('Disable portal login before removing this email.');
      if (email !== guardian.email) {
        if (email && await tx.guardian.findUnique({ where: { organizationId_email: { organizationId, email } } })) {
          throw new ConflictException('This email is already assigned to another guardian.');
        }
        await tx.guardianStudentGrant.deleteMany({ where: { organizationId, relationshipId: { in: guardian.links.map(link => link.id) } } });
        await tx.guardianInvitation.updateMany({ where: { organizationId, guardianId: id, ...active }, data: { revokedAt: new Date() } });
        await this.audit(tx, organizationId, 'GUARDIAN_EMAIL_ACCESS_REVOKED', id, {});
      }
      const updated = await tx.guardian.update({ where, data: { ...dto, email }, select: contact });
      await this.audit(tx, organizationId, 'GUARDIAN_CONTACT_UPDATED', id, {});
      if (email !== guardian.email) await this.queue(tx, organizationId, id, email);
      return updated;
    });
  }

  async list(organizationId: string, search: string, page: number, studentId?: string, invitation?: 'OPEN', pageSize=25) {
    if (studentId && !await this.db.student.findUnique({ where: { id_organizationId: { id: studentId, organizationId } }, select: { id: true } })) throw new NotFoundException('Student not found.');
    const digits=search.replace(/\D/g,'');
    const phone=digits.length>=3 && /^[+\d().\s-]+$/.test(search);
    const terms=search.split(/\s+/).filter(Boolean).map(term=>'%'+term.replace(/[\\%_]/g,'\\$&')+'%');
    const filters=Prisma.sql`g.organization_id=${organizationId}::uuid
      ${studentId?Prisma.sql`AND EXISTS(SELECT FROM guardian_students gs WHERE gs.guardian_id=g.id AND gs.organization_id=g.organization_id AND gs.student_id=${studentId}::uuid)`:Prisma.empty}
      ${invitation==='OPEN'?Prisma.sql`AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.guardian_id=g.id AND gi.organization_id=g.organization_id AND gi.revoked_at IS NULL AND gi.accepted_at IS NULL AND gi.expires_at>now())`:Prisma.empty}
      ${phone?Prisma.sql`AND regexp_replace(COALESCE(g.phone,''),'[^0-9]','','g') LIKE ${'%'+digits+'%'}`:terms.length?Prisma.sql`AND ${Prisma.join(terms.map(term=>Prisma.sql`(concat_ws(' ',g.first_name,g.last_name,g.email,g.phone) ILIKE ${term} OR EXISTS(SELECT FROM guardian_students gs JOIN students st ON st.id=gs.student_id AND st.organization_id=gs.organization_id WHERE gs.guardian_id=g.id AND gs.organization_id=g.organization_id AND concat_ws(' ',st.first_name,st.last_name) ILIKE ${term}))`),' AND ')}`:Prisma.empty}`;
    const {rows,totalRecords}=await this.db.$transaction(async tx=>{
      const [counts,ids]=await Promise.all([
        tx.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM guardians g WHERE ${filters}`,
        tx.$queryRaw<Array<{id:string}>>`SELECT g.id FROM guardians g WHERE ${filters} ORDER BY g.last_name,g.first_name,g.id OFFSET ${(page-1)*pageSize} LIMIT ${pageSize}`
      ]);
      const rows=await tx.guardian.findMany({where:{organizationId,id:{in:ids.map(row=>row.id)}},
      select: { ...contact, links: { where: studentId ? { studentId } : undefined, select: linkFields, orderBy: { id: 'asc' } },
        invitations: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: {
          id: true, relationshipIds: true, expiresAt: true, revokedAt: true, acceptedAt: true,
          notification: { select: { failedAt: true } }
        } } },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }]
      });return{rows,totalRecords:counts[0].count};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
    return { preview: guardianPreviewEnabled(), hasNext: page*pageSize<totalRecords,
      pagination:{page,pageSize,totalRecords,totalPages:Math.ceil(totalRecords/pageSize)},
      guardians: rows.map(({ invitations, links, ...guardian }) => {
      const latest = invitations[0];
      return { ...guardian, links: links.map(({ grant, ...link }) => ({ ...link,
        status: !link.loginEnabled ? 'LOGIN_DISABLED' : grant ? 'CONNECTED' :
          !latest?.relationshipIds.includes(link.id) || latest.revokedAt || latest.acceptedAt ? 'INVITATION_REVOKED' :
          latest.expiresAt <= new Date() ? 'EXPIRED' : latest.notification?.failedAt ? 'DELIVERY_FAILED' : 'INVITATION_PENDING'
      })) };
    }) };
  }

  async invitationAction(organizationId: string, guardianId: string, action: 'resend' | 'revoke' | 'preview') {
    if (action === 'preview' && !guardianPreviewEnabled()) throw new NotFoundException('Email preview is unavailable.');
    return this.write(organizationId, async tx => {
      const guardian = await tx.guardian.findUnique({ where: { id_organizationId: { id: guardianId, organizationId } } });
      if (!guardian) throw new NotFoundException('Guardian not found.');
      if (action === 'resend') await this.queue(tx, organizationId, guardianId, guardian.email, true);
      else if (action === 'revoke') {
        const { count } = await tx.guardianInvitation.updateMany({ where: { organizationId, guardianId, ...active }, data: { revokedAt: new Date() } });
        if (count) await this.audit(tx, organizationId, 'GUARDIAN_INVITATION_REVOKED', guardianId, { count });
      } else {
        const invitation = await tx.guardianInvitation.findFirst({
          where: { organizationId, guardianId, ...active, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }
        });
        if (!invitation) throw new NotFoundException('No active invitation to preview.');
        return { url: invitationLink(invitation.id), recipient: invitation.email, subject: 'Your ActivityOS parent invitation' };
      }
      return { id: guardianId };
    });
  }

  private async recipient() {
    const identity = requestIdentity.getStore()!;
    if (!identity.accountId || !identity.principal) throw new ForbiddenException('Sign in to review the invitation.');
    const email = normalized(await this.clerk.verifiedEmail(identity.principal.subject));
    return { accountId: identity.accountId, email };
  }

  private async reviewWithin(tx: Tx, id: string, account: Awaited<ReturnType<GuardiansService['recipient']>>) {
    const invitation = await tx.guardianInvitation.findUnique({
      where: { id }, include: { guardian: { select: { ...contact, organization: {
        select: { id: true, name: true, guardianPolicyUrl: true, guardianPolicyVersion: true }
      } } } }
    });
    if (!invitation || invitation.revokedAt || invitation.acceptedAt || invitation.expiresAt <= new Date()) {
      throw new GoneException('This invitation has expired, been revoked, or already been used.');
    }
    if (invitation.email !== account.email || invitation.guardian.email !== account.email) {
      throw new ForbiddenException('Sign in with the verified email that received this invitation.');
    }
    if (await tx.guardianInvitation.findFirst({ where: {
      organizationId: invitation.organizationId, guardianId: invitation.guardianId, email: invitation.email,
      acceptedAt: { not: null }, NOT: { acceptedById: account.accountId }
    }, select: { id: true } })) throw new ForbiddenException('This guardian is already connected to another account.');
    const students = await tx.guardianStudent.findMany({
      where: { organizationId: invitation.organizationId, guardianId: invitation.guardianId,
        id: { in: invitation.relationshipIds }, loginEnabled: true, grant: null },
      select: { id: true, student: { select: studentSummary }, relationship: true }, orderBy: { id: 'asc' }
    });
    if (!students.length) throw new GoneException('No student permissions remain on this invitation.');
    const legal = registrationPolicies();
    if (!legal) throw new ServiceUnavailableException('Invitation acceptance requires Terms and Privacy policies.');
    const { organization } = invitation.guardian;
    const organizationPolicy = organization.guardianPolicyUrl && organization.guardianPolicyVersion
      ? { url: organization.guardianPolicyUrl, version: organization.guardianPolicyVersion } : null;
    return { invitation, students, legal, organizationPolicy };
  }

  async review(token: string) {
    const id = invitationId(token);
    const account = await this.recipient();
    return this.db.$transaction(async tx => {
      const { invitation, students, legal, organizationPolicy } = await this.reviewWithin(tx, id, account);
      const { organization, ...guardian } = invitation.guardian;
      return { guardian, organization: { id: organization.id, name: organization.name }, students, legal, organizationPolicy };
    });
  }

  async accept(dto: AcceptGuardianInvitationDto) {
    const id = invitationId(dto.token);
    const account = await this.recipient();
    const reference = await this.db.guardianInvitation.findUnique({ where: { id }, select: { organizationId: true } });
    if (!reference) throw new GoneException('This invitation is unavailable.');
    return this.write(reference.organizationId, async tx => {
      const { invitation, students, legal, organizationPolicy } = await this.reviewWithin(tx, id, account);
      if (students.map(student => student.id).join() !== [...dto.relationshipIds].sort().join() ||
        dto.termsVersion !== legal.terms.version || dto.privacyVersion !== legal.privacy.version ||
        (dto.organizationPolicyVersion ?? null) !== (organizationPolicy?.version ?? null) ||
        dto.acceptedOrganizationPolicy !== Boolean(organizationPolicy)) {
        throw new ConflictException('Student access or policies changed. Review the invitation again.');
      }
      const { organizationId, guardianId } = invitation;
      await tx.guardian.update({ where: { id_organizationId: { id: guardianId, organizationId } },
        data: { firstName: dto.firstName, lastName: dto.lastName, phone: dto.phone } });
      await tx.guardianStudentGrant.createMany({ data: students.map(item => ({
        organizationId, relationshipId: item.id, accountId: account.accountId
      })) });
      await tx.guardianInvitation.update({ where: { id }, data: {
        acceptedAt: new Date(), acceptedById: account.accountId, acknowledgment: {
          terms: legal.terms, privacy: legal.privacy, organizationPolicy, relationshipIds: dto.relationshipIds
        }
      } });
      await this.audit(tx, organizationId, 'GUARDIAN_INVITATION_ACCEPTED', id, { relationshipIds: dto.relationshipIds });
      return { accepted: true };
    });
  }

  async family(accountId: string) {
    const grants = await this.db.guardianStudentGrant.findMany({
      where: { accountId, relationship: { loginEnabled: true } },
      select: { relationship: { select: {
        student: { select: { ...studentSummary, organization: { select: { id: true, name: true } } } }
      } } },
      orderBy: { relationshipId: 'asc' }
    });
    return [...new Map(grants.map(({ relationship }) => [relationship.student.id, relationship.student])).values()];
  }

  async policy(organizationId: string, dto: GuardianPolicyDto) {
    let url: URL;
    try { url = new URL(dto.url); } catch { throw new BadRequestException('Enter an HTTPS policy URL.'); }
    if (url.protocol !== 'https:' || url.username || url.password) throw new BadRequestException('Enter an HTTPS policy URL.');
    return this.write(organizationId, async tx => {
      const current = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { guardianPolicyVersion: true, guardianPolicyUrl: true } });
      if (current.guardianPolicyVersion === dto.version && current.guardianPolicyUrl !== url.href) {
        throw new ConflictException('Use a new revision when the policy URL changes.');
      }
      await tx.organization.update({ where: { id: organizationId }, data: { guardianPolicyUrl: url.href, guardianPolicyVersion: dto.version } });
      await this.audit(tx, organizationId, 'GUARDIAN_POLICY_UPDATED', organizationId, { url: url.href, version: dto.version });
      return { url: url.href, version: dto.version };
    });
  }
}
