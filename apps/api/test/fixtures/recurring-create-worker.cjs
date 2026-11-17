// Isolated internal-service worker; never launches an HTTP listener.
require('reflect-metadata');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {PrismaService}=require(path.join(root,'dist/prisma/prisma.service'));
const {OccurrenceResolverService}=require(path.join(root,'dist/class-groups/occurrence-resolver.service'));
const {SchedulingSafetyService}=require(path.join(root,'dist/class-groups/scheduling-safety.service'));
const {RecurringScheduleCreationService}=require(path.join(root,'dist/class-groups/recurring-schedule-creation.service'));
(async()=>{const expected=process.env.SCHEDULING_TEST_DATABASE;if(!expected?.startsWith('activityos_8b2c1_')||new URL(process.env.DATABASE_URL).pathname!=='/'+expected)throw Error('Explicit isolated database required');const p=new PrismaService();try{const {organizationId,body,interruptBeforeCommit}=JSON.parse(process.argv[2]);if(interruptBeforeCommit){await p.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId}::uuid FOR UPDATE`;await tx.recurringSchedule.create({data:{organizationId,classGroupId:body.classGroupId,dayOfWeek:1,startTime:'22:00',endTime:'23:00'}});process.stdout.write('UNCOMMITTED\n');await new Promise(()=>{});},{timeout:15000});return;}const context={getId:async()=>organizationId};const safety=new SchedulingSafetyService(new OccurrenceResolverService(p,context));const result=await new RecurringScheduleCreationService(p,context,safety).create(body);process.stdout.write(JSON.stringify(result));}finally{await p.$disconnect();}})().catch(error=>{process.stderr.write(error.message);process.exitCode=1;});
