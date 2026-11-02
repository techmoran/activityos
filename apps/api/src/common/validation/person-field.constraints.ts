import { Injectable } from '@nestjs/common';
import { ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { validateStudentEmail, validateStudentName, validateStudentPhone } from '@activityos/student-validation';

@ValidatorConstraint({ name: 'personName', async: false })
@Injectable()
export class PersonNameConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean { return validateStudentName(value) === ''; }
  defaultMessage(): string { return 'Must start with a letter, use only letters, spaces, hyphens, or apostrophes, and be at most 25 characters.'; }
}

@ValidatorConstraint({ name: 'emailAddress', async: false })
@Injectable()
export class EmailAddressConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean { return validateStudentEmail(value) === ''; }
  defaultMessage(): string { return 'Must be a valid email address.'; }
}

@ValidatorConstraint({ name: 'phoneNumber', async: false })
@Injectable()
export class PhoneNumberConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean { return validateStudentPhone(value) === ''; }
  defaultMessage(): string { return 'Must contain 1 to 12 digits and only allowed phone formatting characters.'; }
}
