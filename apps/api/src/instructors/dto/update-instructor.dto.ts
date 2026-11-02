import { Transform } from 'class-transformer';
import { IsEnum, IsString, Validate, ValidateIf } from 'class-validator';
import { InstructorStatus } from '@prisma/client';
import { normalizeStudentEmail, normalizeStudentName, normalizeStudentPhone } from '@activityos/student-validation';
import { EmailAddressConstraint, PersonNameConstraint, PhoneNumberConstraint } from '../../common/validation/person-field.constraints';

export class UpdateInstructorDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Validate(PersonNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  firstName?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Validate(PersonNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  lastName?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Validate(EmailAddressConstraint)
  @Transform(({ value }) => normalizeStudentEmail(value))
  email?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Validate(PhoneNumberConstraint)
  @Transform(({ value }) => normalizeStudentPhone(value))
  phone?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(InstructorStatus)
  status?: InstructorStatus;
}
