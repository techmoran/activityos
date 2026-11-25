import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { CreateClassSessionDto } from '../../class-sessions/dto/create-class-session.dto';
export class ManagedRecurringDto extends CreateClassSessionDto {
 @IsUUID() idempotencyKey!:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsInt({each:true}) @Min(1,{each:true}) @Max(7,{each:true}) weekdays!:number[];
 @IsInt() @Min(1) @Max(52) intervalWeeks!:number;
 @IsIn(['DATE','COUNT','NEVER']) endType!:'DATE'|'COUNT'|'NEVER';
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?:string;
 @IsOptional() @IsInt() @Min(1) @Max(104) occurrenceCount?:number;
}
export class ChangeRecurringFutureDto extends ManagedRecurringDto {
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?:string;
}
export class CancelRecurringFutureDto {
 @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate!:string;
 @IsString() @MaxLength(500) reason!:string;
}
