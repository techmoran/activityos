import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { BillingCreditNote, BillingInvoice } from '@prisma/client';
import { addDays, calendarDate, dateKey, period } from './billing-calendar';
import { audit, BillingService, exactTotal, json, requiredText, siblingDiscounts, validCurrency, type Scope, type Snapshot, type Tx } from './billing.service';
import { latestPrice, TuitionService, type TuitionLine } from './tuition.service';
import type { AllocationDto, CreditNoteDto, InvoiceEditDto, ManualInvoiceDto, ManualLineDto, OverviewDto, PaymentDto } from './billing.dto';

const invoiceInclude = {credits: {orderBy: {effectiveOn: "asc"}}, allocations: {include: {payment: {select: {reversedOn: true}}}}} as const;
type SavedManualLine = ManualLineDto & {student?: string};
const paymentInclude = {allocations: {select: {invoiceId: true, amount: true}}} as const;

function invoiceView(invoice: BillingInvoice & {credits: BillingCreditNote[]; allocations: {amount: number; payment: {reversedOn: Date | null}}[]}, today: Date) {
  const paid = invoice.allocations.reduce((sum, row) => sum + (row.payment.reversedOn ? 0 : row.amount), 0);
  const credited = invoice.credits.reduce((sum, credit) => sum + credit.amount, 0);
  const outstanding = invoice.issuedAt && !invoice.voidedAt ? invoice.total - paid - credited : 0;
  const status = invoice.voidedAt ? 'VOID' : !invoice.issuedAt ? 'DRAFT' : !outstanding ? 'PAID' : paid ? 'PARTIALLY_PAID' : 'ISSUED';
  const {allocations: _allocations, ...rest} = invoice;
  return {...rest, paid, credited, outstanding, status, overdue: outstanding > 0 && invoice.dueDate < today};
}

@Injectable()
export class LedgerService {
  constructor(private readonly billing: BillingService, private readonly tuition: TuitionService) {}

  private async loadInvoice(tx: Tx, org: string, id: string) {
    const invoice = await tx.billingInvoice.findFirst({where: {id, organizationId: org}, include: invoiceInclude});
    if (!invoice) throw new NotFoundException('Invoice not found.');
    return invoice;
  }

  private async validateLines(tx: Tx, org: string, accountId: string, lines: ManualLineDto[]) {
    const ids = [...new Set(lines.flatMap(line => line.studentId ? [line.studentId] : []))];
    if (ids.length !== await tx.billingStudent.count({where: {organizationId: org, accountId, studentId: {in: ids}}})) {
      throw new BadRequestException('Select students on this billing account.');
    }
    const students = await tx.student.findMany({where: {organizationId: org, id: {in: ids}}, select: {id: true, firstName: true, lastName: true}});
    return lines.map(line => {
      if ((['DISCOUNT', 'CREDIT'].includes(line.type) && line.amount >= 0) || (line.type === 'ONE_TIME' && line.amount <= 0)) {
        throw new BadRequestException('Use negative amounts for discounts and credits, and positive amounts for one-time charges.');
      }
      const student = students.find(item => item.id === line.studentId);
      return {...line, reason: requiredText(line.reason), ...(student ? {student: `${student.firstName} ${student.lastName}`} : {})};
    });
  }

  private invoiceTotal(details: Snapshot, lines: ManualLineDto[]) {
    return exactTotal([...details.tuition, ...details.discounts, ...lines].reduce((sum, line) => sum + line.amount, 0));
  }

