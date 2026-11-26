import { Equals, IsArray, IsBoolean, IsEmail, IsOptional, IsString, IsUUID, MaxLength, MinLength, Matches, ArrayMinSize, ArrayMaxSize, ArrayUnique, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class GuardianContactDto {
  @ValidateIf((_object, value) => value !== undefined) @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName?: string;
  @ValidateIf((_object, value) => value !== undefined) @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName?: string;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @Transform(trim) @Matches(/^\+?[\d(). -]{7,30}$/) phone?: string | null;
}

export class GuardianRelationshipDto extends GuardianContactDto {
  @IsOptional() @IsUUID() guardianId?: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) relationship!: string;
  @IsBoolean() primaryContact = false;
  @IsBoolean() loginEnabled = true;
}

export class GuardianPolicyDto {
  @IsString() @MaxLength(2000) url!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) version!: string;
}

export class InvitationTokenDto {
  @IsString() @Matches(/^[a-f0-9-]{36}\.[a-zA-Z0-9_-]{43}$/) token!: string;
}

export class AcceptGuardianInvitationDto extends InvitationTokenDto {
  @Equals(true) acceptedTerms!: true;
  @Equals(true) acceptedPrivacy!: true;
  @IsBoolean() acceptedOrganizationPolicy!: boolean;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsOptional() @Transform(trim) @Matches(/^\+?[\d(). -]{7,30}$/) phone?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsUUID(undefined, { each: true }) relationshipIds!: string[];
  @IsString() @MinLength(1) @MaxLength(80) termsVersion!: string;
  @IsString() @MinLength(1) @MaxLength(80) privacyVersion!: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) organizationPolicyVersion?: string | null;
}
