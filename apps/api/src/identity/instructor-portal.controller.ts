import {Body,Controller,Get,Param,ParseUUIDPipe,Patch,Post,Query} from '@nestjs/common';import {Type} from 'class-transformer';import {IsInt,Max,Min,IsIn} from 'class-validator';import {InstructorAccess} from './workspace.guard';import {requestIdentity} from './request-context';import {PrismaService} from '../prisma/prisma.service';import {ClassSessionsService} from '../class-sessions/class-sessions.service';import {AttendanceVersionDto,UpdateAttendanceDto} from '../attendance/dto/update-attendance.dto';
class InstructorPage{@IsIn(['UPCOMING','PAST'])period:'UPCOMING'|'PAST'='UPCOMING';@Type(()=>Number)@IsInt()@Min(1)@Max(10000)page=1}
@Controller('instructor/classes')@InstructorAccess()
export class InstructorPortalController{
 constructor(private db:PrismaService,private sessions:ClassSessionsService){}
 @Get()async list(@Query()q:InstructorPage){const c=requestIdentity.getStore()!,where={organizationId:c.organizationId!,instructorId:c.instructorId!,startsAt:q.period==='PAST'?{lt:new Date()}:{gte:new Date()}};const [count,rows]=await this.db.$transaction([this.db.classSession.count({where}),this.db.classSession.findMany({where,orderBy:[{startsAt:q.period==='PAST'?'desc':'asc'},{id:'asc'}],skip:(q.page-1)*25,take:25,select:{id:true,startsAt:true,endsAt:true,timeZone:true,location:true,status:true,classGroup:{select:{name:true}},attendanceSheet:{select:{status:true}}}})]);return{data:rows,pagination:{page:q.page,pageSize:25,totalRecords:count,totalPages:Math.ceil(count/25)}}}
 private clean<T extends {data:{records:Array<{id:string;makeUpCredit?:unknown}>}}>(result:T){return{...result,data:{...result.data,records:result.data.records.map(({makeUpCredit,...r})=>({...r,...(makeUpCredit?{makeUpCredit:{message:(makeUpCredit as {message?:string}).message}}:{})}))}}}
 private authorized(){return process.env.MAKE_UP_BOOKING_ADMIN_ENABLED==='true'}
 @Get(':id/attendance')async get(@Param('id',ParseUUIDPipe)id:string){return this.clean(await this.sessions.getAttendance(id))}
 @Post(':id/attendance/initialize')async initialize(@Param('id',ParseUUIDPipe)id:string){return this.clean(await this.sessions.initializeAttendance(id,this.authorized()))}
 @Patch(':id/attendance')async update(@Param('id',ParseUUIDPipe)id:string,@Body()dto:UpdateAttendanceDto){return this.clean(await this.sessions.updateAttendance(id,dto,this.authorized()))}
 @Post(':id/attendance/submit')async submit(@Param('id',ParseUUIDPipe)id:string,@Body()dto:AttendanceVersionDto){return this.clean(await this.sessions.submitAttendance(id,dto,this.authorized()))}
}
