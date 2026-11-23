import {AdminApprovalDto} from '../common/admin-approval';
import { ArrayMaxSize, ArrayUnique, IsArray, IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
export class SectionQuery extends PaginationQueryDto {
 @IsOptional() @IsString() @MaxLength(100) search?:string;
 @IsOptional() @IsString() status?:string;
 @IsOptional() @IsUUID() id?:string;
 @IsOptional() @IsDateString({strict:true}) asOf?:string;
}
export class CreateSectionDto { @IsString() @MinLength(1) @MaxLength(100) name!:string; }
export class ParticipationPlanDto extends AdminApprovalDto {
 @IsUUID() idempotencyKey!:string;
 @IsOptional() @IsUUID() expectedLatestPlanId?:string|null;
 @IsDateString({strict:true}) effectiveFrom!:string;
 @IsIn(['ALL_GROUP_SESSIONS','SECTION_BOUND']) mode!:string;
 @IsArray() @ArrayUnique() @ArrayMaxSize(25) @IsUUID('all',{each:true}) sectionIds!:string[];
 @IsString() @MinLength(1) @MaxLength(1000) reason!:string;
}
export class ScheduleSectionDto { @IsUUID() sectionId!:string; }
