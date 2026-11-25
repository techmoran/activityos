import {SchedulingPreferencesDto} from './dto/scheduling-preferences.dto';
import {DevelopmentBookingAdminGuard} from '../bookings/development-booking-admin.guard';
import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { OrganizationTimezoneService } from './organization-timezone.service';
import { UpdateTimezoneDto } from './dto/update-timezone.dto';

@Controller('organization')
export class OrganizationController {
  constructor(private readonly timezoneService: OrganizationTimezoneService) {}

  @Get()
  async get() {
    return { data: await this.timezoneService.get() };
  }

  @Get('scheduling-preferences')
  async preferences(){return {data:await this.timezoneService.preferences()};}

  @Patch('scheduling-preferences')
  @UseGuards(DevelopmentBookingAdminGuard)
  async savePreferences(@Body() dto:SchedulingPreferencesDto){return {data:await this.timezoneService.savePreferences(dto)};}

  @Patch('timezone')
  async updateTimezone(@Body() dto: UpdateTimezoneDto) {
    return { data: await this.timezoneService.update(dto.timezone) };
  }
}
