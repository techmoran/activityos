import { IsUUID } from 'class-validator';

export class TransferEnrollmentDto {
  @IsUUID('4') destinationClassGroupId!: string;
}
