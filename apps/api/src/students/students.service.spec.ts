import { StudentsService } from './students.service';

describe('StudentsService', () => {
  const organization = { getId: jest.fn().mockResolvedValue('org-1') };
  const prisma = {
    student: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn()
    }
  };
  let service: StudentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new StudentsService(prisma as never, organization as never);
  });

  it('scopes the student list to the demo organization', async () => {
    prisma.student.findMany.mockResolvedValue([]);
    await expect(service.list()).resolves.toEqual({ data: [] });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: 'org-1' } }));
  });

  it('creates a student in the server-selected organization and normalizes optional fields', async () => {
    const record = { id: 'student-1', firstName: 'Maya', lastName: 'Patel' };
    prisma.student.create.mockResolvedValue(record);
    await expect(service.create({ firstName: ' Maya ', lastName: ' Patel ', email: ' Maya@Example.Test ', phone: ' 555-0101 ' })).resolves.toEqual({ data: record });
    expect(prisma.student.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ organizationId: 'org-1', firstName: 'Maya', lastName: 'Patel', email: 'maya@example.test', phone: '555-0101' })
    }));
  });
});
