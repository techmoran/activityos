import { IsOptional, IsUUID, Matches } from 'class-validator';

export class MaterializeOccurrenceDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  sourceOccurrenceDate!: string;

  @IsUUID()
  expectedScheduleVersionId!: string;

  @IsUUID()
  expectedTimezoneVersionId!: string;

  @IsOptional() @IsUUID()
  expectedInstructorAssignmentId?: string | null;
}
