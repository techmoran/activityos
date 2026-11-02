import { Injectable } from '@nestjs/common';
import { ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { validateStudentEmail, validateStudentName, validateStudentPhone } from '@activityos/student-validation';

@ValidatorConstraint({ name: 'studentName', async: false })
@Injectable()
export class StudentNameConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean { return validateStudentName(value) === ''; }
  defaultMessage(): string { return 'Must start with a letter, use only letters, spaces, hyphens, or apostrophes, and be at most 25 characters.'; }
}

@ValidatorConstraint({ name: 'studentEmail', async: false })
@Injectable()
export class StudentEmailConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean { return validateStudentEmail(value) === ''; }
  defaultMessage(): string { return 'Must be a valid email address.'; }
}

@ValidatorConstraint({ name: 'studentPhone', async: false })
@Injectable()
export class StudentPhoneConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean { return validateStudentPhone(value) === ''; }
  defaultMessage(): string { return 'Must contain 1 to 12 digits and only allowed phone formatting characters.'; }
}