  async create(scope: Scope, dto: ManualInvoiceDto) {
    return this.billing.write(scope.org, async tx => {
      const account = await tx.billingAccount.findFirst({where: {id: dto.accountId, organizationId: scope.org}});
      if (!account) throw new NotFoundException('Billing account not found.');
      const key = {organizationId: scope.org, accountId: account.id, generationKey: `manual:${dto.commandId}`};
      const existing = await tx.billingInvoice.findUnique({where: {organizationId_accountId_generationKey: key}});
      if (existing) return existing;
      const {today, organization, settings} = await this.billing.configuration(tx, scope.org);
      const guardian = await tx.guardian.findFirstOrThrow({where: {id: account.responsibleId, organizationId: scope.org}});
      const details: Snapshot = {organization: organization.name, family: account.name, responsible: `${guardian.firstName} ${guardian.lastName}`,
        tuition: [], discounts: [], zelleRecipient: settings.zelleRecipient, zelleMemo: settings.zelleMemo};
      const manual = await this.validateLines(tx, scope.org, account.id, dto.lines);
      if (!manual.length) throw new BadRequestException('Add at least one invoice item.');
      const invoice = await tx.billingInvoice.create({data: {...key, runDate: today, currency: settings.currency,
        dueDate: dto.dueDate ? calendarDate(dto.dueDate) : addDays(today, settings.dueDays), total: this.invoiceTotal(details, manual),
        details: json(details), manual: json(manual)
      }});
      await audit(tx, scope, 'MANUAL_INVOICE_DRAFTED', invoice.id, invoice);
      return invoice;
    });
  }

  async edit(scope: Scope, id: string, dto: InvoiceEditDto) {
    return this.billing.write(scope.org, async tx => {
      const invoice = await this.loadInvoice(tx, scope.org, id);
      if (invoice.issuedAt || invoice.voidedAt) throw new ConflictException('Only active drafts can be edited.');
      const manual = await this.validateLines(tx, scope.org, invoice.accountId, dto.lines);
      const details = invoice.details as unknown as Snapshot;
      if (dto.reviewedMidPeriod !== undefined) details.reviewedMidPeriod = dto.reviewedMidPeriod;
      const after = await tx.billingInvoice.update({where: {id}, data: {
        manual: json(manual), details: json(details), total: this.invoiceTotal(details, manual),
        ...(dto.dueDate ? {dueDate: calendarDate(dto.dueDate)} : {})
      }});
      await audit(tx, scope, 'DRAFT_ADJUSTED', id, {before: invoice, after});
      return after;
    });
  }

  private async recalculate(tx: Tx, scope: Scope, invoice: BillingInvoice) {
    const original = invoice.details as unknown as Snapshot;
    if (!original.tuition.length) return original;
    const {settings, organization} = await this.billing.configuration(tx, scope.org);
    const tuition: TuitionLine[] = [];
    const periods = new Map<string, Awaited<ReturnType<TuitionService['calculate']>>>();
    const students = await tx.billingStudent.findMany({where: {organizationId: scope.org, accountId: invoice.accountId}});
    for (const originalLine of original.tuition) {
      if (!students.some(student => student.studentId === originalLine.studentId)) {
        throw new ConflictException('A billed student moved to another account. Void this draft and generate a new one.');
      }
      const key = `${originalLine.groupId}:${originalLine.start}`;
      let result = periods.get(key);
      if (!result) {
        const prices = await this.billing.prices(tx, scope.org, originalLine.groupId);
        const start = calendarDate(originalLine.start);
        const end = calendarDate(originalLine.end);
        const length = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1;
        if (((latestPrice(prices, start) ?? prices.at(-1))?.frequency ?? settings.frequency) !== length) {
          throw new ConflictException('The billing frequency changed. Void this draft and generate a new one.');
        }
        result = await this.tuition.calculate(tx, scope.org, originalLine.groupId, start, length, organization.timezone, prices);
        this.tuition.assertResolved(result.warnings);
        periods.set(key, result);
      }
      tuition.push(result.lines.find(line => line.studentId === originalLine.studentId) ??
        {...originalLine, dates: [], amount: 0, billableCount: 0, fixed: null});
    }
    return {...original, tuition, discounts: siblingDiscounts(tuition, settings.siblingBasisPoints, settings.siblingPolicy)};
  }

