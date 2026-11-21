import { Body,Controller,Get,Param,ParseUUIDPipe,Post,Query,UseGuards } from '@nestjs/common';
import { DevelopmentBookingAdminGuard } from '../bookings/development-booking-admin.guard';
import { SectionsService } from './sections.service';
import { CreateSectionDto,ParticipationPlanDto,ScheduleSectionDto,SectionQuery } from './sections.dto';
@Controller()
export class SectionsController {
 constructor(private readonly sections:SectionsService){}
 @Get('class-groups/:group/attendance-sections') list(@Param('group',new ParseUUIDPipe()) group:string,@Query() q:SectionQuery){return this.sections.list(group,q);}
 @Post('class-groups/:group/attendance-sections') @UseGuards(DevelopmentBookingAdminGuard) async create(@Param('group',new ParseUUIDPipe()) group:string,@Body() d:CreateSectionDto){return {data:await this.sections.create(group,d.name)};}
 @Get('class-groups/:group/attendance-sections/:section/members') async members(@Param('group',new ParseUUIDPipe()) group:string,@Param('section',new ParseUUIDPipe()) section:string,@Query() q:SectionQuery){return {data:await this.sections.members(group,section,q)};}
 @Get('enrollments/:enrollment/participation') async history(@Param('enrollment',new ParseUUIDPipe()) enrollment:string){return {data:await this.sections.history(enrollment)};}
 @Post('enrollments/:enrollment/participation') @UseGuards(DevelopmentBookingAdminGuard) async append(@Param('enrollment',new ParseUUIDPipe()) enrollment:string,@Body() d:ParticipationPlanDto){return {data:await this.sections.append(enrollment,d)};}
 @Post('class-groups/:group/schedules/:schedule/attendance-section') @UseGuards(DevelopmentBookingAdminGuard) async associate(@Param('group',new ParseUUIDPipe()) group:string,@Param('schedule',new ParseUUIDPipe()) schedule:string,@Body() d:ScheduleSectionDto){return {data:await this.sections.associate(group,schedule,d.sectionId)};}
}
