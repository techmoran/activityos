import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateStudentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @Matches(/\S/, { message: 'firstName must contain a non-whitespace character' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  firstName!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @Matches(/\S/, { message: 'lastName must contain a non-whitespace character' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  lastName!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  phone?: string;
}
