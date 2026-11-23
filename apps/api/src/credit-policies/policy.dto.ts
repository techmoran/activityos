import {AdminApprovalDto} from '../common/admin-approval';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
export class PolicyPreviewDto {
  @ValidateIf((_o,v)=>v!==undefined) @IsDateString({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) asOf?: string;
}
export class GroupPolicyTransitionDto extends AdminApprovalDto {
  @IsDateString({strict:true}) @Matches(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/) effectiveFrom!: string;
  @IsUUID() idempotencyKey!: string;
  // Explicit null means there has never been a group selection version.
  @ValidateIf((_o,v)=>v!==null) @IsUUID() expectedLatestVersionId!: string|null;
  @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
}
export class GroupPolicyOverrideDto extends GroupPolicyTransitionDto {
  @IsBoolean() creditsEnabled!: boolean;
  @Type(()=>Number) @IsInt() @Min(0) @Max(8760) minimumNoticeHours!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @ArrayUnique() @IsIn(['ABSENT','EXCUSED'],{each:true}) eligibleAbsenceStatuses!: Array<'ABSENT'|'EXCUSED'>;
  @IsInt() @IsIn([1]) creditQuantity!: number;
  @IsInt() @IsIn([30]) creditLifetimeDays!: number;
}

export class PolicyLocalInstantDto {
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) time!: string;
  @ValidateIf((_o,v)=>v!==undefined) @IsIn(['EARLIER','LATER']) resolution?: 'EARLIER'|'LATER';
}

export class OrganizationPolicyViewDto {
  @Type(()=>Number) @IsInt() @Min(1) historyPage=1;
  @Type(()=>Number) @IsInt() @Min(1) scheduledPage=1;
  @Type(()=>Number) @IsIn([10,25,50]) pageSize=25;
}
