import { ValidatorConstraint, ValidatorConstraintInterface, Validate } from 'class-validator';
import { IsString, MaxLength } from 'class-validator';

@ValidatorConstraint({ name: 'ianaTimezone', async: false })
class IanaTimezoneConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string' || value.length === 0) return false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; }
    catch { return false; }
  }
  defaultMessage(): string { return 'timezone must be a valid IANA timezone identifier'; }
}

export class UpdateTimezoneDto {
  @IsString()
  @MaxLength(64)
  @Validate(IanaTimezoneConstraint)
  timezone!: string;
}
