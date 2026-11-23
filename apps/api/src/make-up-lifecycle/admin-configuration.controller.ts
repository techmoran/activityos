import {Controller,Get,Post,Body,Query,UseGuards} from '@nestjs/common';
import {DevelopmentBookingAdminGuard} from '../bookings/development-booking-admin.guard';
import {AdminConfigurationService} from './admin-configuration.service';
import {CompatibilityDto,AdminHistoryQuery} from './admin-configuration.dto';
@Controller('make-up-lifecycle')
export class AdminConfigurationController {
 constructor(private readonly service:AdminConfigurationService){}
 @Get('compatibilities') async list(@Query() q:AdminHistoryQuery){return {data:await this.service.list(q)};}
 @Post('compatibilities') @UseGuards(DevelopmentBookingAdminGuard) async save(@Body() dto:CompatibilityDto){return {data:await this.service.save(dto)};}
 @Get('configuration-history') async history(@Query() q:AdminHistoryQuery){return {data:await this.service.history(q)};}
}
