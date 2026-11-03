import { Transform } from 'class-transformer';
import { IsUUID, Matches } from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateInstructorAssignmentDto {
  @IsUUID()
  instructorId!: string;

  @Matches(DATE_ONLY)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  effectiveFrom!: string;
}
