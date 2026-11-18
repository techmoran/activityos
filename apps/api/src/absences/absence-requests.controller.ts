import { DevelopmentBookingAdminGuard } from '../bookings/development-booking-admin.guard';
import { DevelopmentCreditAdminGuard } from '../credits/development-credit-admin.guard';
import { Body,Controller,Get,Param,ParseUUIDPipe,Post,Query,UseGuards } from '@nestjs/common';
import { AbsenceRequestsService } from './absence-requests.service';
import { CreateAbsencePolicyDto,PolicyPageDto,ListAbsencesDto,RecordAbsenceDto,ReviewAbsenceDto,WithdrawAbsenceDto } from './dto/absence.dto';
@Controller('absence-requests')
export class AbsenceRequestsController {
 constructor(private readonly absences:AbsenceRequestsService){}
 @Post() @UseGuards(DevelopmentBookingAdminGuard) async create(@Body() dto:RecordAbsenceDto){return {data:await this.absences.create(dto)};}
 @Get() async list(@Query() dto:ListAbsencesDto){return {data:await this.absences.list(dto)};}
 @Get(':id') async get(@Param('id',new ParseUUIDPipe()) id:string){return {data:await this.absences.get(id)};}
 @Post(':id/review') async review(@Param('id',new ParseUUIDPipe()) id:string,@Body() dto:ReviewAbsenceDto){return {data:await this.absences.review(id,dto)};}
 @Post(':id/withdraw') @UseGuards(DevelopmentBookingAdminGuard) async withdraw(@Param('id',new ParseUUIDPipe()) id:string,@Body() dto:WithdrawAbsenceDto){return {data:await this.absences.withdraw(id,dto)};}
}
@Controller('organization/absence-policy-versions')
export class AbsencePolicyController {
 constructor(private readonly absences:AbsenceRequestsService){}
 @Get() async list(@Query() query:PolicyPageDto){return {data:await this.absences.listPolicies(query)};}
 @Post() @UseGuards(DevelopmentCreditAdminGuard) async create(@Body() dto:CreateAbsencePolicyDto){return {data:await this.absences.createPolicy(dto)};}
}
