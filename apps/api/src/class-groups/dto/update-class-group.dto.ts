import { Transform } from 'class-transformer';
import { ClassGroupStatus } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateIf } from 'class-validator';

export class UpdateClassGroupDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(120)
  @Matches(/\S/, { message: 'name must not be blank' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  name?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  instructorId?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(2000)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  capacity?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(ClassGroupStatus)
  status?: ClassGroupStatus;
}
