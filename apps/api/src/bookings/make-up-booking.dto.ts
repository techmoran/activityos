import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength, IsDateString, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';

export class ConfirmMakeUpBookingDto {
  @IsUUID() studentId!: string;
  @IsUUID() creditId!: string;
  @IsUUID() destinationSessionId!: string;
  @IsUUID() idempotencyKey!: string;
}
export class EligibleMakeUpSessionsDto extends PaginationQueryDto {
  @IsOptional() @IsIn(['credit']) range?: 'credit';
  @IsUUID() studentId!: string;
  @IsUUID() creditId!: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
}
export class ListMakeUpBookingsDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsUUID() destinationSessionId?: string;
  @IsOptional() @IsUUID() classGroupId?: string;
  @IsOptional() @IsIn(['CONFIRMED','CANCELLED_RESTORED','CANCELLED_FORFEITED','PROVIDER_CANCELLED','SOURCE_INVALIDATED']) status?: string;
}

export class CancelMakeUpBookingDto {
  @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value)
  @IsString() @MinLength(1) @MaxLength(1000) cancellationReason!:string;
  @IsIn(['STUDENT_REQUEST','PROVIDER']) cancellationSource!:'STUDENT_REQUEST'|'PROVIDER';
  @IsUUID() idempotencyKey!:string;
}
