import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { HealthController } from './health/health.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { StudentsController } from './students/students.controller';
import { StudentsService } from './students/students.service';
import { InstructorsController } from './instructors/instructors.controller';
import { ClassGroupsController } from './class-groups/class-groups.controller';
import { DemoOrganizationService } from './common/demo-organization.service';
import { InstructorsService } from './instructors/instructors.service';
import { ClassGroupsService } from './class-groups/class-groups.service';
import { OrganizationController } from './organization/organization.controller';
import { EnrollmentsController, ClassGroupEnrollmentsController, StudentEnrollmentsController } from './enrollments/enrollments.controller';
import { EnrollmentsService } from './enrollments/enrollments.service';

@Module({
  imports: [PrismaModule],
  controllers: [HealthController, DashboardController, StudentsController, InstructorsController, ClassGroupsController, OrganizationController,
    EnrollmentsController, ClassGroupEnrollmentsController, StudentEnrollmentsController],
  providers: [DemoOrganizationService, DashboardService, StudentsService, InstructorsService, ClassGroupsService, EnrollmentsService]
})
export class AppModule {}
