import { IsBoolean, IsInt, IsString, Min, Max, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ValidateIf, IsEnum, IsOptional, IsUUID, Matches } from 'class-validator';
import { AmbiguousTimeResolutionDto } from './generate-class-sessions.dto';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class CreateClassSessionDto {
  @IsOptional() @IsBoolean() acceptMakeUpBookings?:boolean;
  @IsOptional() @IsUUID() attendanceSectionId?:string|null;
  @IsOptional() @IsString() @MaxLength(200) location?:string;
  @IsOptional() @IsInt() @Min(1) @Max(10000) capacityLimit?:number|null;
  @IsUUID()
  classGroupId!: string;

  @IsUUID()
  instructorId!: string;

  @Transform(trim)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  sessionDate!: string;

  @Transform(trim)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime!: string;

  @Transform(trim)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  endTime!: string;

  @IsOptional()
  @IsEnum(AmbiguousTimeResolutionDto)
  ambiguousTimeResolution?: AmbiguousTimeResolutionDto;
}
