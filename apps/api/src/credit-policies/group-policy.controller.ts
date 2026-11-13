import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { DevelopmentBookingAdminGuard } from '../bookings/development-booking-admin.guard';
import { PolicyPageDto } from '../absences/dto/absence.dto';
import { GroupPolicyService } from './group-policy.service';
import { GroupPolicyOverrideDto, GroupPolicyTransitionDto, PolicyPreviewDto, PolicyLocalInstantDto, OrganizationPolicyViewDto } from './policy.dto';
@Controller('class-groups')
export class GroupPolicyController {
  constructor(private readonly policies:GroupPolicyService){}
  @Get(':id/credit-policy') async effective(@Param('id',new ParseUUIDPipe()) id:string,@Query() q:PolicyPreviewDto){return {data:await this.policies.effective(id,q.asOf)};}
  @Get(':id/credit-policy-versions') async history(@Param('id',new ParseUUIDPipe()) id:string,@Query() q:PolicyPageDto){return {data:await this.policies.history(id,q)};}
  @Post(':id/credit-policy-versions') @UseGuards(DevelopmentBookingAdminGuard)
  async override(@Param('id',new ParseUUIDPipe()) id:string,@Body() dto:GroupPolicyOverrideDto){return {data:await this.policies.append(id,dto,'OVERRIDE')};}
  @Post(':id/credit-policy-inheritance') @UseGuards(DevelopmentBookingAdminGuard)
  async inherit(@Param('id',new ParseUUIDPipe()) id:string,@Body() dto:GroupPolicyTransitionDto){return {data:await this.policies.append(id,dto,'INHERIT')};}
}
@Controller('class-sessions')
export class SessionPolicyController {
  constructor(private readonly policies:GroupPolicyService){}
  @Get(':id/credit-policy') async effective(@Param('id',new ParseUUIDPipe()) id:string,@Query() q:PolicyPreviewDto){return {data:await this.policies.session(id,q.asOf)};}
}
@Controller('organization')
export class EffectiveOrganizationPolicyController {
  constructor(private readonly policies:GroupPolicyService){}
  @Get('credit-policy/effective-instant') async instant(@Query() q:PolicyLocalInstantDto){return {data:await this.policies.localInstant(q)};}
  @Get('credit-policy') async effective(@Query() q:OrganizationPolicyViewDto){return {data:await this.policies.organization(q)};}
}
