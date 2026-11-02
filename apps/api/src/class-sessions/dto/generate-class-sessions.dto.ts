import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';

export enum AmbiguousTimeResolutionDto {
  EARLIER = 'EARLIER',
  LATER = 'LATER'
}

export class GenerateClassSessionsDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fromDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  toDate!: string;

  @IsOptional()
  @IsEnum(AmbiguousTimeResolutionDto)
  ambiguousTimeResolution?: AmbiguousTimeResolutionDto;
}
