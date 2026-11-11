import { Transform } from 'class-transformer';
import { ValidateIf, IsUUID, IsString, MaxLength, MinLength } from 'class-validator';

export class CancelClassSessionDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;

  @ValidateIf((_object,value)=>value!==undefined) @IsUUID() idempotencyKey?:string;
}
