import { Transform } from 'class-transformer';
import { ClassGroupStatus } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, Validate } from 'class-validator';
import { EmailAddressConstraint, PersonNameConstraint, PhoneNumberConstraint } from '../../common/validation/person-field.constraints';

export class CreateClassGroupDto {
  @IsString()
  @MaxLength(120)
  @Matches(/\S/, { message: 'name must not be blank' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  name!: string;

  @IsUUID()
  instructorId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsEnum(ClassGroupStatus)
  status?: ClassGroupStatus;
}
