import type { Request } from 'express';
import { DevelopmentBookingAdminGuard } from '../bookings/development-booking-admin.guard';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ClassSessionsService } from './class-sessions.service';
import { ListClassSessionsDto } from './dto/list-class-sessions.dto';
import { CreateClassSessionDto } from './dto/create-class-session.dto';
import { UpdateClassSessionDto } from './dto/update-class-session.dto';
import { CancelClassSessionDto } from './dto/cancel-class-session.dto';
import { RescheduleClassSessionDto } from './dto/reschedule-class-session.dto';
import { ClassSessionsCalendarDto } from './dto/class-sessions-calendar.dto';
import { AttendanceVersionDto, UpdateAttendanceDto } from '../attendance/dto/update-attendance.dto';

@Controller('class-sessions')
export class ClassSessionsController {
  constructor(private readonly classSessionsService: ClassSessionsService,private readonly bookingAdmin:DevelopmentBookingAdminGuard) {}

  @Get()
  list(@Query() query: ListClassSessionsDto) {
    return this.classSessionsService.list(query);
  }

  @Get('calendar')
  listCalendar(@Query() query: ClassSessionsCalendarDto) {
    return this.classSessionsService.listCalendar(query);
  }

  @Get(':id')
  getById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.classSessionsService.getById(id);
  }

  @Get(':id/attendance')
  getAttendance(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.classSessionsService.getAttendance(id);
  }

  @Post(':id/attendance/initialize')
  initializeAttendance(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request) {
    return this.classSessionsService.initializeAttendance(id, this.bookingAdmin.permits(req));
  }

  @Patch(':id/attendance')
  updateAttendance(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateAttendanceDto, @Req() req: Request) {
    return this.classSessionsService.updateAttendance(id, dto, this.bookingAdmin.permits(req));
  }

  @Post(':id/attendance/reconcile-credits')
  reconcileCredits(@Param('id',new ParseUUIDPipe())id:string,@Body()dto:UpdateAttendanceDto,@Req()req:Request){return this.classSessionsService.reconcileAttendanceCredits(id,dto,this.bookingAdmin.permits(req));}

  @Post(':id/attendance/submit')
  submitAttendance(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: AttendanceVersionDto, @Req() req: Request) {
    return this.classSessionsService.submitAttendance(id, dto, this.bookingAdmin.permits(req));
  }

  @Post()
  create(@Body() dto: CreateClassSessionDto) {
    return this.classSessionsService.createOneTime(dto);
  }

  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateClassSessionDto) {
    return this.classSessionsService.updateSession(id, dto);
  }

  @Post(':id/cancel')
  cancel(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CancelClassSessionDto,@Req() req:Request) {
    return this.classSessionsService.cancelSession(id, dto,this.bookingAdmin.permits(req));
  }

  @Post(':id/reschedule')
  reschedule(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: RescheduleClassSessionDto) {
    return this.classSessionsService.rescheduleSession(id, dto);
  }
}
