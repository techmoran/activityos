import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CreateClassGroupDto } from './dto/create-class-group.dto';
import { ListClassGroupsQueryDto } from './dto/list-class-groups-query.dto';
import { CreateRecurringScheduleDto, UpdateRecurringScheduleDto } from './dto/recurring-schedule.dto';
import { UpdateClassGroupDto } from './dto/update-class-group.dto';
import { ClassGroupsService } from './class-groups.service';
import { GenerateClassSessionsDto } from '../class-sessions/dto/generate-class-sessions.dto';
import { ClassSessionsService } from '../class-sessions/class-sessions.service';

@Controller('class-groups')
export class ClassGroupsController {
  constructor(private readonly classGroupsService: ClassGroupsService, private readonly classSessionsService: ClassSessionsService) {}

  @Get()
  list(@Query() query: ListClassGroupsQueryDto) { return this.classGroupsService.list(query); }

  @Get(':id')
  getById(@Param('id', new ParseUUIDPipe()) id: string) { return this.classGroupsService.getById(id); }

  @Post()
  create(@Body() dto: CreateClassGroupDto) { return this.classGroupsService.create(dto); }

  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateClassGroupDto) {
    return this.classGroupsService.update(id, dto);
  }

  @Get(':id/schedules')
  listSchedules(@Param('id', new ParseUUIDPipe()) id: string) { return this.classGroupsService.listSchedules(id); }

  @Post(':id/schedules')
  createSchedule(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CreateRecurringScheduleDto) {
    return this.classGroupsService.createSchedule(id, dto);
  }

  @Patch(':id/schedules/:scheduleId')
  updateSchedule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body() dto: UpdateRecurringScheduleDto
  ) { return this.classGroupsService.updateSchedule(id, scheduleId, dto); }

  @Delete(':id/schedules/:scheduleId')
  deleteSchedule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string
  ) { return this.classGroupsService.deleteSchedule(id, scheduleId); }

  @Post(':id/schedules/:scheduleId/generate')
  generateSessions(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body() dto: GenerateClassSessionsDto
  ) { return this.classSessionsService.generateFromSchedule(id, scheduleId, dto); }
}
