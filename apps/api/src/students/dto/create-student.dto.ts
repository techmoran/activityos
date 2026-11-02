import { IsOptional, IsString, Validate } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeStudentEmail, normalizeStudentName, normalizeStudentPhone } from '@activityos/student-validation';
import { StudentEmailConstraint, StudentNameConstraint, StudentPhoneConstraint } from './student-field.constraints';

export class CreateStudentDto {
  @IsString()
  @Validate(StudentNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  firstName!: string;

  @IsString()
  @Validate(StudentNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  lastName!: string;

  @IsOptional()
  @Validate(StudentEmailConstraint)
  @Transform(({ value }) => normalizeStudentEmail(value))
  email?: string | null;

  @IsOptional()
  @Validate(StudentPhoneConstraint)
  @Transform(({ value }) => normalizeStudentPhone(value))
  phone?: string | null;
}
