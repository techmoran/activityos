import { requireOrganizationRegistrationApproval } from './registration-access';
import { ClerkIdentityService } from './clerk-identity.service';
import { registrationPolicies } from './registration-policies';
import { BadRequestException, Body, ConflictException, Controller, Get, Post, ServiceUnavailableException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Equals, IsEmail, IsISO31661Alpha2, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { createHash, randomUUID } from 'node:crypto';
import { isValidIanaTimezone } from '../class-sessions/session-time';
import { createInitialTimezoneSnapshot } from '../organization/organization-timezone-snapshot';
import { PrismaService } from '../prisma/prisma.service';
import { IdentityOnly } from './workspace.guard';
import { hasWorkspaceAccess, requestIdentity } from './request-context';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

class RegisterOrganizationDto {
  @IsUUID() commandKey!: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) organizationType!: string;
  @Transform(trim) @IsEmail() @MaxLength(254) businessEmail!: string;
  @Transform(trim) @Matches(/^\+?[\d(). -]{7,30}$/) businessPhone!: string;
  @Transform(trim) @IsString() @MinLength(3) @MaxLength(500) businessAddress!: string;
  @IsISO31661Alpha2() country!: string;
  @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsString() @MaxLength(64) timezone!: string;
  @Equals(true) acceptedTerms!: boolean;
  @Equals(true) acceptedPrivacy!: boolean;
  @IsString() @MinLength(1) @MaxLength(80) termsVersion!: string;
  @IsString() @MinLength(1) @MaxLength(80) privacyVersion!: string;
}

const organizationSelect = { id: true, name: true, timezone: true } as const;

@Controller('workspaces')
@IdentityOnly()
export class WorkspacesController {
  constructor(private readonly prisma: PrismaService, private readonly clerk: ClerkIdentityService) {}

  @Get()
  async list() {
    const accountId = requestIdentity.getStore()!.accountId!;
    const memberships = await this.prisma.organizationMembership.findMany({
      where: { accountId, revokedAt: null, roles: { some: {} } },
      select: { organization: { select: organizationSelect }, roles: { select: { role: true } } },
      orderBy: [{ organization: { name: 'asc' } }, { organizationId: 'asc' }]
    });
    const bindings=await this.prisma.staffInstructorAccount.findMany({where:{accountId}});const profiles=await this.prisma.instructor.findMany({where:{id:{in:bindings.map(b=>b.instructorId)},status:'ACTIVE'},select:{id:true}});
    return { data: { accountId, workspaces: memberships.map(({ organization, roles }) => {
      const assigned = roles.map(({ role }) => role);
      return { ...organization, roles: assigned, access: hasWorkspaceAccess(assigned),instructorAccess:assigned.includes('INSTRUCTOR')&&bindings.some(b=>b.organizationId===organization.id&&profiles.some(p=>p.id===b.instructorId)) };
    }), legal: registrationPolicies() } };
  }

  @Post()
  async register(@Body() dto: RegisterOrganizationDto) {
    const identity = requestIdentity.getStore()!;
    const accountId = identity.accountId!;
    await requireOrganizationRegistrationApproval(() => this.clerk.verifiedEmail(identity.principal!.subject));
    const { commandKey, acceptedTerms, acceptedPrivacy, termsVersion, privacyVersion, ...profile } = dto;
    const fingerprint = createHash('sha256').update(JSON.stringify({ profile, acceptedTerms, acceptedPrivacy, termsVersion, privacyVersion })).digest('hex');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM user_accounts WHERE id=${accountId}::uuid FOR UPDATE`;
      const prior = await tx.organizationRegistration.findUnique({
        where: { accountId_commandKey: { accountId, commandKey } },
        include: { organization: { select: organizationSelect } }
      });
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new ConflictException('This registration key belongs to different details.');
        return { data: prior.organization };
      }
      const legal = registrationPolicies();
      if (!legal) throw new ServiceUnavailableException('Organization registration terms and privacy policy are not configured.');
      if (termsVersion !== legal.terms.version || privacyVersion !== legal.privacy.version) {
        throw new ConflictException('Reload the form and review the updated terms and privacy policy.');
      }
      if (!isValidIanaTimezone(profile.timezone)) throw new BadRequestException('Choose a valid IANA timezone.');
      if (!Intl.supportedValuesOf('currency').includes(profile.currency)) throw new BadRequestException('Choose a supported currency.');

      const organization = await tx.organization.create({
        data: { ...profile, slug: randomUUID() }, select: organizationSelect
      });
      await createInitialTimezoneSnapshot(tx, organization.id, organization.timezone);
      await tx.organizationMembership.create({ data: {
        organizationId: organization.id, accountId, roles: { create: { role: 'OWNER' } }
      } });
      await tx.organizationRegistration.create({ data: {
        organizationId: organization.id, accountId, commandKey, fingerprint, termsVersion, privacyVersion
      } });
      return { data: organization };
    });
  }
}
