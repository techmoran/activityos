import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsUUID, IsOptional, IsInt, Min, Matches, ValidateNested } from 'class-validator';
import { AttendanceStatus } from '@prisma/client';

const allowedStatuses = [null, AttendanceStatus.PRESENT, AttendanceStatus.ABSENT, AttendanceStatus.LATE, AttendanceStatus.EXCUSED] as const;

export class AttendanceStatusUpdateDto {
  @IsUUID()
  recordId!: string;

  @IsIn(allowedStatuses)
  status!: AttendanceStatus | null;
}

export class AttendanceVersionDto {
  @IsOptional()
  @Matches(/^[a-f0-9]{64}$/)
  rosterVersion?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  expectedRevision?: number;
}

export class UpdateAttendanceDto extends AttendanceVersionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AttendanceStatusUpdateDto)
  updates!: AttendanceStatusUpdateDto[];
}
