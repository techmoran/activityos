import {Body,Controller,Get,Param,ParseUUIDPipe,Patch,Post,UseGuards} from '@nestjs/common';
import {DevelopmentBookingAdminGuard} from '../bookings/development-booking-admin.guard';
import {ManagedRecurringService} from './managed-recurring.service';
import {ManagedRecurringDto,ChangeRecurringFutureDto,CancelRecurringFutureDto} from './dto/managed-recurring.dto';
@Controller('recurring-classes')
@UseGuards(DevelopmentBookingAdminGuard)
export class ManagedRecurringController {
 constructor(private service:ManagedRecurringService){}
 @Post() create(@Body()dto:ManagedRecurringDto){return this.service.create(dto)}
 @Get(':id')get(@Param('id',new ParseUUIDPipe())id:string){return this.service.get(id)}
 @Patch(':id/future')change(@Param('id',new ParseUUIDPipe())id:string,@Body()dto:ChangeRecurringFutureDto){return this.service.change(id,dto)}
 @Post(':id/cancel-future')cancel(@Param('id',new ParseUUIDPipe())id:string,@Body()dto:CancelRecurringFutureDto){return this.service.cancel(id,dto)}
 @Post(':id/generate')generate(@Param('id',new ParseUUIDPipe())id:string){return this.service.generate(id)}
}
