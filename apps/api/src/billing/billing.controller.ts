import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { requestIdentity } from '../identity/request-context';
import { IdentityOnly } from '../identity/workspace.guard';
import { ParentPortalService } from '../parent/parent-portal.service';
import { calendarDate } from './billing-calendar';
import { AllocationsDto, BillingAccountDto, ClosureDto, CreditNoteDto, DateDto, HolidayYearDto, InvoiceEditDto, ManualInvoiceDto, OverviewDto, PaymentDto, PriceDto, RateAdjustmentDto, ReasonDto, RunDto, SettingsDto } from './billing.dto';
import { BillingService } from './billing.service';
import { HolidayCalendarService } from './holiday-calendar.service';
import { LedgerService } from './ledger.service';

const workspace = () => {
  const identity = requestIdentity.getStore()!;
  return {org: identity.organizationId!, actor: identity.accountId!};
};

@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService, private readonly holidays: HolidayCalendarService, private readonly ledger: LedgerService) {}

  @Get('holidays')
  async listHolidays(@Query() query: HolidayYearDto) {
    return {data: await this.holidays.list(workspace().org, query.year)};
  }
  @Post('holidays/import')
  async importHolidays(@Body() body: HolidayYearDto) {
    return {data: await this.holidays.import(workspace().org, body.year)};
  }
  @Post('holidays')
  async addHoliday(@Body() body: ClosureDto) {
    return {data: await this.holidays.save(workspace().org, body)};
  }
  @Put('holidays/:id')
  async editHoliday(@Param('id', ParseUUIDPipe) id: string, @Body() body: ClosureDto) {
    return {data: await this.holidays.save(workspace().org, body, id)};
  }
  @Delete('holidays/:id')
  async deleteHoliday(@Param('id', ParseUUIDPipe) id: string) {
    return {data: await this.holidays.remove(workspace().org, id)};
  }

  @Get('settings')
  async settings() {
    return {data: await this.billing.read(tx => this.billing.configuration(tx, workspace().org))};
  }
  @Put('settings')
  async saveSettings(@Body() body: SettingsDto) {
    return {data: await this.billing.saveSettings(workspace(), body)};
  }

  @Get('groups/:id')
  async group(@Param('id', ParseUUIDPipe) id: string) {
    return {data: await this.billing.group(workspace().org, id)};
  }
  @Get('groups/:id/preview')
  async groupPreview(@Param('id', ParseUUIDPipe) id: string, @Query() query: DateDto) {
    return {data: await this.billing.preview(workspace().org, id, calendarDate(query.date))};
  }
  @Post('groups/:id/prices')
  async price(@Param('id', ParseUUIDPipe) id: string, @Body() body: PriceDto) {
    return {data: await this.billing.price(workspace(), id, body)};
  }
  @Post('groups/:id/rates')
  async rate(@Param('id', ParseUUIDPipe) id: string, @Body() body: RateAdjustmentDto) {
    return {data: await this.billing.rateAdjustment(workspace(), id, body)};
  }

  @Get('accounts')
  async accounts() {
    return {data: await this.billing.accounts(workspace().org)};
  }
  @Post('accounts')
  async createAccount(@Body() body: BillingAccountDto) {
    return {data: await this.billing.saveAccount(workspace(), body)};
  }
  @Put('accounts/:id')
  async editAccount(@Param('id', ParseUUIDPipe) id: string, @Body() body: BillingAccountDto) {
    return {data: await this.billing.saveAccount(workspace(), body, id)};
  }

  @Get('overview')
  async overview(@Query() query: OverviewDto) {
    return {data: await this.ledger.admin(workspace().org, query)};
  }
  @Post('runs/preview')
  async preview(@Body() body: RunDto) {
    return {data: await this.billing.read(tx => this.billing.calculateRun(tx, workspace().org, calendarDate(body.date), body.accountId))};
  }
  @Post('runs')
  async generate(@Body() body: RunDto) {
    return {data: await this.billing.generate(workspace(), calendarDate(body.date), body.accountId)};
  }

  @Post('invoices')
  async createInvoice(@Body() body: ManualInvoiceDto) {
    return {data: await this.ledger.create(workspace(), body)};
  }
  @Patch('invoices/:id')
  async editInvoice(@Param('id', ParseUUIDPipe) id: string, @Body() body: InvoiceEditDto) {
    return {data: await this.ledger.edit(workspace(), id, body)};
  }
  @Post('invoices/:id/refresh')
  async refreshInvoice(@Param('id', ParseUUIDPipe) id: string) {
    return {data: await this.ledger.refresh(workspace(), id)};
  }
  @Post('invoices/:id/issue')
  async issue(@Param('id', ParseUUIDPipe) id: string) {
    return {data: await this.ledger.issue(workspace(), id)};
  }
  @Post('invoices/:id/void')
  async void(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonDto) {
    return {data: await this.ledger.void(workspace(), id, body.reason)};
  }

  @Post('invoices/:id/credits')
  async credit(@Param('id', ParseUUIDPipe) id: string, @Body() body: CreditNoteDto) {
    return {data: await this.ledger.credit(workspace(), id, body)};
  }

  @Post('payments')
  async record(@Body() body: PaymentDto) {
    return {data: await this.ledger.record(workspace(), body)};
  }
  @Put('payments/:id/allocations')
  async allocate(@Param('id', ParseUUIDPipe) id: string, @Body() body: AllocationsDto) {
    return {data: await this.ledger.allocate(workspace(), id, body.allocations)};
  }
  @Post('payments/:id/reverse')
  async reverse(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReasonDto) {
    return {data: await this.ledger.reverse(workspace(), id, body.reason)};
  }
}

@Controller('family/students/:studentId/billing')
@IdentityOnly()
export class ParentBillingController {
  constructor(private readonly portal: ParentPortalService, private readonly ledger: LedgerService) {}

  @Get()
  async viewer(@Param('studentId', ParseUUIDPipe) id: string) {
    const actor = requestIdentity.getStore()!.accountId!;
    return {data: await this.portal.scoped(id, org => this.ledger.parent(org, id, actor))};
  }
}
