import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsUUID, ValidateNested } from 'class-validator';
import { AttendanceStatus } from '@prisma/client';

const allowedStatuses = [null, AttendanceStatus.PRESENT, AttendanceStatus.ABSENT, AttendanceStatus.LATE, AttendanceStatus.EXCUSED] as const;

export class AttendanceStatusUpdateDto {
  @IsUUID()
  recordId!: string;

  @IsIn(allowedStatuses)
  status!: AttendanceStatus | null;
}

export class UpdateAttendanceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AttendanceStatusUpdateDto)
  updates!: AttendanceStatusUpdateDto[];
}
