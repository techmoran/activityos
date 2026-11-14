import { GoneException } from '@nestjs/common';
import { ClassSessionsService } from './class-sessions.service';

describe('Legacy generation service containment', () => {
  it('rejects before accessing any dependency, including organization and mirror services', async () => {
    const service = Object.create(ClassSessionsService.prototype) as ClassSessionsService;
    for (const dependency of ['prisma', 'demoOrganization', 'instructorAssignments', 'occurrenceResolver']) {
      Object.defineProperty(service, dependency, { get() { throw Error(`Unexpected ${dependency} access`); } });
    }
    await expect(service.generateFromSchedule('group', 'schedule', { fromDate: '2035-01-01', toDate: '2035-01-31' })).rejects.toMatchObject({
      response: { reasonCode: 'LEGACY_SESSION_GENERATION_DISABLED' }
    });
    try { await service.generateFromSchedule('group', 'schedule', { fromDate: '2035-01-01', toDate: '2035-01-31' }); }
    catch (error) { expect(error).toBeInstanceOf(GoneException); expect((error as GoneException).getStatus()).toBe(410); }
  });
});
