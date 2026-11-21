import { IsOptional, IsUUID } from 'class-validator';

export class TransferEnrollmentDto {
 @IsOptional() @IsUUID() destinationSectionId?:string;
  @IsUUID('4') destinationClassGroupId!: string;
}
