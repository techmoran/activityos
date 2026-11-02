import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Dashboard and student API (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let createdStudentId: string | undefined;

  beforeAll(async () => {
    process.env.DEMO_ORGANIZATION_SLUG = 'demo-dance-academy';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const organization = await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-dance-academy' } });
    organizationId = organization.id;
  });

  afterAll(async () => {
    if (createdStudentId) await prisma.student.delete({ where: { id: createdStudentId } });
    await app.close();
  });

  it('reports real PostgreSQL counts and returns the created student', async () => {
    const before = await prisma.student.count({ where: { organizationId, status: 'ACTIVE' } });
    const summary = await request(app.getHttpServer()).get('/api/v1/dashboard/summary').expect(200);
    expect(summary.body.data.counts.students).toBe(before);
    expect(summary.body.data.counts.classGroups).toBe(await prisma.classGroup.count({ where: { organizationId, status: 'ACTIVE' } }));

    const response = await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: 'Integration', lastName: 'Student', email: 'integration@example.test' }).expect(201);
    createdStudentId = response.body.data.id;
    expect(response.body.data.firstName).toBe('Integration');
    expect(await prisma.student.count({ where: { organizationId, status: 'ACTIVE' } })).toBe(before + 1);
    await request(app.getHttpServer()).get(`/api/v1/students/${createdStudentId}`).expect(200);
  });

  it('rejects invalid student input', async () => {
    await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: '', lastName: 'Student', extra: true }).expect(400);
  });
});
