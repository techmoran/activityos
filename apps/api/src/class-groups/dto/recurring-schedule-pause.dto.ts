import { IsOptional, Matches, ValidateIf } from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateRecurringSchedulePauseDto {
  @Matches(DATE_ONLY)
  startsOn!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(DATE_ONLY)
  endsBefore?: string;
}

export class ResumeRecurringSchedulePauseDto {
  @IsOptional()
  @Matches(DATE_ONLY)
  resumedOn?: string;
}
