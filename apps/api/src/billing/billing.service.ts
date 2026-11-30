import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, type BillingPrice, type BillingSettings } from '@prisma/client';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, calendarDate, dateKey, localDate, period } from './billing-calendar';
import { latestPrice, TuitionService, type TuitionLine } from './tuition.service';
import type { BillingAccountDto, ManualLineDto, PriceDto, RateAdjustmentDto, SettingsDto } from './billing.dto';

export type Tx = Prisma.TransactionClient;
export type Scope = {org: string; actor: string | null};
export type Discount = {studentId: string; student: string; amount: number; reason: string};
export type Snapshot = {
  organization: string; family: string; responsible: string; tuition: TuitionLine[]; discounts: Discount[];
  zelleRecipient: string; zelleMemo: string; reviewedMidPeriod?: boolean;
};
type Draft = { accountId: string; runDate: Date; dueDate: Date; currency: string; details: Snapshot; total: number };
export const exactTotal = (total: number) => {
  if (!Number.isSafeInteger(total) || total < 0 || total > 2147483647) throw new BadRequestException('Invoice total is outside the supported range.');
  return total;
};
export const requiredText = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) throw new BadRequestException('Enter a non-empty value.');
  return trimmed;
};
export const validCurrency = (currency: string) => {
  if (!Intl.supportedValuesOf('currency').includes(currency)) throw new BadRequestException('Choose a supported ISO currency.');
  return currency;
};
export const json = (evidence: unknown) => JSON.parse(JSON.stringify(evidence)) as Prisma.InputJsonValue;
export const audit = (tx: Tx, scope: Scope, action: string, subjectId: string, evidence: unknown) =>
  tx.billingAudit.create({data: {organizationId: scope.org, actorId: scope.actor, action, subjectId, evidence: json(evidence)}});

export function siblingDiscounts(lines: TuitionLine[], basisPoints: number, policy: string): Discount[] {
  const totals = new Map<string, {student: string; amount: number}>();
  for (const line of lines) {
    const previous = totals.get(line.studentId);
    totals.set(line.studentId, {student: line.student, amount: (previous?.amount ?? 0) + line.amount});
  }
  const students = [...totals.entries()].filter(([, item]) => item.amount > 0)
    .sort(([a, first], [b, second]) => second.amount - first.amount || a.localeCompare(b));
  if (students.length < 2 || !basisPoints) return [];
  return (policy === 'ALL' ? students : students.slice(1)).map(([studentId, item]) => ({
    studentId, student: item.student, amount: -Number((BigInt(item.amount) * BigInt(basisPoints) + 5000n) / 10000n),
    reason: `Sibling discount (${basisPoints / 100}%)`
  })).filter(item => item.amount !== 0);
}

@Injectable()
export class BillingService {
  constructor(private readonly db: PrismaService, private readonly tuition: TuitionService) {}

