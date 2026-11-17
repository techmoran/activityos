import { AttendanceMatrixService } from './attendance-matrix.service';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AttendanceReportingService } from './attendance-reporting.service';
import { AttendanceMatrixQueryDto, AttendanceReportPageDto, AttendanceReportQueryDto, AttendanceTrendQueryDto } from './dto/attendance-report-query.dto';

@Controller('attendance/reports')
export class AttendanceReportingController {
  constructor(private readonly reporting: AttendanceReportingService, private readonly matrixReports: AttendanceMatrixService) {}
  @Get('matrix') async matrix(@Query() query: AttendanceMatrixQueryDto) { return { data: await this.matrixReports.matrix(query) }; }
  @Get('summary') async summary(@Query() query: AttendanceReportQueryDto) { return { data: await this.reporting.summary(query) }; }
  @Get('class-groups') async groups(@Query() query: AttendanceReportPageDto) { return { data: await this.reporting.groups(query) }; }
  @Get('trends') async trends(@Query() query: AttendanceTrendQueryDto) { return { data: await this.reporting.trends(query) }; }
}
@Controller('students/:id/attendance/history')
export class StudentAttendanceHistoryController {
  constructor(private readonly reporting: AttendanceReportingService) {}
  @Get() async history(@Param('id', new ParseUUIDPipe()) id: string, @Query() query: AttendanceReportPageDto) { return { data: await this.reporting.student(id, query) }; }
}
