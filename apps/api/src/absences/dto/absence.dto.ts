import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export class RecordAbsenceDto {
  @IsOptional() @IsUUID() idempotencyKey?: string;
  @IsUUID() studentId!: string;
  @IsOptional() @IsUUID() sessionId?: string;
  @IsOptional() @IsUUID() classGroupId?: string;
  @IsOptional() @IsUUID() scheduleId?: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/^\d{4}-\d{2}-\d{2}$/) sourceOccurrenceDate?: string;
  @IsOptional() @IsUUID() expectedScheduleVersionId?: string;
  @IsOptional() @IsUUID() expectedTimezoneVersionId?: string;
  @IsOptional() @IsUUID() expectedInstructorAssignmentId?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) claimedNoticeAt?: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
}
export class ReviewAbsenceDto {
  @IsIn(['ACKNOWLEDGED','REJECTED']) decision!: 'ACKNOWLEDGED' | 'REJECTED';
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
  @ValidateIf((_object,value)=>value!==undefined) @IsBoolean() overrideNotice = false;
}
export class WithdrawAbsenceDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
}
export class ListAbsencesDto {
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsUUID() classGroupId?: string;
  @IsOptional() @IsIn(['RECORDED','ACKNOWLEDGED','REJECTED','WITHDRAWN']) state?: 'RECORDED'|'ACKNOWLEDGED'|'REJECTED'|'WITHDRAWN';
  @IsOptional() @IsIn(['PENDING_REVIEW','INELIGIBLE','ELIGIBLE_PENDING_ATTENDANCE','ELIGIBLE']) eligibility?: 'PENDING_REVIEW'|'INELIGIBLE'|'ELIGIBLE_PENDING_ATTENDANCE'|'ELIGIBLE';
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
  @Type(()=>Number) @IsInt() @Min(1) page=1;
  @Type(()=>Number) @IsIn([10,25,50]) pageSize=25;
}
export class CreateAbsencePolicyDto {
  @ValidateIf((_o,v)=>v!==undefined) @IsBoolean() creditsEnabled?: boolean;
  @ValidateIf((_o,v)=>v!==undefined) @IsInt() @IsIn([1]) creditQuantity?: number;
  @ValidateIf((_o,v)=>v!==undefined) @IsInt() @IsIn([30]) creditLifetimeDays?: number;
  @IsDateString({ strict:true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) effectiveFrom!: string;
  @Type(()=>Number) @IsInt() @Min(0) @Max(8760) minimumNoticeHours=24;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @ArrayUnique() @IsIn(['ABSENT','EXCUSED'],{each:true}) eligibleAbsenceStatuses: Array<'ABSENT'|'EXCUSED'>=['ABSENT','EXCUSED'];
}

export class PolicyPageDto {
 @Type(()=>Number) @IsInt() @Min(1) page=1;
 @Type(()=>Number) @IsIn([10,25,50]) pageSize=25;
}
