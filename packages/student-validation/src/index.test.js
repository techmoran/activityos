import { describe, expect, it } from 'vitest';
import {
  normalizeStudentInput,
  validateStudentEmail,
  validateStudentName,
  validateStudentPhone
} from './index.js';

describe('student name validation', () => {
  it.each(['Anjali', 'Rishi', 'Mary Jane', 'Anne-Marie', "O'Connor", 'O’Connor', 'O‘Connor', 'Élodie', '李小龍', 'A'.repeat(25)])('accepts %s', (name) => {
    expect(validateStudentName(name)).toBe('');
  });

  it.each(['', '   ', '12345', '@Anjali', 'Anjali123', '**&^%&^%**', 'A'.repeat(26), '-Anjali', "O''Connor"])('rejects %s', (name) => {
    expect(validateStudentName(name)).not.toBe('');
  });

  it('trims and normalizes a name before validation', () => {
    expect(validateStudentName('  Anjali  ')).toBe('');
    expect(normalizeStudentInput({ firstName: ' Anjali ', lastName: ' Patel ', email: '', phone: '' })).toEqual({
      firstName: 'Anjali', lastName: 'Patel', email: null, phone: null
    });
  });
});

describe('student email validation', () => {
  it('accepts a valid email and an optional empty value', () => {
    expect(validateStudentEmail('anjali@example.com')).toBe('');
    expect(validateStudentEmail('  ')).toBe('');
  });

  it.each(['anjali@', '@example.com', 'anjali.example.com'])('rejects %s', (email) => {
    expect(validateStudentEmail(email)).not.toBe('');
  });
});

describe('student phone validation', () => {
  it.each(['+1 4255551234', '+91 9876543210', '425-555-1234', '(425) 555 1234'])('accepts %s', (phone) => {
    expect(validateStudentPhone(phone)).toBe('');
  });

  it('accepts an optional empty phone', () => {
    expect(validateStudentPhone('')).toBe('');
    expect(validateStudentPhone(null)).toBe('');
  });

  it.each(['abc1234567', '+1 425555123456789', '++14255551234', '1+4255551234', '() --'])('rejects %s', (phone) => {
    expect(validateStudentPhone(phone)).not.toBe('');
  });

  it('normalizes phone formatting without truncating digits', () => {
    expect(normalizeStudentInput({ firstName: 'A', lastName: 'B', phone: '+1 (425) 555-1234' }).phone).toBe('+14255551234');
  });
});
