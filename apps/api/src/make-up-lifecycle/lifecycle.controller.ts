import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { DevelopmentBookingAdminGuard } from '../bookings/development-booking-admin.guard';
import { MakeUpLifecycleService } from './lifecycle.service';
import { LevelDto,LevelAssignmentDto,LifecycleQuery, NoticePolicyDto, NoticePolicyQuery, ResolveReviewDto } from './lifecycle.dto';
@Controller('make-up-lifecycle')
export class MakeUpLifecycleController {
 constructor(private readonly lifecycle:MakeUpLifecycleService){}
 @Get() list(@Query() q:LifecycleQuery){return this.lifecycle.list(q);}
 @Get('policy-rules') async policy(@Query() dto:NoticePolicyQuery){return {data:await this.lifecycle.policy(dto)};}
 @Post('policy-rules') @UseGuards(DevelopmentBookingAdminGuard) async configure(@Body() dto:NoticePolicyDto){return {data:await this.lifecycle.configure(dto)};}
 @Post('reviews/:id/resolve') @UseGuards(DevelopmentBookingAdminGuard) async resolve(@Param('id',new ParseUUIDPipe()) id:string,@Body() dto:ResolveReviewDto){return {data:await this.lifecycle.resolve(id,dto)};}
 @Post('levels') @UseGuards(DevelopmentBookingAdminGuard) async level(@Body() dto:LevelDto){return {data:await this.lifecycle.createLevel(dto)};}
 @Post('level-assignments') @UseGuards(DevelopmentBookingAdminGuard) async assignment(@Body() dto:LevelAssignmentDto){return {data:await this.lifecycle.assignLevel(dto)};}

}