  async refresh(scope: Scope, id: string) {
    return this.billing.write(scope.org, async tx => {
      const invoice = await this.loadInvoice(tx, scope.org, id);
      if (invoice.issuedAt || invoice.voidedAt) throw new ConflictException('Only active drafts can be refreshed.');
      const details = {...await this.recalculate(tx, scope, invoice), reviewedMidPeriod: false};
      const after = await tx.billingInvoice.update({where: {id}, data: {details: json(details), total: this.invoiceTotal(details, invoice.manual as unknown as ManualLineDto[])}});
      await audit(tx, scope, 'DRAFT_REFRESHED', id, {before: invoice, after});
      return after;
    });
  }

  async issue(scope: Scope, id: string) {
    return this.billing.write(scope.org, async tx => {
      const invoice = await this.loadInvoice(tx, scope.org, id);
      if (invoice.voidedAt) throw new ConflictException('This invoice is void.');
      if (invoice.issuedAt) return invoice;
      const details = invoice.details as unknown as Snapshot;
      if (details.tuition.some(line => line.midPeriod) && !details.reviewedMidPeriod) {
        throw new ConflictException('Review the mid-period enrollments and save your adjustments before issuing.');
      }
      const current = await this.recalculate(tx, scope, invoice);
      // PostgreSQL JSONB can reorder object keys, so compare its canonical representation.
      const [comparison] = await tx.$queryRaw<Array<{equal: boolean}>>`
        SELECT ${JSON.stringify(current)}::jsonb = ${JSON.stringify(details)}::jsonb AS equal`;
      if (!comparison.equal) throw new ConflictException('Tuition has changed. Refresh the draft and review the new calculation.');
      const sequence = await tx.billingInvoice.aggregate({where: {organizationId: scope.org}, _max: {number: true}});
      const after = await tx.billingInvoice.update({where: {id}, data: {number: (sequence._max.number ?? 0) + 1, issuedAt: new Date()}});
      await audit(tx, scope, 'INVOICE_ISSUED', id, after);
      return after;
    });
  }

  async void(scope: Scope, id: string, reason: string) {
    return this.billing.write(scope.org, async tx => {
      const invoice = await this.loadInvoice(tx, scope.org, id);
      if (invoice.voidedAt) return invoice;
      if (invoice.credits.length) throw new ConflictException('This invoice has issued credit notes.');
      if (invoice.allocations.some(line => !line.payment.reversedOn)) throw new ConflictException('Reverse or unallocate active payments before voiding.');
      const after = await tx.billingInvoice.update({where: {id}, data: {voidedAt: new Date(), ...(!invoice.issuedAt ? {generationKey: "void:" + id} : {})}});
      if (!invoice.issuedAt) await tx.billingCharge.deleteMany({where: {organizationId: scope.org, invoiceId: id}});
      await audit(tx, scope, 'INVOICE_VOIDED', id, {reason: requiredText(reason), issued: !!invoice.issuedAt});
      return after;
    });
  }

  async credit(scope: Scope, id: string, dto: CreditNoteDto) {
    return this.billing.write(scope.org, async tx => {
      const invoice = await this.loadInvoice(tx, scope.org, id);
      const reason = requiredText(dto.reason);
      const {today} = await this.billing.configuration(tx, scope.org);
      const key = {organizationId: scope.org, commandId: dto.commandId};
      const existing = await tx.billingCreditNote.findUnique({where: {organizationId_commandId: key}});
      if (existing) {
        if (existing.invoiceId !== id || existing.amount !== dto.amount || existing.reason !== reason) {
          throw new ConflictException('The command already belongs to a different credit note.');
        }
        return existing;
      }
      const balance = invoiceView(invoice, today).outstanding;
      if (!invoice.issuedAt || invoice.voidedAt || !scope.actor || dto.amount > balance) {
        throw new ConflictException('Credit notes must apply to an issued invoice and cannot exceed its outstanding balance.');
      }
      const credit = await tx.billingCreditNote.create({data: {...key, invoiceId: id, accountId: invoice.accountId,
        effectiveOn: today, issuedBy: scope.actor, reason, amount: dto.amount}});
      await audit(tx, scope, 'CREDIT_NOTE_ISSUED', id, credit);
      return credit;
    });
  }

