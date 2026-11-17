import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../src/prisma/prisma.service';
import { DemoOrganizationService } from '../../src/common/demo-organization.service';
import { OccurrenceResolverService } from '../../src/class-groups/occurrence-resolver.service';
import { RecurringScheduleCreationService } from '../../src/class-groups/recurring-schedule-creation.service';
import { SchedulingSafetyService } from '../../src/class-groups/scheduling-safety.service';
import { ClassSessionsService } from '../../src/class-sessions/class-sessions.service';
import { AttendanceRosterResolverService } from '../../src/attendance/attendance-roster-resolver.service';
import { ClassGroupInstructorAssignmentsService } from '../../src/class-groups/class-group-instructor-assignments.service';
import { ClassGroupsService } from '../../src/class-groups/class-groups.service';
import { InstructorsService } from '../../src/instructors/instructors.service';
import { RecurringScheduleVersionsService } from '../../src/class-groups/recurring-schedule-versions.service';
import { RecurringSchedulePausesService } from '../../src/class-groups/recurring-schedule-pauses.service';
export async function closureFixture(p:PrismaService){
 const org=await p.organization.create({data:{name:'Synthetic closure academy',slug:'c2-'+randomUUID(),timezone:'America/Los_Angeles'}});
 await p.organizationTimezoneVersion.create({data:{organizationId:org.id,timezone:org.timezone,effectiveFrom:new Date('2020-01-01'),provenance:'INITIAL_SNAPSHOT'}});
 const teacher=await p.instructor.create({data:{organizationId:org.id,firstName:'Synthetic',lastName:'Teacher'}});
 async function addGroup(instructorId=teacher.id){const group=await p.classGroup.create({data:{organizationId:org.id,instructorId,name:'Synthetic '+randomUUID()}});await p.classGroupInstructorAssignment.create({data:{organizationId:org.id,classGroupId:group.id,instructorId,effectiveFrom:new Date('2020-01-01')}});return group;}
 const group=await addGroup();const context={getId:async()=>org.id} as DemoOrganizationService;
 function services(db:PrismaService){const resolver=new OccurrenceResolverService(db,context),safety=new SchedulingSafetyService(resolver),assignments=new ClassGroupInstructorAssignmentsService(db,context,safety);return {resolver,safety,creator:new RecurringScheduleCreationService(db,context,safety),sessions:new ClassSessionsService(db,context,resolver,new AttendanceRosterResolverService(),assignments,undefined,undefined,safety),assignments,groups:new ClassGroupsService(db,context,assignments,safety),instructors:new InstructorsService(db,context,assignments,safety),versions:new RecurringScheduleVersionsService(db,context,safety),pauses:new RecurringSchedulePausesService(db,context,safety)};}
 const body={classGroupId:group.id,idempotencyKey:randomUUID(),timeZone:org.timezone,startDate:'2030-01-07',endDate:'2030-02-03',startTime:'14:00',endTime:'15:00',weekdays:[1],intervalWeeks:1,ambiguousTimeResolution:'EARLIER' as const};
 return {org,teacher,group,addGroup,body,context,services,...services(p)};
}
