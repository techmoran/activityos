import type { Response } from 'express';
import { MaterializeOccurrenceDto } from '../class-sessions/dto/materialize-occurrence.dto';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { CreateClassGroupDto } from './dto/create-class-group.dto';
import { ListClassGroupsQueryDto } from './dto/list-class-groups-query.dto';
import { CreateRecurringScheduleDto, UpdateRecurringScheduleDto } from './dto/recurring-schedule.dto';
import { UpdateClassGroupDto } from './dto/update-class-group.dto';
import { ClassGroupsService } from './class-groups.service';
import { GenerateClassSessionsDto } from '../class-sessions/dto/generate-class-sessions.dto';
import { ClassSessionsService } from '../class-sessions/class-sessions.service';
import { CalculateOccurrencesQueryDto, CreateRecurringScheduleVersionDto } from './dto/create-recurring-schedule-version.dto';
import { RecurringScheduleVersionsService } from './recurring-schedule-versions.service';
import { RecurringSchedulePausesService } from './recurring-schedule-pauses.service';
import { CreateRecurringSchedulePauseDto, ResumeRecurringSchedulePauseDto } from './dto/recurring-schedule-pause.dto';
import { CreateInstructorAssignmentDto } from './dto/create-instructor-assignment.dto';
import { ClassGroupInstructorAssignmentsService } from './class-group-instructor-assignments.service';

@Controller('class-groups')
export class ClassGroupsController {
  constructor(
    private readonly classGroupsService: ClassGroupsService,
    private readonly classSessionsService: ClassSessionsService,
    private readonly scheduleVersions: RecurringScheduleVersionsService,
    private readonly schedulePauses: RecurringSchedulePausesService,
    private readonly instructorAssignments: ClassGroupInstructorAssignmentsService
  ) {}

  @Get('lookup')
  lookup(@Query() query: ListClassGroupsQueryDto) { return this.classGroupsService.lookup(query); }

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

  @Get(':id/schedules/:scheduleId/versions')
  listScheduleVersions(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string
  ) { return this.scheduleVersions.list(id, scheduleId); }

  @Get(':id/schedules/:scheduleId/versions/:versionId/occurrences')
  calculateScheduleVersionOccurrences(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Param('versionId', new ParseUUIDPipe()) versionId: string,
    @Query() query: CalculateOccurrencesQueryDto
  ) { return this.scheduleVersions.calculate(id, scheduleId, versionId, query); }

  @Post(':id/schedules/:scheduleId/versions')
  createScheduleVersion(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body() dto: CreateRecurringScheduleVersionDto
  ) { return this.scheduleVersions.create(id, scheduleId, dto); }

  @Get(':id/schedules/:scheduleId/pauses')
  listSchedulePauses(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string
  ) { return this.schedulePauses.list(id, scheduleId); }

  @Post(':id/schedules/:scheduleId/pauses')
  createSchedulePause(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body() dto: CreateRecurringSchedulePauseDto
  ) { return this.schedulePauses.create(id, scheduleId, dto); }

  @Post(':id/schedules/:scheduleId/pauses/:pauseId/resume')
  resumeSchedulePause(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Param('pauseId', new ParseUUIDPipe()) pauseId: string,
    @Body() dto: ResumeRecurringSchedulePauseDto
  ) { return this.schedulePauses.resume(id, scheduleId, pauseId, dto); }

  @Post(':id/schedules/:scheduleId/pauses/:pauseId/cancel')
  cancelSchedulePause(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Param('pauseId', new ParseUUIDPipe()) pauseId: string
  ) { return this.schedulePauses.cancel(id, scheduleId, pauseId); }

  @Get(':id/instructor-assignments')
  listInstructorAssignments(@Param('id', new ParseUUIDPipe()) id: string) { return this.instructorAssignments.list(id); }

  @Post(':id/instructor-assignments')
  createInstructorAssignment(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CreateInstructorAssignmentDto) {
    return this.instructorAssignments.create(id, dto);
  }

  @Delete(':id/schedules/:scheduleId')
  deleteSchedule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string
  ) { return this.classGroupsService.deleteSchedule(id, scheduleId); }

  @Post(':id/schedules/:scheduleId/materialize')
  async materializeOccurrence(
    @Param('id', new ParseUUIDPipe()) classGroupId: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body() dto: MaterializeOccurrenceDto,
    @Res({ passthrough: true }) response: Response
  ) {
    const result = await this.classSessionsService.materializeOccurrence(classGroupId, scheduleId, dto);
    response.status(result.data.created ? 201 : 200);
    return result;
  }

  @Post(':id/schedules/:scheduleId/generate')
  generateSessions(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body() dto: GenerateClassSessionsDto
  ) { return this.classSessionsService.generateFromSchedule(id, scheduleId, dto); }
}
