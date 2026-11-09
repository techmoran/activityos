import { StudentsService } from './students.service';

describe('StudentsService', () => {
  const organization = { getId: jest.fn().mockResolvedValue('org-1') };
  const prisma = {
    student: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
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
    prisma.student.count.mockResolvedValue(0);
    service = new StudentsService(prisma as never, organization as never);
  });

  it('scopes the student list to the demo organization', async () => {
    prisma.student.findMany.mockResolvedValue([]);
    await expect(service.list()).resolves.toEqual({ data: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } });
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

  it('uses the default first page of 25 with deterministic student sorting and metadata', async () => {
    prisma.student.findMany.mockResolvedValue([{ id: 'student-1' }]);
    prisma.student.count.mockResolvedValue(31);
    await expect(service.list()).resolves.toEqual({ data: [{ id: 'student-1' }], pagination: { page: 1, pageSize: 25, totalRecords: 31, totalPages: 2 } });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 25, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }] }));
    expect(prisma.student.count).toHaveBeenCalledWith({ where: { organizationId: 'org-1' } });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  });

  it('applies search and filters before selecting the requested page', async () => {
    prisma.student.findMany.mockResolvedValue([]);
    prisma.student.count.mockResolvedValue(42);
    const result = await service.list({ page: 3, pageSize: 10, search: 'Maya Patel', status: 'ACTIVE', sortBy: 'firstName', sortOrder: 'desc' });
    expect(result.pagination).toEqual({ page: 3, pageSize: 10, totalRecords: 42, totalPages: 5 });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 20, take: 10, orderBy: [{ firstName: 'desc' }, { lastName: 'asc' }, { id: 'asc' }] }));
    expect(prisma.student.count.mock.calls.at(-1)?.[0].where).toEqual(expect.objectContaining({ organizationId: 'org-1', status: 'ACTIVE', AND: expect.any(Array) }));
  });

  it('provides a bounded, organization-scoped student lookup', async () => {
    prisma.student.findMany.mockResolvedValue([]);
    prisma.student.count.mockResolvedValue(0);
    await service.lookup({ page: 2, pageSize: 25, status: 'ACTIVE', search: 'Zara' });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1', status: 'ACTIVE', AND: expect.any(Array) }), skip: 25, take: 25 }));
  });

  it('includes both student statuses when lookup status is omitted without losing tenant scope', async () => {
    const students = [{ id: 'active', status: 'ACTIVE' }, { id: 'historical', status: 'INACTIVE' }];
    prisma.student.findMany.mockResolvedValue(students);
    prisma.student.count.mockResolvedValue(2);
    await expect(service.lookup()).resolves.toEqual({ data: students, pagination: { page: 1, pageSize: 25, totalRecords: 2, totalPages: 1 } });
    expect(prisma.student.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: 'org-1' }, take: 25 }));
    expect(prisma.student.count).toHaveBeenCalledWith({ where: { organizationId: 'org-1' } });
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
