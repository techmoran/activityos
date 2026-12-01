import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { IdentityOnly } from '../identity/workspace.guard';
import { requestIdentity } from '../identity/request-context';
import { AcceptGuardianInvitationDto, GuardianContactDto, GuardianPolicyDto, GuardianRelationshipDto, InvitationTokenDto } from './guardian.dto';
import { GuardiansService } from './guardians.service';

class FamiliesQuery {
  @IsString() @MaxLength(150) search = '';
  @Type(() => Number) @IsInt() @Min(1) @Max(10000) page = 1;
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsIn(['OPEN']) invitation?: 'OPEN';
}

@Controller()
export class GuardiansController {
  constructor(private readonly families: GuardiansService, private readonly scope: DemoOrganizationService) {}

  @Get('families')
  async list(@Query() query: FamiliesQuery) {
    return { data: await this.families.list(await this.scope.getId(), query.search.trim(), query.page, query.studentId, query.invitation) };
  }

  @Post('students/:id/guardians')
  async add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GuardianRelationshipDto) {
    return { data: await this.families.add(await this.scope.getId(), id, dto) };
  }

  @Patch('guardian-relationships/:id')
  async change(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GuardianRelationshipDto) {
    return { data: await this.families.changeLink(await this.scope.getId(), id, dto) };
  }

  @Delete('guardian-relationships/:id')
  async unlink(@Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.families.changeLink(await this.scope.getId(), id) };
  }

  @Patch('families/:id')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GuardianContactDto) {
    return { data: await this.families.editContact(await this.scope.getId(), id, dto) };
  }

  @Post('families/:id/invitation/resend')
  async resend(@Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.families.invitationAction(await this.scope.getId(), id, 'resend') };
  }

  @Post('families/:id/invitation/revoke')
  async revoke(@Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.families.invitationAction(await this.scope.getId(), id, 'revoke') };
  }

  @Get('families/:id/invitation/preview')
  async preview(@Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.families.invitationAction(await this.scope.getId(), id, 'preview') };
  }

  @Put('organization/guardian-policy')
  async policy(@Body() dto: GuardianPolicyDto) {
    return { data: await this.families.policy(await this.scope.getId(), dto) };
  }
}

@Controller('family')
@IdentityOnly()
export class ParentPortalController {
  constructor(private readonly families: GuardiansService) {}

  @Get()
  async list() {
    return { data: await this.families.family(requestIdentity.getStore()!.accountId!) };
  }

  @Post('invitation/review')
  async review(@Body() dto: InvitationTokenDto) {
    return { data: await this.families.review(dto.token) };
  }

  @Post('invitation/accept')
  async accept(@Body() dto: AcceptGuardianInvitationDto) {
    return { data: await this.families.accept(dto) };
  }
}