  async record(scope: Scope, dto: PaymentDto) {
    return this.billing.write(scope.org, async tx => {
      const account = await tx.billingAccount.findFirst({where: {organizationId: scope.org, id: dto.accountId}});
      if (!account || !scope.actor) throw new NotFoundException('Billing account not found.');
      if (dto.currency !== 'USD') throw new BadRequestException('Zelle payments must be recorded in USD.');
      const reference = requiredText(dto.reference);
      const key = {organizationId: scope.org, method: dto.method, reference};
      const paidOn = calendarDate(dto.paidOn);
      const {today} = await this.billing.configuration(tx, scope.org);
      if (paidOn > today) throw new BadRequestException('Payment date cannot be in the future.');
      const previous = await tx.billingPayment.findUnique({where: {organizationId_method_reference: key}, include: paymentInclude});
      if (previous) {
        if (previous.accountId !== dto.accountId || previous.amount !== dto.amount || previous.currency !== dto.currency || +previous.paidOn !== +paidOn) {
          throw new ConflictException('The external reference already belongs to another payment.');
        }
        const event = await tx.billingAudit.findFirst({where: {organizationId: scope.org, subjectId: previous.id, action: 'PAYMENT_RECORDED'}});
        const original = event?.evidence as {notes: string; allocations: AllocationDto[]} | undefined;
        const ordered = (items: AllocationDto[]) => JSON.stringify(items.map(row => [row.invoiceId, row.amount]).sort());
        if (original && (original.notes !== dto.notes.trim() || ordered(original.allocations) !== ordered(dto.allocations))) {
          throw new ConflictException('This reference is already recorded with different payment details. Open the existing transaction to edit allocations.');
        }
        return previous;
      }
      const payment = await tx.billingPayment.create({data: {...key, accountId: account.id, amount: dto.amount, paidOn,
        currency: validCurrency(dto.currency), notes: dto.notes.trim(), recordedBy: scope.actor
      }});
      await this.setAllocations(tx, scope, payment, dto.allocations);
      await audit(tx, scope, 'PAYMENT_RECORDED', payment.id, {...payment, allocations: dto.allocations});
      return payment;
    });
  }

  private async setAllocations(tx: Tx, scope: Scope, payment: {id: string; accountId: string; amount: number; currency: string}, allocations: AllocationDto[]) {
    if (allocations.reduce((sum, row) => sum + row.amount, 0) > payment.amount) throw new BadRequestException('Allocations exceed the payment amount.');
    await tx.billingAllocation.deleteMany({where: {organizationId: scope.org, paymentId: payment.id}});
    for (const row of allocations) {
      const invoice = await this.loadInvoice(tx, scope.org, row.invoiceId);
      if (invoice.accountId !== payment.accountId || invoice.currency !== payment.currency || !invoice.issuedAt || invoice.voidedAt) {
        throw new BadRequestException('Allocate to issued invoices with the same account and currency.');
      }
      if (row.amount > invoiceView(invoice, new Date()).outstanding) {
        throw new ConflictException('An allocation exceeds the outstanding balance.');
      }
      await tx.billingAllocation.create({data: {...row, paymentId: payment.id, accountId: payment.accountId, organizationId: scope.org}});
    }
  }

  async allocate(scope: Scope, id: string, allocations: AllocationDto[]) {
    return this.billing.write(scope.org, async tx => {
      const payment = await tx.billingPayment.findFirst({where: {organizationId: scope.org, id}, include: paymentInclude});
      if (!payment) throw new NotFoundException('Payment not found.');
      if (payment.reversedOn) throw new ConflictException('This payment has been reversed.');
      await this.setAllocations(tx, scope, payment, allocations);
      await audit(tx, scope, 'PAYMENT_ALLOCATED', id, {before: payment.allocations, after: allocations});
      return {saved: true};
    });
  }

