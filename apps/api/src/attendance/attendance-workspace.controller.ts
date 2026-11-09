import { Controller, Get, Query } from '@nestjs/common';
import { AttendanceWorkspaceService } from './attendance-workspace.service';
import { ListAttendanceWorkspaceDto } from './dto/list-attendance-workspace.dto';

@Controller('attendance/workspace')
export class AttendanceWorkspaceController {
  constructor(private readonly workspace: AttendanceWorkspaceService) {}
  @Get() async list(@Query() query: ListAttendanceWorkspaceDto) { return { data: await this.workspace.list(query) }; }
}
