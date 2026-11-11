import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { DevelopmentBookingAdminGuard } from './development-booking-admin.guard';
import { CancelMakeUpBookingDto, ConfirmMakeUpBookingDto, EligibleMakeUpSessionsDto, ListMakeUpBookingsDto } from './make-up-booking.dto';
import { MakeUpBookingsService } from './make-up-bookings.service';

@Controller('make-up-bookings')
export class MakeUpBookingsController {
  constructor(private readonly bookings: MakeUpBookingsService) {}
  @Get('eligible-sessions') eligible(@Query() query: EligibleMakeUpSessionsDto) { return this.bookings.eligible(query); }
  @Get() list(@Query() query: ListMakeUpBookingsDto) { return this.bookings.list(query); }
  @Get(':bookingId') async detail(@Param('bookingId',new ParseUUIDPipe()) id: string) { return { data: await this.bookings.detail(id) }; }
  @Post(':bookingId/cancel') @UseGuards(DevelopmentBookingAdminGuard)
  async cancel(@Param('bookingId',new ParseUUIDPipe()) id:string,@Body() dto:CancelMakeUpBookingDto){return {data:await this.bookings.cancel(id,dto)};}
  @Post() @UseGuards(DevelopmentBookingAdminGuard)
  async confirm(@Body() dto: ConfirmMakeUpBookingDto) { return { data: await this.bookings.confirm(dto) }; }
}
