import { GuardianRelationshipDto } from '../../families/guardian.dto';
import { ArrayMaxSize, IsArray, IsOptional, IsString, Validate, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { normalizeStudentEmail, normalizeStudentName, normalizeStudentPhone } from '@activityos/student-validation';
import { EmailAddressConstraint, PersonNameConstraint, PhoneNumberConstraint } from '../../common/validation/person-field.constraints';

export class CreateStudentDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => GuardianRelationshipDto)
  guardians?: GuardianRelationshipDto[];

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
