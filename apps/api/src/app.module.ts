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

@Module({
  imports: [PrismaModule],
  controllers: [HealthController, DashboardController, StudentsController, InstructorsController, ClassGroupsController],
  providers: [DemoOrganizationService, DashboardService, StudentsService]
})
export class AppModule {}
