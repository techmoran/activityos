import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ListInstructorsQueryDto extends PaginationQueryDto {
  /** Optional exact identity lookup; retains tenant and status scoping. */
  @IsOptional() @IsUUID() id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  search?: string;

  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'ALL'])
  status?: 'ACTIVE' | 'INACTIVE' | 'ALL';

  @IsOptional()
  @IsIn(['lastName', 'firstName', 'createdAt'])
  sortBy: 'lastName' | 'firstName' | 'createdAt' = 'lastName';
}
