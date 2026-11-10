import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

import { PaginationQueryDto } from '../common/dto/pagination-query.dto';

export class CreditListDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() studentId?: string;
}
export class RevokeCreditDto {
  @IsUUID() idempotencyKey!: string;
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
}

export class IssueCreditDto {
  @IsUUID() idempotencyKey!: string;
}
export class ApproveLegacyCreditPolicyDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(1000) reason!: string;
}
