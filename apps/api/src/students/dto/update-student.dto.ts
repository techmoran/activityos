import { Transform } from 'class-transformer';
import { IsEnum, IsString, Validate, ValidateIf } from 'class-validator';
import { StudentStatus } from '@prisma/client';
import { normalizeStudentEmail, normalizeStudentName, normalizeStudentPhone } from '@activityos/student-validation';
import { StudentEmailConstraint, StudentNameConstraint, StudentPhoneConstraint } from './student-field.constraints';

export class UpdateStudentDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Validate(StudentNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  firstName?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Validate(StudentNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  lastName?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Validate(StudentEmailConstraint)
  @Transform(({ value }) => normalizeStudentEmail(value))
  email?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Validate(StudentPhoneConstraint)
  @Transform(({ value }) => normalizeStudentPhone(value))
  phone?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(StudentStatus)
  status?: StudentStatus;
}
