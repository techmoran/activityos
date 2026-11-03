import { Body, Controller, Get, Patch } from '@nestjs/common';
import { OrganizationTimezoneService } from './organization-timezone.service';
import { UpdateTimezoneDto } from './dto/update-timezone.dto';

@Controller('organization')
export class OrganizationController {
  constructor(private readonly timezoneService: OrganizationTimezoneService) {}

  @Get()
  async get() {
    return { data: await this.timezoneService.get() };
  }

  @Patch('timezone')
  async updateTimezone(@Body() dto: UpdateTimezoneDto) {
    return { data: await this.timezoneService.update(dto.timezone) };
  }
}
