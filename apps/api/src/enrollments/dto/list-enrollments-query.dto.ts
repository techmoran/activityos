import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ListEnrollmentsQueryDto {
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE', 'ALL']) status?: 'ACTIVE' | 'INACTIVE' | 'ALL';
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
