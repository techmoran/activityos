import {Body,Controller,Get,Param,ParseUUIDPipe,Post,Query,UseGuards} from '@nestjs/common';
import {DevelopmentCreditAdminGuard} from '../credits/development-credit-admin.guard';
import {PolicyManagementService} from './policy-management.service';
import {CancelManagedPolicyDto,EditManagedPolicyDto,CreateManagedPolicyDto,ManagedPolicyQuery,PolicyGroupLookupQuery} from './policy-management.dto';
@Controller('policy-management')
export class PolicyManagementController {
 constructor(private policies:PolicyManagementService){}
 @Get()async list(@Query()q:ManagedPolicyQuery){return {data:await this.policies.list(q)};}
 @Get('groups/lookup')lookup(@Query()q:PolicyGroupLookupQuery){return this.policies.lookup(q);}
 @Get('commands/:id')async command(@Param('id',new ParseUUIDPipe())id:string){return {data:await this.policies.command(id)};}
 @Post(':id/edit')@UseGuards(DevelopmentCreditAdminGuard)async edit(@Param('id',new ParseUUIDPipe())id:string,@Body()dto:EditManagedPolicyDto){return {data:await this.policies.edit(id,dto)};}
 @Post(':id/cancel')@UseGuards(DevelopmentCreditAdminGuard)async cancel(@Param('id',new ParseUUIDPipe())id:string,@Body()dto:CancelManagedPolicyDto){return {data:await this.policies.cancel(id,dto)};}
 @Post()@UseGuards(DevelopmentCreditAdminGuard)async create(@Body()dto:CreateManagedPolicyDto){return {data:await this.policies.create(dto)};}
}
