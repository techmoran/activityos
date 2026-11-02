import { Transform } from 'class-transformer';
import { IsOptional, IsString, Validate } from 'class-validator';
import { normalizeStudentEmail, normalizeStudentName, normalizeStudentPhone } from '@activityos/student-validation';
import { EmailAddressConstraint, PersonNameConstraint, PhoneNumberConstraint } from '../../common/validation/person-field.constraints';

export class CreateInstructorDto {
  @IsString()
  @Validate(PersonNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  firstName!: string;

  @IsString()
  @Validate(PersonNameConstraint)
  @Transform(({ value }) => normalizeStudentName(value))
  lastName!: string;

  @IsOptional()
  @Validate(EmailAddressConstraint)
  @Transform(({ value }) => normalizeStudentEmail(value))
  email?: string | null;

  @IsOptional()
  @Validate(PhoneNumberConstraint)
  @Transform(({ value }) => normalizeStudentPhone(value))
  phone?: string | null;
}