  async reverse(scope: Scope, id: string, reason: string) {
    return this.billing.write(scope.org, async tx => {
      const payment = await tx.billingPayment.findFirst({where: {organizationId: scope.org, id}, include: paymentInclude});
      if (!payment) throw new NotFoundException('Payment not found.');
      if (payment.reversedOn) return payment;
      const {today} = await this.billing.configuration(tx, scope.org);
      const result = await tx.billingPayment.update({where: {id}, data: {reversedOn: today}});
      await audit(tx, scope, 'PAYMENT_REVERSED', id, {reason: requiredText(reason), payment});
      return result;
    });
  }

  async admin(org: string, filter: OverviewDto, summaryOnly = false) {
    return this.billing.read(async tx => {
      const {today, settings} = await this.billing.configuration(tx, org);
      const from = filter.from ? calendarDate(filter.from) : period(today, 1).start;
      const to = filter.to ? calendarDate(filter.to) : period(today, 1).end;
      if (from > to) throw new BadRequestException('The reporting range is invalid.');
      const [records, payments] = await Promise.all([
        tx.billingInvoice.findMany({where: {organizationId: org}, include: invoiceInclude, orderBy: [{runDate: 'desc'}, {id: 'asc'}]}),
        tx.billingPayment.findMany({where: {organizationId: org}, include: paymentInclude, orderBy: [{paidOn: 'desc'}, {id: 'asc'}]})
      ]);
      const invoices = records.map(invoice => invoiceView(invoice, today));
      const included = (date: Date) => date >= from && date <= to;
      const currencies = [...new Set([settings.currency, ...invoices.map(i => i.currency), ...payments.map(p => p.currency)])];
      const groups = currencies.map(currency => {
        const issued = invoices.filter(i => i.currency === currency && i.issuedAt && !i.voidedAt);
        const cash = payments.filter(p => p.currency === currency);
        const trend = new Map<string, number>();
        for (const payment of cash) {
          for (const [date, amount] of [[payment.paidOn, payment.amount], [payment.reversedOn, -payment.amount]] as const) {
            if (!date || !included(date)) continue;
            const month = dateKey(date).slice(0, 7);
            trend.set(month, (trend.get(month) ?? 0) + amount);
          }
        }
        const periodInvoices = issued.filter(i => {
          const tuition = (i.details as unknown as Snapshot).tuition;
          const anchor = tuition.reduce<string | null>((first, line) => first === null || line.start < first ? line.start : first, null);
          return included(anchor ? calendarDate(anchor) : i.runDate);
        });
        const accounts = new Map<string, {id: string; name: string; outstanding: number; overdue: number}>();
        for (const invoice of issued) {
          if (!invoice.outstanding) continue;
          const row = accounts.get(invoice.accountId) ?? {id: invoice.accountId, name: (invoice.details as unknown as Snapshot).family, outstanding: 0, overdue: 0};
          row.outstanding += invoice.outstanding;
          if (invoice.overdue) row.overdue += invoice.outstanding;
          accounts.set(invoice.accountId, row);
        }
        const manual = periodInvoices.flatMap(i => i.manual as unknown as ManualLineDto[]);
        return {currency,
          billed: periodInvoices.reduce((sum, i) => sum + i.total, 0),
          collected: [...trend.values()].reduce((sum, amount) => sum + amount, 0),
          outstanding: issued.reduce((sum, i) => sum + i.outstanding, 0),
          overdue: issued.filter(i => i.overdue).reduce((sum, i) => sum + i.outstanding, 0),
          discounts: periodInvoices.reduce((sum, i) => sum + (i.details as unknown as Snapshot).discounts.reduce((n, row) => n + row.amount, 0), 0)
            + manual.filter(row => row.type === 'DISCOUNT').reduce((sum, row) => sum + row.amount, 0),
          adjustments: manual.filter(row => ['ADJUSTMENT', 'CREDIT'].includes(row.type)).reduce((sum, row) => sum + row.amount, 0),
          creditNotes: issued.reduce((sum, i) => sum + i.credits.filter(credit => included(credit.effectiveOn)).reduce((n, credit) => n + credit.amount, 0), 0),
          unapplied: cash.filter(p => !p.reversedOn).reduce((sum, p) => sum + p.amount - p.allocations.reduce((n, row) => n + row.amount, 0), 0),
          accounts: [...accounts.values()].sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name)),
          trends: [...trend.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, amount]) => ({month, amount}))
        };
      });
      return {today: dateKey(today), from: dateKey(from), to: dateKey(to), currency: settings.currency, groups, draftCount: invoices.filter(i => i.status === 'DRAFT').length, overdueCount: invoices.filter(i => i.overdue).length,
        invoices: summaryOnly ? [] : invoices, payments: summaryOnly ? [] : payments};
    });
  }

  async parent(org: string, studentId: string, actor: string) {
    return this.billing.read(async tx => {
      const {today, settings} = await this.billing.configuration(tx, org);
      const account = await tx.billingAccount.findFirst({
        where: {organizationId: org, students: {some: {studentId}}, viewers: {some: {guardianId: {in:
          (await tx.guardianStudentGrant.findMany({where: {organizationId: org, accountId: actor, relationship: {studentId, loginEnabled: true}},
            select: {relationship: {select: {guardianId: true}}}})).map(grant => grant.relationship.guardianId)
        }}}},
        select: {id: true, name: true}
      });
      if (!account) return null;
      const base = {organizationId: org, accountId: account.id};
      const [invoices, payments, students] = await Promise.all([
        tx.billingInvoice.findMany({where: {...base, issuedAt: {not: null}}, include: invoiceInclude, orderBy: {number: 'desc'}}),
        tx.billingPayment.findMany({where: base, include: paymentInclude, orderBy: {paidOn: 'desc'}}),
        tx.billingStudent.findMany({where: base, select: {studentId: true}})
      ]);
      const visible = invoices.map(row => {
        const invoice = invoiceView(row, today);
        const details = invoice.details as unknown as Snapshot;
        return {id: invoice.id, number: invoice.number, dueDate: invoice.dueDate, issuedAt: invoice.issuedAt, currency: invoice.currency,
          total: invoice.total, paid: invoice.paid,
          credits: invoice.credits.map(({id, amount, effectiveOn, reason}) => ({id, amount, effectiveOn, reason})), outstanding: invoice.outstanding, status: invoice.status, overdue: invoice.overdue,
          manual: (invoice.manual as unknown as SavedManualLine[]).map(line => ({type: line.type, reason: line.reason, amount: line.amount, student: line.student})),
          details: {...details, tuition: details.tuition.map(line => ({student: line.student, group: line.group, start: line.start, end: line.end,
            amount: line.amount, billableCount: line.billableCount, dates: line.dates.map(date => ({date: date.date, excluded: date.excluded}))}))}
        };
      });
      const enrollmentGroups = await tx.enrollment.findMany({
        where: {organizationId: org, studentId: {in: students.map(item => item.studentId)}, status: 'ACTIVE'},
        distinct: ['classGroupId'], select: {classGroupId: true, classGroup: {select: {name: true}}}
      });
      const prices = await this.billing.prices(tx, org);
      const next = (frequency: number) => {
        const start = period(today, frequency).next;
        return {start: dateKey(start), end: dateKey(period(start, frequency).end)};
      };
      const upcoming = enrollmentGroups.flatMap(group => {
        const versions = prices.filter(price => price.groupId === group.classGroupId);
        const pricing = latestPrice(versions, today) ?? versions.at(-1);
        if (!pricing) return [];
        return [{group: group.classGroup.name, ...next(pricing.frequency ?? settings.frequency)}];
      });
      return {account, invoices: visible, payments: payments.map(p => ({
        id: p.id, amount: p.amount, currency: p.currency, paidOn: p.paidOn, reversedOn: p.reversedOn, method: p.method,
        unapplied: p.reversedOn ? 0 : p.amount - p.allocations.reduce((sum, row) => sum + row.amount, 0)
      })), upcoming: upcoming.length ? upcoming : [{group: null, ...next(settings.frequency)}],
        currency: settings.currency, zelleRecipient: settings.zelleRecipient, zelleMemo: settings.zelleMemo};
    });
  }
}
