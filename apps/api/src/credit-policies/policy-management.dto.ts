import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { AdminApprovalDto } from '../common/admin-approval';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
export class PolicyTargetDto {
 @IsUUID() classGroupId!:string;
 @ValidateIf((_o,v)=>v!==null) @IsUUID() expectedLatestVersionId!:string|null;
}
export class CreateManagedPolicyDto extends AdminApprovalDto {
 @IsUUID() idempotencyKey!:string;
 @IsIn(['ORGANIZATION','GROUPS']) scope!: 'ORGANIZATION'|'GROUPS';
 @IsArray() @ArrayMaxSize(50) @ValidateNested({each:true}) @Type(()=>PolicyTargetDto) targets:PolicyTargetDto[]=[];
 @ValidateIf((_o,v)=>v!==null) @IsUUID() expectedOrganizationVersionId:string|null=null;
 @IsDateString({strict:true}) @Matches(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/) effectiveFrom!:string;
 @IsInt() @Min(0) @Max(8760) minimumNoticeHours!:number;
 @IsBoolean() creditsEnabled=false;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @ArrayUnique() @IsIn(['ABSENT','EXCUSED'],{each:true}) eligibleAbsenceStatuses:Array<'ABSENT'|'EXCUSED'>=['ABSENT','EXCUSED'];
 @IsInt() @IsIn([1]) creditQuantity=1;
 @IsInt() @IsIn([30]) creditLifetimeDays=30;
 @IsBoolean() noticeEnabled=false;
 @IsBoolean() advanceAllowed=true;
 @IsBoolean() sameInstructor=false;
 @IsIn(['NONE','SAME']) levelMode:'NONE'|'SAME'='NONE';
 @IsInt() @Min(0) @Max(8760) cancellationNoticeHours=24;
 @IsString() @MinLength(1) @MaxLength(1000) reason!:string;
}
export class ManagedPolicyQuery extends PaginationQueryDto { @IsIn(['active','history']) view:'active'|'history'='active'; }

export class PolicyGroupLookupQuery extends PaginationQueryDto {
 @IsOptional() @IsUUID() id?:string;
 @IsString() @MaxLength(120) search='';
 @IsIn(['ACTIVE','INACTIVE','ALL']) status:'ACTIVE'|'INACTIVE'|'ALL'='ALL';
}

export class EditManagedPolicyDto extends CreateManagedPolicyDto {
 @IsString() @Matches(/^[a-f0-9]{32}$/) expectedRevision!:string;
}
export class CancelManagedPolicyDto extends AdminApprovalDto {
 @IsUUID() idempotencyKey!:string;
 @IsIn(['ORGANIZATION','CLASS_GROUP']) scope!:'ORGANIZATION'|'CLASS_GROUP';
 @IsString() @Matches(/^[a-f0-9]{32}$/) expectedRevision!:string;
 @IsBoolean() confirmed!:boolean;
 @IsString() @MinLength(1) @MaxLength(1000) reason!:string;
}