  write<T>(org: string, body: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await lockOrganizationRow(tx, org);
      return body(tx);
    }, {isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 90000});
  }

  read<T>(body: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(body, {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 90000});
  }

  async configuration(tx: Tx, org: string) {
    const [organization, stored] = await Promise.all([
      tx.organization.findUniqueOrThrow({where: {id: org}, select: {name: true, timezone: true, currency: true}}),
      tx.billingSettings.findUnique({where: {organizationId: org}})
    ]);
    const settings: BillingSettings = stored ?? {organizationId: org, currency: organization.currency ?? 'USD', frequency: 1,
      leadDays: 0, dueDays: 14, siblingBasisPoints: 0, siblingPolicy: 'ADDITIONAL', zelleRecipient: '', zelleMemo: '', automaticFrom: null, lastGeneratedOn: null};
    return {organization, settings, today: localDate(new Date(), organization.timezone)};
  }

  async saveSettings(scope: Scope, dto: SettingsDto) {
    return this.write(scope.org, async tx => {
      const {settings, today} = await this.configuration(tx, scope.org);
      const {automatic, ...fields} = dto;
      const data = {...fields, currency: validCurrency(dto.currency), zelleRecipient: dto.zelleRecipient.trim(), zelleMemo: dto.zelleMemo.trim(),
        automaticFrom: automatic ? settings.automaticFrom ?? today : null, lastGeneratedOn: automatic && settings.automaticFrom ? settings.lastGeneratedOn : null};
      const result = await tx.billingSettings.upsert({where: {organizationId: scope.org}, create: {...data, organizationId: scope.org}, update: data});
      await audit(tx, scope, 'SETTINGS_CHANGED', scope.org, {before: settings, after: result});
      return result;
    });
  }

  async price(scope: Scope, groupId: string, dto: PriceDto) {
    return this.write(scope.org, async tx => {
      const group = await tx.classGroup.findFirst({where: {id: groupId, organizationId: scope.org}});
      if (!group) throw new NotFoundException('Class group not found.');
      const {settings} = await this.configuration(tx, scope.org);
      const effectiveFrom = calendarDate(dto.effectiveFrom);
      const versions = await this.prices(tx, scope.org, groupId);
      const previous = latestPrice(versions.filter(item => +item.effectiveFrom !== +effectiveFrom), effectiveFrom);
      const frequency = dto.frequency ?? settings.frequency;
      const previousFrequency = previous?.frequency ?? settings.frequency;
      if (previous && ((previousFrequency !== frequency && (+period(effectiveFrom, previousFrequency).start !== +effectiveFrom ||
        +period(effectiveFrom, frequency).start !== +effectiveFrom)) ||
        (previous.mode !== dto.mode && +period(effectiveFrom, frequency).start !== +effectiveFrom) ||
        (dto.mode === 'FIXED' && +period(effectiveFrom, frequency).start !== +effectiveFrom))) {
        throw new BadRequestException('Start fixed-price changes at a billing boundary and frequency changes at a boundary shared by both frequencies.');
      }
      const key = {organizationId: scope.org, groupId, effectiveFrom};
      const data = {frequency: dto.frequency ?? null, mode: dto.mode, amount: dto.amount};
      const result = await tx.billingPrice.upsert({where: {organizationId_groupId_effectiveFrom: key}, create: {...key, ...data}, update: data});
      await audit(tx, scope, 'PRICE_CHANGED', result.id, {before: versions.find(item => +item.effectiveFrom === +effectiveFrom) ?? null, after: result});
      return result;
    });
  }

  async rateAdjustment(scope: Scope, groupId: string, dto: RateAdjustmentDto) {
    return this.write(scope.org, async tx => {
      if (!await tx.enrollment.findFirst({where: {id: dto.enrollmentId, organizationId: scope.org, classGroupId: groupId}})) {
        throw new NotFoundException('Enrollment not found.');
      }
      const key = {organizationId: scope.org, enrollmentId: dto.enrollmentId, effectiveFrom: calendarDate(dto.effectiveFrom)};
      const where = {organizationId_enrollmentId_effectiveFrom: key};
      const before = await tx.billingRateAdjustment.findUnique({where});
      const data = {amount: dto.amount, reason: requiredText(dto.reason)};
      const after = await tx.billingRateAdjustment.upsert({where, create: {...key, ...data}, update: data});
      await audit(tx, scope, 'ENROLLMENT_RATE_CHANGED', after.id, {before, after});
      return after;
    });
  }

  prices(tx: Tx, org: string, groupId?: string) {
    return tx.billingPrice.findMany({where: {organizationId: org, groupId}, orderBy: {effectiveFrom: 'desc'}});
  }

  async group(org: string, groupId: string) {
    return this.read(async tx => {
      const {settings, today} = await this.configuration(tx, org);
      if (!await tx.classGroup.findFirst({where: {id: groupId, organizationId: org}})) {
        throw new NotFoundException('Class group not found.');
      }
      const prices = await this.prices(tx, org, groupId);
      const enrollments = await tx.enrollment.findMany({where: {organizationId: org, classGroupId: groupId},
        select: {id: true, endedAt: true, student: {select: {firstName: true, lastName: true}}}});
      const rates = await tx.billingRateAdjustment.findMany({where: {organizationId: org, enrollmentId: {in: enrollments.map(item => item.id)}}, orderBy: {effectiveFrom: 'desc'}});
      const history = await tx.billingAudit.findMany({
        where: {organizationId: org, subjectId: {in: [...prices.map(price => price.id), ...rates.map(rate => rate.id)]}},
        orderBy: {createdAt: 'desc'}, take: 100
      });
      return {prices, enrollments, rates, history, currency: settings.currency, today: dateKey(today),
        upcoming: dateKey(period(today, latestPrice(prices, today)?.frequency ?? settings.frequency).next)};
    });
  }

  async preview(org: string, groupId: string, date: Date) {
    return this.read(async tx => {
      const {settings, organization} = await this.configuration(tx, org);
      const prices = await this.prices(tx, org, groupId);
      const reference = period(date, 1).start;
      const frequency = (latestPrice(prices, reference) ?? prices.at(-1))?.frequency ?? settings.frequency;
      const cycle = period(date, frequency);
      const openingPrice = latestPrice(prices, cycle.start);
      const pricing = prices.filter(price => price.id === openingPrice?.id || (price.effectiveFrom > cycle.start && price.effectiveFrom <= cycle.end)).reverse();
      return {...await this.tuition.calculate(tx, org, groupId, cycle.start, frequency, organization.timezone, prices), pricing, currency: settings.currency};
    });
  }

  async accounts(org: string) {
    return this.read(async tx => {
      const [accounts, students, guardians] = await Promise.all([
        tx.billingAccount.findMany({where: {organizationId: org}, include: {students: true, viewers: true}, orderBy: {name: 'asc'}}),
        tx.student.findMany({where: {organizationId: org}, select: {id: true, firstName: true, lastName: true}, orderBy: {lastName: 'asc'}}),
        tx.guardian.findMany({where: {organizationId: org}, select: {id: true, firstName: true, lastName: true, links: {select: {studentId: true}}}, orderBy: {lastName: 'asc'}})
      ]);
      return {accounts, students, guardians};
    });
  }

  async saveAccount(scope: Scope, dto: BillingAccountDto, id?: string) {
    return this.write(scope.org, async tx => {
      const before = id ? await tx.billingAccount.findFirst({where: {id, organizationId: scope.org}, include: {students: true, viewers: true}}) : null;
      if (id && !before) throw new NotFoundException('Billing account not found.');
      const ids = [...new Set([dto.responsibleId, ...dto.viewerIds])];
      const students = await tx.student.count({where: {organizationId: scope.org, id: {in: dto.studentIds}}});
      const guardians = await tx.guardian.count({where: {organizationId: scope.org, id: {in: ids}, links: {some: {studentId: {in: dto.studentIds}}}}});
      if (students !== dto.studentIds.length || guardians !== ids.length) throw new BadRequestException('Select organization students and their linked guardians.');
      const conflict = await tx.billingStudent.findFirst({where: {
        organizationId: scope.org, studentId: {in: dto.studentIds}, ...(id ? {accountId: {not: id}} : {})
      }});
      if (conflict) throw new ConflictException('A selected student already belongs to another billing account.');
      const name = requiredText(dto.name);
      const account = before
        ? await tx.billingAccount.update({where: {id: before.id}, data: {name, responsibleId: dto.responsibleId}})
        : await tx.billingAccount.create({data: {organizationId: scope.org, name, responsibleId: dto.responsibleId}});
      const subject = {organizationId: scope.org, accountId: account.id};
      await tx.billingStudent.deleteMany({where: subject});
      await tx.billingViewer.deleteMany({where: subject});
      await tx.billingStudent.createMany({data: dto.studentIds.map(studentId => ({...subject, studentId}))});
      await tx.billingViewer.createMany({data: dto.viewerIds.map(guardianId => ({...subject, guardianId}))});
      await audit(tx, scope, 'BILLING_ACCOUNT_CHANGED', account.id, {before, after: {...account, studentIds: dto.studentIds, viewerIds: dto.viewerIds}});
      return account;
    });
  }

  async calculateRun(tx: Tx, org: string, run: Date, accountId?: string, since?: Date) {
    const {organization, settings} = await this.configuration(tx, org);
    const [accounts, versions, existing, guardians] = await Promise.all([
      tx.billingAccount.findMany({where: {organizationId: org, id: accountId}, include: {students: true}}),
      this.prices(tx, org),
      tx.billingCharge.findMany({where: {organizationId: org, endsOn: {gte: addDays(since ?? run, -366)}}, select: {studentId: true, groupId: true, startsOn: true, endsOn: true}}),
      tx.guardian.findMany({where: {organizationId: org}, select: {id: true, firstName: true, lastName: true}})
    ]);
    if (accountId && !accounts.length) throw new NotFoundException('Billing account not found.');
    const owner = new Map(accounts.flatMap(account => account.students.map(student => [student.studentId, account.id] as const)));
    if (!owner.size) return {drafts: [], warnings: []};
    const byGroup = new Map<string, BillingPrice[]>();
    for (const price of versions) byGroup.set(price.groupId, [...(byGroup.get(price.groupId) ?? []), price]);
    const drafts = new Map<string, Draft>();
    const warnings: string[] = [];
    const through = addDays(run, settings.leadDays);
    const lower = since ? addDays(since, settings.leadDays) : through;
    for (const [groupId, prices] of byGroup) {
      for (let cursor = period(lower, 1).start; cursor <= through; cursor = period(cursor, 1).next) {
        const price = latestPrice(prices, cursor) ?? prices.at(-1);
        if (!price) continue;
        const frequency = price.frequency ?? settings.frequency;
        const cycle = period(cursor, frequency);
        if ((since && +cycle.start !== +cursor) || cycle.end < price.effectiveFrom) continue;
        if (since && cycle.start < lower) continue;
        const scheduledRun = addDays(cycle.start, -settings.leadDays);
        const runDate = since ? scheduledRun : run;
        const calculation = await this.tuition.calculate(tx, org, groupId, cycle.start, frequency, organization.timezone, prices);
        const eligible = calculation.lines.filter(line => owner.has(line.studentId) && line.amount > 0);
        if (calculation.enrolledStudentIds.some(id => owner.has(id))) warnings.push(...calculation.warnings.map(w => `${calculation.group} · ${w}`));
        for (const line of eligible) {
          const familyId = owner.get(line.studentId)!;
          const duplicate = existing.find(charge => charge.studentId === line.studentId && charge.groupId === groupId &&
            charge.startsOn <= cycle.end && charge.endsOn >= cycle.start);
          if (duplicate) continue;
          const account = accounts.find(item => item.id === familyId)!;
          const responsible = guardians.find(item => item.id === account.responsibleId);
          const key = `${familyId}:${dateKey(runDate)}`;
          const draft = drafts.get(key) ?? {
            accountId: familyId, runDate, dueDate: addDays(cycle.start, settings.dueDays), currency: settings.currency, total: 0,
            details: {organization: organization.name, family: account.name, responsible: responsible ? `${responsible.firstName} ${responsible.lastName}` : '',
              tuition: [], discounts: [], zelleRecipient: settings.zelleRecipient, zelleMemo: settings.zelleMemo}
          };
          draft.details.tuition.push(line);
          drafts.set(key, draft);
        }
      }
    }
    for (const draft of drafts.values()) {
      draft.details.discounts = siblingDiscounts(draft.details.tuition, settings.siblingBasisPoints, settings.siblingPolicy);
      draft.total = exactTotal([...draft.details.tuition, ...draft.details.discounts].reduce((total, row) => total + row.amount, 0));
    }
    return {drafts: [...drafts.values()], warnings};
  }

  async generate(scope: Scope, run: Date, accountId?: string) {
    return this.write(scope.org, async tx => {
      const {today} = await this.configuration(tx, scope.org);
      if (run > today) throw new BadRequestException('Preview future runs until their generation date.');
      return this.persistRun(tx, scope, run, accountId);
    });
  }

  async automatic(org: string) {
    return this.write(org, async tx => {
      const {settings, today} = await this.configuration(tx, org);
      if (!settings.automaticFrom || (settings.lastGeneratedOn && settings.lastGeneratedOn >= today)) return;
      const since = settings.lastGeneratedOn ? addDays(settings.lastGeneratedOn, 1) : settings.automaticFrom;
      const through = new Date(Math.min(+today, +addDays(since, 30)));
      await this.persistRun(tx, {org, actor: null}, through, undefined, since);
      await tx.billingSettings.update({where: {organizationId: org}, data: {lastGeneratedOn: through}});
    });
  }

  private async persistRun(tx: Tx, scope: Scope, run: Date, accountId?: string, since?: Date) {
    const {drafts, warnings} = await this.calculateRun(tx, scope.org, run, accountId, since);
    const {settings} = await this.configuration(tx, scope.org);
    this.tuition.assertResolved(warnings);
    const ids: string[] = [];
    for (const draft of drafts) {
      const identity = draft.details.tuition.map(line => [line.studentId, line.groupId, line.start]).sort();
      const generationKey = 'tuition:' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
      const existing = await tx.billingInvoice.findFirst({where: {
        organizationId: scope.org, accountId: draft.accountId, runDate: draft.runDate, currency: draft.currency,
        issuedAt: null, voidedAt: null, generationKey: {startsWith: 'tuition:'}
      }});
      let invoice;
      if (existing) {
        const before = existing.details as unknown as Snapshot;
        const tuition = [...before.tuition, ...draft.details.tuition];
        const discounts = siblingDiscounts(tuition, settings.siblingBasisPoints, settings.siblingPolicy);
        const details = {...before, tuition, discounts, reviewedMidPeriod: false};
        const total = exactTotal([...tuition, ...discounts, ...(existing.manual as unknown as ManualLineDto[])]
          .reduce((sum, line) => sum + line.amount, 0));
        invoice = await tx.billingInvoice.update({where: {id: existing.id}, data: {details: json(details), total}});
      } else {
        invoice = await tx.billingInvoice.create({data: {
          organizationId: scope.org, accountId: draft.accountId, runDate: draft.runDate, currency: draft.currency,
          generationKey, dueDate: draft.dueDate, total: draft.total, details: json(draft.details)
        }});
      }
      await tx.billingCharge.createMany({data: draft.details.tuition.map(line => ({
        organizationId: scope.org, accountId: draft.accountId, invoiceId: invoice.id, studentId: line.studentId,
        groupId: line.groupId, startsOn: calendarDate(line.start), endsOn: calendarDate(line.end)
      }))});
      await audit(tx, scope, existing ? 'DRAFT_CONSOLIDATED' : 'DRAFT_GENERATED', invoice.id, {runDate: draft.runDate, total: invoice.total, charges: identity});
      ids.push(invoice.id);
    }
    return {invoiceIds: ids};
  }
}
