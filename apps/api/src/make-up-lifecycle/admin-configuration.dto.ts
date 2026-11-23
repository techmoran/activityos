import {IsUUID,IsBoolean,IsOptional} from 'class-validator';
import {AdminApprovalDto} from '../common/admin-approval';
import {PaginationQueryDto} from '../common/dto/pagination-query.dto';
export class CompatibilityDto extends AdminApprovalDto {
 @IsUUID() sourceClassGroupId!:string;
 @IsUUID() destinationClassGroupId!:string;
 @IsBoolean() enabled=true;
 @IsUUID() idempotencyKey!:string;
}
export class AdminHistoryQuery extends PaginationQueryDto { @IsOptional() @IsUUID() classGroupId?:string; }
