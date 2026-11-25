import { IsBoolean, IsInt, IsString, Min, Max, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsUUID, Matches, ValidateIf } from 'class-validator';
import { AmbiguousTimeResolutionDto } from './generate-class-sessions.dto';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class UpdateClassSessionDto {
  @IsOptional() @IsBoolean() acceptMakeUpBookings?:boolean;
  @IsOptional() @IsUUID() attendanceSectionId?:string|null;
  @IsOptional() @IsString() @MaxLength(200) location?:string;
  @IsOptional() @IsInt() @Min(1) @Max(10000) capacityLimit?:number|null;
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  sessionDate?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  endTime?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  instructorId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(AmbiguousTimeResolutionDto)
  ambiguousTimeResolution?: AmbiguousTimeResolutionDto;
}
