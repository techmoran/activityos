import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsInt, IsOptional, Matches, Max, Min, ValidateIf } from 'class-validator';
import { AmbiguousTimeResolution, RecurrenceFrequency, RecurrencePattern } from '@prisma/client';

export class CreateRecurringScheduleDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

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
  @IsEnum(AmbiguousTimeResolution)
  ambiguousTimeResolution?: AmbiguousTimeResolution;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  startTime!: string;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  endTime!: string;
}

export class UpdateRecurringScheduleDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  startTime?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  endTime?: string;
}
