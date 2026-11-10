import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CreateAbsencePolicyDto, PolicyPageDto } from '../absences/dto/absence.dto';
import { CreditsService } from './credits.service';
import { ApproveLegacyCreditPolicyDto, IssueCreditDto, CreditListDto, RevokeCreditDto } from './credit.dto';
import { DevelopmentCreditAdminGuard } from './development-credit-admin.guard';

@Controller('absence-requests')
export class CreditsController {
  constructor(private readonly credits: CreditsService) {}
  @Get(':id/credit-eligibility') async eligibility(@Param('id', new ParseUUIDPipe()) id: string) { return { data: await this.credits.getEligibility(id) }; }
  @Post(':id/credit') @UseGuards(DevelopmentCreditAdminGuard)
  async issue(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: IssueCreditDto) { return { data: await this.credits.issue(id, dto) }; }
}
@Controller('organization/credit-policy-versions')
export class CreditPoliciesController {
  constructor(private readonly credits: CreditsService) {}
  @Get() async list(@Query() query: PolicyPageDto) { return { data: await this.credits.listPolicies(query) }; }
  @Post() @UseGuards(DevelopmentCreditAdminGuard)
  async create(@Body() dto: CreateAbsencePolicyDto) { return { data: await this.credits.createPolicy(dto) }; }
  @Post(':id/legacy-approval') @UseGuards(DevelopmentCreditAdminGuard)
  async approve(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ApproveLegacyCreditPolicyDto) { return { data: await this.credits.approveLegacy(id, dto) }; }
}

@Controller('students')
export class StudentCreditBalanceController {
  constructor(private readonly credits: CreditsService) {}
  @Get(':id/make-up-credit-balance') async balance(@Param('id', new ParseUUIDPipe()) id: string) { return { data: await this.credits.balance(id) }; }
}
@Controller('make-up-credits')
export class CreditLifecycleController {
  constructor(private readonly credits: CreditsService) {}
  @Get() list(@Query() query: CreditListDto) { return this.credits.list(query); }
  @Get(':id') async detail(@Param('id', new ParseUUIDPipe()) id: string) { return { data: await this.credits.detail(id) }; }
  @Post(':id/expire') @UseGuards(DevelopmentCreditAdminGuard)
  async expire(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: IssueCreditDto) { return { data: await this.credits.expire(id, dto) }; }
  @Post(':id/revoke') @UseGuards(DevelopmentCreditAdminGuard)
  async revoke(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: RevokeCreditDto) { return { data: await this.credits.revoke(id, dto) }; }
}
