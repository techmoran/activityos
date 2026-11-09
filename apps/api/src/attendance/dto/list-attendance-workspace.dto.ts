import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Matches, Min } from 'class-validator';

export class ListAttendanceWorkspaceDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
  @IsOptional() @IsUUID() classGroupId?: string;
  @IsOptional() @IsIn(['ALL', 'NOT_STARTED', 'DRAFT', 'SUBMITTED']) attendanceState: 'ALL' | 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' = 'ALL';
  @IsOptional() @IsIn(['ALL', 'PERSISTED', 'PROJECTED']) entryType: 'ALL' | 'PERSISTED' | 'PROJECTED' = 'ALL';
  @IsOptional() @IsIn(['ALL', 'SCHEDULED', 'COMPLETED', 'CANCELLED']) scheduleStatus: 'ALL' | 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' = 'ALL';
  @IsOptional() @IsIn(['ALL', 'NEEDS_ATTENTION']) attention: 'ALL' | 'NEEDS_ATTENTION' = 'ALL';
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsIn([10, 25, 50]) pageSize = 25;
}
