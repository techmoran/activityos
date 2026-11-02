const validator = require('validator');

const STUDENT_NAME_PATTERN = /^\p{L}[\p{L}\p{M}]*(?:[ '\u002d\u2018\u2019][\p{L}\p{M}]+)*$/u;
const PHONE_PATTERN = /^\+?[0-9 ()-]+$/;

function normalizeStudentName(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim() : value;
}

function validateStudentName(value) {
  const name = normalizeStudentName(value);
  if (typeof name !== 'string' || name.length === 0) return 'This field is required.';
  if (Array.from(name).length > 25) return 'Must be 25 characters or fewer.';
  if (!STUDENT_NAME_PATTERN.test(name)) return 'Start with a letter; use letters, spaces, hyphens, or apostrophes only.';
  return '';
}

function normalizeStudentEmail(value) {
  if (typeof value !== 'string') return value;
  const email = value.trim();
  return email.length === 0 ? null : email;
}

function validateStudentEmail(value) {
  const email = normalizeStudentEmail(value);
  if (email === null || email === undefined) return '';
  if (typeof email !== 'string' || !validator.isEmail(email, { allow_display_name: false })) return 'Enter a valid email address.';
  return '';
}

function normalizeStudentPhone(value) {
  if (typeof value !== 'string') return value;
  const phone = value.trim();
  if (!phone) return null;
  return phone.replace(/[ ()-]/g, '');
}

function validateStudentPhone(value) {
  const phone = typeof value === 'string' ? value.trim() : value;
  if (phone === '' || phone === null || phone === undefined) return '';
  if (typeof phone !== 'string' || !PHONE_PATTERN.test(phone)) return 'Use digits with optional spaces, hyphens, parentheses, and a leading +.';
  const digitCount = phone.replace(/[^0-9]/g, '').length;
  if (digitCount < 1 || digitCount > 12) return 'Phone number must contain 1 to 12 digits.';
  return '';
}

function normalizeStudentInput(value) {
  return {
    ...value,
    firstName: normalizeStudentName(value.firstName),
    lastName: normalizeStudentName(value.lastName),
    email: normalizeStudentEmail(value.email),
    phone: normalizeStudentPhone(value.phone)
  };
}

function validateStudentInput(value) {
  const errors = {};
  for (const field of ['firstName', 'lastName', 'email', 'phone']) {
    const error = field === 'firstName' || field === 'lastName' ? validateStudentName(value[field])
      : field === 'email' ? validateStudentEmail(value[field]) : validateStudentPhone(value[field]);
    if (error) errors[field] = error;
  }
  return errors;
}

module.exports = { normalizeStudentName, validateStudentName, normalizeStudentEmail, validateStudentEmail, normalizeStudentPhone, validateStudentPhone, normalizeStudentInput, validateStudentInput };
