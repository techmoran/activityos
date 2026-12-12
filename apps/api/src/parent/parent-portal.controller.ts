import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ValidateIf, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { MakeUpBookingsService } from '../bookings/make-up-bookings.service';
import { IdentityOnly } from '../identity/workspace.guard';
import { ParentPortalService } from './parent-portal.service';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class PageDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) page = 1;
}
class HistoryQuery extends PageDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
}
class MakeUpsQuery extends PageDto {
  @IsOptional() @Transform(({ value }) => value === 'true' ? true : value === 'false' ? false : value)
  @IsBoolean() upcoming?: boolean;
}
class OccurrenceDto {
  @IsString() @MinLength(36) @MaxLength(47) occurrenceKey!: string;
}
class ParentParticipationDto extends OccurrenceDto {
  @IsBoolean() attending!: boolean;
}
class ParentAbsenceDto extends OccurrenceDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
  @IsOptional() @IsUUID() idempotencyKey?: string;
}
class ParentBookingDto {
  @IsUUID() creditId!: string;
  @IsUUID() destinationSessionId!: string;
  @IsUUID() idempotencyKey!: string;
}
class ParentCancellationDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) cancellationReason!: string;
  @IsUUID() idempotencyKey!: string;
}
class ParentContactDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsOptional() @Transform(trim) @Matches(/^\+?[\d(). -]{7,30}$/) phone?: string | null;
}
class ParentPreferencesDto {
  @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() scheduleChanges?: boolean;
  @IsBoolean() emailReminders!: boolean;
  @IsBoolean() bookingNotifications!: boolean;
}

@Controller('family/students/:studentId')
@IdentityOnly()
export class ParentStudentController {
  constructor(private readonly portal: ParentPortalService, private readonly bookings: MakeUpBookingsService) {}

  @Get('dashboard')
  async dashboard(@Param('studentId', ParseUUIDPipe) id: string) {
    return { data: await this.portal.scoped(id, org => this.portal.dashboard(org, id)) };
  }
  @Get('attendance')
  async attendance(@Param('studentId', ParseUUIDPipe) id: string, @Query() query: HistoryQuery) {
    return { data: await this.portal.scoped(id, org => this.portal.attendance(org, id, query.fromDate, query.toDate, query.page)) };
  }
  @Put('participation')
  async participation(@Param('studentId', ParseUUIDPipe) id: string, @Body() dto: ParentParticipationDto) {
    return { data: await this.portal.scoped(id, org => this.portal.respond(org, id, dto.occurrenceKey, dto.attending)) };
  }
  @Post('absences')
  async absence(@Param('studentId', ParseUUIDPipe) id: string, @Body() dto: ParentAbsenceDto) {
    return { data: await this.portal.scoped(id, org => this.portal.reportAbsence(org, id, dto.occurrenceKey, dto.reason, dto.idempotencyKey)) };
  }
  @Get('makeups')
  async makeups(@Param('studentId', ParseUUIDPipe) id: string, @Query() query: MakeUpsQuery) {
    return { data: await this.portal.scoped(id, org => this.portal.makeups(org, id, query.page, query.upcoming)) };
  }
  @Get('makeups/:credit/eligible')
  async eligible(@Param('studentId', ParseUUIDPipe) id: string, @Param('credit', ParseUUIDPipe) creditId: string, @Query() query: PageDto) {
    const response = await this.portal.scoped(id, () => this.bookings.eligible({
      studentId: id, creditId, range: 'credit', page: query.page, pageSize: 25, sortOrder: 'asc'
    }));
    return { data: { sessions: response.data, pagination: response.pagination } };
  }
  @Post('makeups/bookings')
  async booking(@Param('studentId', ParseUUIDPipe) id: string, @Body() dto: ParentBookingDto) {
    const result = await this.portal.scoped(id, () => this.bookings.confirm({ ...dto, studentId: id }));
    return { data: { id: result.booking.id, status: result.booking.status } };
  }
  @Post('makeups/bookings/:booking/cancel')
  async cancel(@Param('studentId', ParseUUIDPipe) id: string, @Param('booking', ParseUUIDPipe) booking: string, @Body() dto: ParentCancellationDto) {
    const result = await this.portal.scoped(id, () => this.bookings.cancel(booking, { ...dto, cancellationSource: 'STUDENT_REQUEST' }));
    return { data: { id: result.booking.id, status: result.booking.status, outcome: result.cancellationOutcome } };
  }
  @Get('account')
  async account(@Param('studentId', ParseUUIDPipe) id: string) {
    return { data: await this.portal.scoped(id, org => this.portal.account(org, id)) };
  }
  @Patch('account')
  async update(@Param('studentId', ParseUUIDPipe) id: string, @Body() dto: ParentContactDto) {
    return { data: await this.portal.scoped(id, org => this.portal.updateContact(org, id, dto)) };
  }
  @Get('policies')
  async policies(@Param('studentId', ParseUUIDPipe) id: string) {
    return { data: await this.portal.scoped(id, org => this.portal.policies(org, id)) };
  }
  @Get('contact')
  async contact(@Param('studentId', ParseUUIDPipe) id: string) {
    return { data: await this.portal.scoped(id, org => this.portal.contact(org, id)) };
  }
  @Get('preferences')
  async preferences(@Param('studentId', ParseUUIDPipe) id: string) {
    return { data: await this.portal.scoped(id, org => this.portal.preferences(org, id)) };
  }
  @Put('preferences')
  async savePreferences(@Param('studentId', ParseUUIDPipe) id: string, @Body() dto: ParentPreferencesDto) {
    return { data: await this.portal.scoped(id, org => this.portal.preferences(org, id, dto)) };
  }
}
