import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min, ValidateIf } from 'class-validator';

export class CreateRecurringScheduleDto {
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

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
