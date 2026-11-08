import { MaterializeOccurrenceDto } from './materialize-occurrence.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateClassSessionDto } from './create-class-session.dto';
import { UpdateClassSessionDto } from './update-class-session.dto';
import { CancelClassSessionDto } from './cancel-class-session.dto';
import { RescheduleClassSessionDto } from './reschedule-class-session.dto';

describe('class session DTO validation', () => {
  it('accepts a complete one-time session and rejects malformed local date/time', async () => {
    const dto = plainToInstance(CreateClassSessionDto, {
      classGroupId: '11111111-1111-4111-8111-111111111111',
      instructorId: '22222222-2222-4222-8222-222222222222',
      sessionDate: '2030-03-04', startTime: '17:00', endTime: '18:00'
    });
    expect(await validate(dto)).toHaveLength(0);

    const invalid = plainToInstance(CreateClassSessionDto, {
      classGroupId: '11111111-1111-4111-8111-111111111111',
      instructorId: '22222222-2222-4222-8222-222222222222',
      sessionDate: 'not-a-date', startTime: '25:00', endTime: '18:00'
    });
    expect((await validate(invalid)).map((error) => error.property)).toEqual(expect.arrayContaining(['sessionDate', 'startTime']));
  });

  it('allows partial edits but validates supplied fields and DST resolution enums', async () => {
    expect(await validate(plainToInstance(UpdateClassSessionDto, { startTime: '17:30', ambiguousTimeResolution: 'LATER' }))).toHaveLength(0);
    const invalid = plainToInstance(UpdateClassSessionDto, { instructorId: 'bad-id', ambiguousTimeResolution: 'SOMEHOW' });
    expect((await validate(invalid)).map((error) => error.property)).toEqual(expect.arrayContaining(['instructorId', 'ambiguousTimeResolution']));
  });

  it('trims cancellation reasons and requires a non-empty value', async () => {
    const valid = plainToInstance(CancelClassSessionDto, { reason: '  Weather closure  ' });
    expect(valid.reason).toBe('Weather closure');
    expect(await validate(valid)).toHaveLength(0);
    expect((await validate(plainToInstance(CancelClassSessionDto, { reason: '   ' }))).map((error) => error.property)).toContain('reason');
  });

  it('requires replacement local date and times and validates the optional instructor', async () => {
    const valid = plainToInstance(RescheduleClassSessionDto, {
      sessionDate: '2030-03-06', startTime: '18:00', endTime: '19:00', instructorId: '22222222-2222-4222-8222-222222222222'
    });
    expect(await validate(valid)).toHaveLength(0);
    expect((await validate(plainToInstance(RescheduleClassSessionDto, { sessionDate: '2030-03-06', startTime: 'bad', endTime: '19:00' })))
      .map((error) => error.property)).toContain('startTime');
  });
  it('accepts only materialization identity expectations and validates all UUIDs', async () => {
    const body = { sourceOccurrenceDate: '2030-03-04', expectedScheduleVersionId: '11111111-1111-4111-8111-111111111111', expectedTimezoneVersionId: '22222222-2222-4222-8222-222222222222', expectedInstructorAssignmentId: '33333333-3333-4333-8333-333333333333' };
    expect(await validate(plainToInstance(MaterializeOccurrenceDto, body))).toHaveLength(0);
    expect((await validate(plainToInstance(MaterializeOccurrenceDto, { ...body, expectedTimezoneVersionId: 'invalid', sourceOccurrenceDate: 'not-a-date' }))).map((e) => e.property)).toEqual(expect.arrayContaining(['sourceOccurrenceDate', 'expectedTimezoneVersionId']));
    expect((await validate(plainToInstance(MaterializeOccurrenceDto, { ...body, organizationId: body.expectedScheduleVersionId }), { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property)).toContain('organizationId');
  });

});
