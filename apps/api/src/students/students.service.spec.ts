import { StudentsService } from './students.service';

describe('StudentsService', () => {
  const organization = { getId: jest.fn().mockResolvedValue('org-1') };
  const prisma = {
    student: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn()
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn()
  };
  let service: StudentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$queryRaw.mockResolvedValue([{ id: 'student-1' }]);
    prisma.$transaction.mockImplementation((callback: (tx: typeof prisma) => unknown) => callback(prisma));
    service = new StudentsService(prisma as never, organization as never);
  });

  it('scopes the student list to the demo organization', async () => {
    prisma.student.findMany.mockResolvedValue([]);
    await expect(service.list()).resolves.toEqual({ data: [] });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: 'org-1' } }));
  });

  it('applies search terms and status while keeping the student list organization-scoped', async () => {
    prisma.student.findMany.mockResolvedValue([]);
    await service.list({ search: 'Maya Patel', status: 'ACTIVE' });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ organizationId: 'org-1', status: 'ACTIVE', AND: expect.any(Array) })
    }));
    const where = prisma.student.findMany.mock.calls[0][0].where;
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0].OR).toEqual(expect.arrayContaining([
      { firstName: { contains: 'Maya', mode: 'insensitive' } },
      { lastName: { contains: 'Maya', mode: 'insensitive' } },
      { email: { contains: 'Maya', mode: 'insensitive' } }
    ]));
  });

  it('creates a student in the server-selected organization and normalizes optional fields', async () => {
    const record = { id: 'student-1', firstName: 'Maya', lastName: 'Patel' };
    prisma.student.create.mockResolvedValue(record);
    await expect(service.create({ firstName: ' Maya ', lastName: ' Patel ', email: ' Maya@Example.Test ', phone: ' 555-0101 ' })).resolves.toEqual({ data: record });
    expect(prisma.student.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ organizationId: 'org-1', firstName: 'Maya', lastName: 'Patel', email: 'maya@example.test', phone: '5550101' })
    }));
  });

  it('updates only the selected organization student and preserves unprovided fields', async () => {
    const record = { id: 'student-1', firstName: 'Maya', lastName: 'Patel', email: null, status: 'INACTIVE' };
    prisma.student.findUnique.mockResolvedValue({ id: 'student-1' });
    prisma.student.update.mockResolvedValue(record);

    await expect(service.update('student-1', { firstName: ' Maya ', email: null, status: 'INACTIVE' })).resolves.toEqual({ data: record });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.student.findUnique).toHaveBeenCalledWith({
      where: { id_organizationId: { id: 'student-1', organizationId: 'org-1' } }, select: { id: true, status: true }
    });
    expect(prisma.student.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_organizationId: { id: 'student-1', organizationId: 'org-1' } },
      data: { firstName: 'Maya', email: null, status: 'INACTIVE' }
    }));
  });

  it('returns not found when the student is outside the selected organization', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    await expect(service.update('student-2', { firstName: 'New name' })).rejects.toMatchObject({ status: 404 });
    expect(prisma.student.update).not.toHaveBeenCalled();
  });

  it('rejects an empty update', async () => {
    prisma.student.findUnique.mockResolvedValue({ id: 'student-1' });
    await expect(service.update('student-1', {})).rejects.toMatchObject({ status: 400 });
    expect(prisma.student.update).not.toHaveBeenCalled();
  });
});
