import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Matches, Min } from 'class-validator';

export class AttendanceReportQueryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate!: string;
  @IsOptional() @IsUUID() classGroupId?: string;
  @IsOptional() @IsUUID() instructorId?: string;
  @IsOptional() @IsUUID() studentId?: string;
}
export class AttendanceReportPageDto extends AttendanceReportQueryDto {
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsIn([10, 25, 50]) pageSize = 25;
}
export class AttendanceTrendQueryDto extends AttendanceReportQueryDto {
  @IsOptional() @IsIn(['week', 'month']) grouping: 'week' | 'month' = 'week';
}

export class AttendanceMatrixQueryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate!: string;
  @IsUUID() classGroupId!: string;
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsIn([10, 25, 50]) pageSize = 25;
}
