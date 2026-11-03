import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';
import { AmbiguousTimeResolution, RecurrenceFrequency, RecurrencePattern } from '@prisma/client';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ONLY = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CreateRecurringScheduleVersionDto {
  @Matches(DATE_ONLY)
  effectiveFrom!: string;

  @IsOptional()
  @Matches(DATE_ONLY)
  effectiveTo?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(DATE_ONLY)
  anchorLocalDate?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  confirmAnchor?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  resetAnchor?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(52)
  intervalWeeks?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  intervalMonths?: number;

  @IsOptional()
  @IsEnum(RecurrenceFrequency)
  frequency?: RecurrenceFrequency;

  @IsOptional()
  @IsEnum(RecurrencePattern)
  pattern?: RecurrencePattern;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dayOfMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  ordinal?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(7)
  weekday?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays!: number[];

  @Matches(TIME_ONLY)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  startTime!: string;

  @Matches(TIME_ONLY)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  endTime!: string;

  @IsOptional()
  @IsEnum(AmbiguousTimeResolution)
  ambiguousTimeResolution?: AmbiguousTimeResolution;
}

export class CalculateOccurrencesQueryDto {
  @IsString()
  @Matches(DATE_ONLY)
  fromDate!: string;

  @IsString()
  @Matches(DATE_ONLY)
  toDate!: string;
}
