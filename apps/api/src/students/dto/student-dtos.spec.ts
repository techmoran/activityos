import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateStudentDto } from './create-student.dto';
import { UpdateStudentDto } from './update-student.dto';

async function fieldErrors(dto: object) {
  const errors = await validate(dto);
  return Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]));
}

describe('student create and update DTO validation', () => {
  it.each(['Anjali', 'Mary Jane', 'Anne-Marie', "O'Connor", 'Élodie', '李小龍', 'A'.repeat(25)])('accepts valid name %s', async (name) => {
    const dto = plainToInstance(CreateStudentDto, { firstName: name, lastName: 'Patel' });
    await expect(fieldErrors(dto)).resolves.toEqual({});
  });

  it.each(['', '   ', '12345', '@Anjali', 'Anjali123', '**&^%&^%**', 'A'.repeat(26)])('rejects invalid name %s', async (name) => {
    const dto = plainToInstance(CreateStudentDto, { firstName: name, lastName: 'Patel' });
    await expect(fieldErrors(dto)).resolves.toHaveProperty('firstName');
  });

  it('returns field-specific errors for invalid first and last names', async () => {
    const dto = plainToInstance(CreateStudentDto, { firstName: '', lastName: '12345' });
    const errors = await fieldErrors(dto);
    expect(errors).toHaveProperty('firstName');
    expect(errors).toHaveProperty('lastName');
  });

  it('trims names and accepts a valid update with omitted optional fields', async () => {
    const dto = plainToInstance(UpdateStudentDto, { firstName: ' Anjali ', lastName: ' Patel ' });
    expect(dto.firstName).toBe('Anjali');
    expect(dto.lastName).toBe('Patel');
    await expect(fieldErrors(dto)).resolves.toEqual({});
  });

  it('accepts valid and empty optional email, and rejects malformed email', async () => {
    for (const email of ['anjali@example.com', '', '   ']) {
      const dto = plainToInstance(CreateStudentDto, { firstName: 'Anjali', lastName: 'Patel', email });
      await expect(fieldErrors(dto)).resolves.toEqual({});
    }
    for (const email of ['anjali@', '@example.com', 'anjali.example.com']) {
      const dto = plainToInstance(CreateStudentDto, { firstName: 'Anjali', lastName: 'Patel', email });
      await expect(fieldErrors(dto)).resolves.toHaveProperty('email');
    }
  });

  it('accepts international and formatted phones, normalizes them, and rejects invalid phone input', async () => {
    for (const [phone, normalized] of [
      ['+1 4255551234', '+14255551234'],
      ['+91 9876543210', '+919876543210'],
      ['425-555-1234', '4255551234'],
      ['(425) 555 1234', '4255551234'],
      ['', null],
      ['   ', null]
    ] as const) {
      const dto = plainToInstance(CreateStudentDto, { firstName: 'Anjali', lastName: 'Patel', phone });
      expect(dto.phone).toBe(normalized);
      await expect(fieldErrors(dto)).resolves.toEqual({});
    }
    for (const phone of ['abc1234567', '+1 425555123456789', '++14255551234', '1+4255551234']) {
      const dto = plainToInstance(UpdateStudentDto, { phone });
      await expect(fieldErrors(dto)).resolves.toHaveProperty('phone');
    }
  });
});
