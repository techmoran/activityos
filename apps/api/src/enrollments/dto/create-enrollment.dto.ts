import { IsOptional, IsUUID } from 'class-validator';

export class CreateEnrollmentDto {
  @IsOptional() @IsUUID() sectionId?:string;
  @IsUUID('4') studentId!: string;
  @IsUUID('4') classGroupId!: string;
}
