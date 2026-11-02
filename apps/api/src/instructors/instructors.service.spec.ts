import { InstructorsService } from './instructors.service';

describe('InstructorsService', () => {
  const prisma = {
    instructor: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() }
  };
  const organization = { getId: jest.fn().mockResolvedValue('org-1') };
  const service = new InstructorsService(prisma as never, organization as never);

  beforeEach(() => jest.clearAllMocks());

  it('lists organization-scoped active instructors and applies filters', async () => {
    prisma.instructor.findMany.mockResolvedValue([]);
    await service.list({ search: 'Maya Patel', status: 'INACTIVE' });
    const query = prisma.instructor.findMany.mock.calls[0][0];
    expect(query.where).toEqual(expect.objectContaining({ organizationId: 'org-1', status: 'INACTIVE', AND: expect.any(Array) }));
  });

  it('creates instructors in the selected organization and normalizes contact fields', async () => {
    prisma.instructor.create.mockResolvedValue({ id: 'instructor-1' });
    await service.create({ firstName: ' Maya ', lastName: 'Patel', email: ' Maya@Example.com ', phone: '+1 (425) 555-1212' });
    expect(prisma.instructor.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      organizationId: 'org-1', firstName: 'Maya', email: 'maya@example.com', phone: '+14255551212'
    }) }));
  });

  it('scopes instructor updates and supports status changes', async () => {
    prisma.instructor.findFirst.mockResolvedValue({ id: 'instructor-1' });
    prisma.instructor.update.mockResolvedValue({ id: 'instructor-1', status: 'INACTIVE' });
    await service.update('instructor-1', { status: 'INACTIVE' });
    expect(prisma.instructor.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'instructor-1', organizationId: 'org-1' } }));
    expect(prisma.instructor.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_organizationId: { id: 'instructor-1', organizationId: 'org-1' } }, data: { status: 'INACTIVE' }
    }));
  });

  it('returns not found for an instructor outside the organization', async () => {
    prisma.instructor.findFirst.mockResolvedValue(null);
    await expect(service.update('instructor-2', { firstName: 'Ari' })).rejects.toMatchObject({ status: 404 });
    expect(prisma.instructor.update).not.toHaveBeenCalled();
  });
});
