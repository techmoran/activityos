import { Controller, Get, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { OverviewDto } from '../billing/billing.dto';
import { ReportingService } from './reporting.service';

export const makeUpStates = ['AVAILABLE', 'BOOKED', 'COMPLETED', 'MISSED', 'EXPIRED', 'HOLD', 'INVALIDATED', 'REVIEW', 'REVOKED', 'FORFEITED', 'OFFSET', 'NOT_YET_AVAILABLE', 'CONSUMED', 'UNAVAILABLE'] as const;

export class MakeUpsReportQuery {
  @IsOptional() @IsIn(makeUpStates) status?: typeof makeUpStates[number];
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsUUID() classGroupId?: string;
  @IsOptional() @IsInt() @Type(() => Number) @Min(1) @Max(100000) page = 1;
  @IsOptional() @IsInt() @Type(() => Number) @Min(1) @Max(60) expiresWithin?: number;
}

@Controller('reporting')
export class ReportingController {
  constructor(private readonly reports: ReportingService) {}

  @Get('dashboard')
  async dashboard() { return {data: await this.reports.dashboard()}; }

  @Get('enrollment')
  async enrollment(@Query() query: OverviewDto) { return {data: await this.reports.enrollment(query)}; }

  @Get('make-ups')
  async makeUps(@Query() query: MakeUpsReportQuery) { return {data: await this.reports.makeUps(query)}; }

  @Get('financial')
  async financial(@Query() query: OverviewDto) { return {data: await this.reports.financial(query)}; }
}
