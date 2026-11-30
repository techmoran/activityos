import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export const frequencies = [1, 3, 6, 12];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export class HolidayYearDto {
  @Type(() => Number) @IsInt() @Min(1986) @Max(2199) year!: number;
}
export class ClosureDto {
  @IsString() @Length(1, 120) name!: string;
  @Matches(datePattern) startsOn!: string;
  @Matches(datePattern) endsOn!: string;
  @IsBoolean() enabled!: boolean;
}
export class SettingsDto {
  @IsIn(frequencies) frequency!: number;
  @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsInt() @Min(0) @Max(60) leadDays!: number;
  @IsInt() @Min(0) @Max(365) dueDays!: number;
  @IsInt() @Min(0) @Max(10000) siblingBasisPoints!: number;
  @IsIn(['ADDITIONAL', 'ALL']) siblingPolicy!: string;
  @IsString() @MaxLength(180) zelleRecipient!: string;
  @IsString() @MaxLength(500) zelleMemo!: string;
  @IsBoolean() automatic!: boolean;
}
export class PriceDto {
  @Matches(datePattern) effectiveFrom!: string;
  @IsOptional() @IsIn(frequencies) frequency?: number | null;
  @IsIn(['FIXED', 'PER_CLASS']) mode!: string;
  @IsInt() @Min(0) @Max(100000000) amount!: number;
}
export class RateAdjustmentDto {
  @IsUUID() enrollmentId!: string;
  @Matches(datePattern) effectiveFrom!: string;
  @IsInt() @Min(-100000000) @Max(100000000) amount!: number;
  @IsString() @Length(1, 500) reason!: string;
}
export class DateDto {
  @Matches(datePattern) date!: string;
}
export class RunDto extends DateDto {
  @IsOptional() @IsUUID() accountId?: string;
}
export class BillingAccountDto {
  @IsString() @Length(1, 120) name!: string;
  @IsUUID() responsibleId!: string;
  @IsArray() @ArrayUnique() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all', {each: true}) studentIds!: string[];
  @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all', {each: true}) viewerIds!: string[];
}
export class ManualLineDto {
  @IsIn(['DISCOUNT', 'ADJUSTMENT', 'ONE_TIME', 'CREDIT']) type!: string;
  @IsString() @Length(1, 500) reason!: string;
  @IsInt() @Min(-100000000) @Max(100000000) amount!: number;
  @IsOptional() @IsUUID() studentId?: string;
}
export class InvoiceEditDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({each: true}) @Type(() => ManualLineDto) lines!: ManualLineDto[];
  @IsOptional() @Matches(datePattern) dueDate?: string;
  @IsOptional() @IsBoolean() reviewedMidPeriod?: boolean;
}
export class ManualInvoiceDto extends InvoiceEditDto {
  @IsUUID() accountId!: string;
  @IsUUID() commandId!: string;
}
export class ReasonDto {
  @IsString() @Length(1, 500) reason!: string;
}
export class AllocationDto {
  @IsUUID() invoiceId!: string;
  @IsInt() @Min(1) @Max(100000000) amount!: number;
}
export class AllocationsDto {
  @IsArray() @ArrayMaxSize(100) @ArrayUnique((item: AllocationDto) => item?.invoiceId)
  @ValidateNested({each: true}) @Type(() => AllocationDto) allocations!: AllocationDto[];
}
export class PaymentDto extends AllocationsDto {
  @IsUUID() accountId!: string;
  @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsInt() @Min(1) @Max(100000000) amount!: number;
  @Matches(datePattern) paidOn!: string;
  @IsIn(['ZELLE']) method!: string;
  @IsString() @Length(1, 180) reference!: string;
  @IsString() @MaxLength(500) notes!: string;
}
export class OverviewDto {
  @IsOptional() @Matches(datePattern) from?: string;
  @IsOptional() @Matches(datePattern) to?: string;
}

export class CreditNoteDto extends ReasonDto {
  @IsUUID() commandId!: string;
  @IsInt() @Min(1) @Max(100000000) amount!: number;
}
