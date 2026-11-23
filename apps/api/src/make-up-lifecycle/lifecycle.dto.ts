import {AdminApprovalDto} from '../common/admin-approval';
import { IsDateString, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
export class LifecycleQuery extends PaginationQueryDto {
 @IsOptional() @IsUUID() absenceId?:string;
 @IsOptional() @IsUUID() studentId?:string;
 @IsOptional() @IsUUID() classGroupId?:string;
 @IsOptional() @IsUUID() instructorId?:string;
 @IsOptional() @IsIn(['AVAILABLE','BOOKED','INELIGIBLE','HOLD','INVALIDATED','REVIEW']) status?:string;
}
export class NoticePolicyQuery {
 @IsOptional() @IsUUID() policyVersionId?:string;
 @IsOptional() @IsUUID() classGroupPolicyVersionId?:string;
}
export class NoticePolicyDto extends AdminApprovalDto {
 @IsOptional() @IsUUID() policyVersionId?:string;
 @IsOptional() @IsUUID() classGroupPolicyVersionId?:string;
 @IsOptional() @IsUUID() idempotencyKey?:string;
 @IsBoolean() enabled!:boolean;
 @IsBoolean() advanceAllowed=true;
 @IsBoolean() sameInstructor=false;
 @IsIn(['NONE','SAME']) levelMode='NONE';
 @IsInt() @Min(0) @Max(8760) cancellationNoticeHours=24;
}
export class ResolveReviewDto {
 @IsUUID() idempotencyKey!:string;
 @IsInt() @Min(1) expectedRevision!:number;
 @IsIn(['HONOR_USAGE','CONFIRM_INVALIDATION','REAFFIRM_SOURCE']) resolution!:string;
 @IsString() @MinLength(1) @MaxLength(1000) reason!:string;
}

export class LevelDto { @IsString() @MinLength(1) @MaxLength(100) name!:string; }
export class LevelAssignmentDto {
 @IsUUID() classGroupId!:string;
 @IsUUID() levelId!:string;
 @IsDateString({strict:true}) effectiveFrom!:string;
 @IsOptional() @IsDateString({strict:true}) effectiveTo?:string;
}
