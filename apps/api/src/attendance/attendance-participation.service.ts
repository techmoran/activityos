import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException, Injectable } from '@nestjs/common';
import { AttendanceStatus, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AttendanceRosterResolverService } from './attendance-roster-resolver.service';

type Tx = Prisma.TransactionClient;
type Session = { id: string; classGroupId: string; startsAt: Date };
type Sheet = { id: string; status: string; revision: number };
type MakeUpRow = { id: string; studentId: string; bookingId: string; status: AttendanceStatus | null; active: boolean; student: { id: string; firstName: string; lastName: string } };
const conflict = (reasonCode: string, message: string) => new ConflictException({ reasonCode, message, fields: { roster: message } });

/** No writes on inspect. All mutation callers first own the shared organization lock. */
@Injectable()
export class AttendanceParticipationService {
  constructor(private readonly resolver: AttendanceRosterResolverService) {}

  async inspect(tx: Tx, org: string, session: Session, sheet: Sheet) {
    const [schema] = await tx.$queryRaw<Array<{ ready: boolean; bookingsReady: boolean }>>`SELECT to_regclass('public.make_up_attendance_records') IS NOT NULL ready, to_regclass('public.make_up_bookings') IS NOT NULL AS "bookingsReady"`;
    const regular = sheet.status === 'SUBMITTED' ? [] : await this.resolver.resolve(tx, org, session.classGroupId, session.startsAt, session.id);
    const saved = await tx.attendanceRecord.findMany({ where: { organizationId: org, attendanceSheetId: sheet.id }, select: { studentId: true, enrollmentId: true } });
    const bookings = schema.bookingsReady ? await tx.$queryRaw<Array<{ id: string; studentId: string;regularEnrollmentId:string|null }>>`
      SELECT b.id,b.student_id AS "studentId",b.regular_enrollment_id AS "regularEnrollmentId" FROM make_up_bookings b
      WHERE b.organization_id=${org}::uuid AND b.status='CONFIRMED'
      AND b.destination_class_group_id=${session.classGroupId}::uuid
      AND make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id)=${session.id}::uuid
      ORDER BY b.id` : [];
    if (bookings.length && !schema.ready) throw new ServiceUnavailableException({ reasonCode: 'MAKE_UP_ATTENDANCE_FOUNDATION_PENDING', message: 'Make-up attendance requires the approved attendance participation migration.' });
    const makeUp = schema.ready ? await tx.$queryRaw<MakeUpRow[]>`
      SELECT m.id,m.student_id AS "studentId",m.booking_id AS "bookingId",m.status,m.active,
      json_build_object('id',s.id,'firstName',s.first_name,'lastName',s.last_name) student
      FROM make_up_attendance_records m JOIN students s ON s.id=m.student_id AND s.organization_id=m.organization_id
      WHERE m.organization_id=${org}::uuid AND m.attendance_sheet_id=${sheet.id}::uuid ORDER BY s.last_name,s.first_name,m.id` : [];
    const conflicts = saved.filter(r => sheet.status !== 'SUBMITTED' && !regular.some(e => e.studentId === r.studentId && e.id === r.enrollmentId))
      .map(r => ({ reasonCode: 'HISTORICAL_ENROLLMENT_CONFLICT', studentId: r.studentId, message: 'A saved enrollment identity no longer matches this session roster. Manual review is required; no saved record was replaced.' }));
    const regularStudents = new Set([...regular.map(e => e.studentId), ...saved.map(e => e.studentId)]);
    for (const b of bookings) if ((regularStudents.has(b.studentId)&&!b.regularEnrollmentId) || bookings.filter(other => other.studentId === b.studentId).length > 1) conflicts.push({ reasonCode: 'DUPLICATE_PARTICIPATION', studentId: b.studentId, message: 'This student has both regular enrollment and a make-up booking. Resolve the participation conflict before continuing.' });
    const keys = [...regular.map(e => 'REGULAR_ENROLLMENT:' + e.id), ...bookings.map(b => 'MAKE_UP_BOOKING:' + b.id)].sort();
    const rosterVersion = createHash('sha256').update(JSON.stringify({ session: session.id, startsAt: session.startsAt.toISOString(), keys })).digest('hex');
    const savedKeys = [...saved.map(r => 'REGULAR_ENROLLMENT:' + r.enrollmentId), ...makeUp.filter(m => m.active).map(m => 'MAKE_UP_BOOKING:' + m.bookingId),...bookings.filter(b=>b.regularEnrollmentId&&saved.some(r=>r.enrollmentId===b.regularEnrollmentId&&r.studentId===b.studentId)).map(b=>'MAKE_UP_BOOKING:'+b.id)].sort();
    return { ready: schema.ready, regular, bookings, makeUp, conflicts, rosterVersion, rosterChanged: JSON.stringify(keys) !== JSON.stringify(savedKeys) };
  }

  assertGuard(state: Awaited<ReturnType<AttendanceParticipationService['inspect']>>, authorized: boolean) {
    if ((state.bookings.length || state.makeUp.length) && !authorized) throw new ForbiddenException({ reasonCode: 'BOOKING_ADMIN_AUTHORIZATION_REQUIRED', message: 'Make-up attendance requires explicitly enabled local development administration.' });
  }

  assertCurrent(state: Awaited<ReturnType<AttendanceParticipationService['inspect']>>, sheet: Sheet, token?: string, revision?: number) {
    if (state.conflicts.length) throw conflict('HISTORICAL_ROSTER_CONFLICT', state.conflicts[0].message);
    if (state.rosterChanged) throw conflict('ROSTER_CHANGED', 'The roster changed. Refresh and synchronize the roster before continuing. Saved choices are preserved.');
    if ((token !== undefined && token !== state.rosterVersion) || (revision !== undefined && revision !== sheet.revision)) throw conflict('STALE_ROSTER_VERSION', 'Attendance changed elsewhere. Refresh before continuing.');
    if ((state.bookings.length || state.makeUp.length) && (token === undefined || revision === undefined)) throw conflict('ROSTER_VERSION_REQUIRED', 'Refresh attendance to obtain the current roster version before saving or submitting.');
  }

  /** Explicit initialize/synchronize only. Never replaces or deletes saved regular identities. */
  async synchronize(tx: Tx, org: string, session: Session, sheet: Sheet, authorized: boolean) {
    const state = await this.inspect(tx, org, session, sheet);
    this.assertGuard(state, authorized);
    if (state.conflicts.length) throw conflict('HISTORICAL_ROSTER_CONFLICT', state.conflicts[0].message);
    if (sheet.status !== 'DRAFT') return;
    let changed = false;
    for (const r of state.makeUp.filter(m => m.active && !state.bookings.some(b => b.id === m.bookingId))) {
      await tx.$executeRaw`UPDATE make_up_attendance_records SET active=false,updated_at=clock_timestamp() WHERE id=${r.id}::uuid AND organization_id=${org}::uuid`;
      await this.event(tx, org, sheet.id, r.id, 'REMOVED', r.status, r.status);
      changed = true;
    }
    const existing = await tx.attendanceRecord.findMany({ where: { organizationId: org, attendanceSheetId: sheet.id }, select: { enrollmentId: true } });
    for (const e of state.regular.filter(e => !existing.some(r => r.enrollmentId === e.id))) {
      await tx.attendanceRecord.create({ data: { organizationId: org, attendanceSheetId: sheet.id, classSessionId: session.id, classGroupId: session.classGroupId, studentId: e.studentId, enrollmentId: e.id } });
      changed = true;
    }
    for (const b of state.bookings.filter(b => !b.regularEnrollmentId&&!state.makeUp.some(r => r.bookingId === b.id))) {
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO make_up_attendance_records(id,organization_id,attendance_sheet_id,class_session_id,class_group_id,student_id,booking_id)
       VALUES(${id}::uuid,${org}::uuid,${sheet.id}::uuid,${session.id}::uuid,${session.classGroupId}::uuid,${b.studentId}::uuid,${b.id}::uuid)`;
      await this.event(tx, org, sheet.id, id, 'INITIALIZED', null, null);
      changed = true;
    }
    if (changed) {
      await tx.attendanceSheet.update({ where: { id: sheet.id }, data: { revision: { increment: 1 } } });
      await tx.attendanceEvent.create({ data: { organizationId: org, attendanceSheetId: sheet.id, eventType: 'ROSTER_INITIALIZED', reason: 'Explicit roster synchronization; saved enrollment identities and marks preserved.', actorId: null } });
    }
  }

  async update(tx: Tx, org: string, sheet: Sheet, state: Awaited<ReturnType<AttendanceParticipationService['inspect']>>, updates: Array<{ recordId: string; status: AttendanceStatus | null }>) {
    let changed = 0;
    for (const u of updates) {
      const r = state.makeUp.find(r => r.id === u.recordId && r.active);
      if (!r) throw new BadRequestException({ message: 'Invalid attendance participant.', fields: { updates: 'Use active participant IDs from this roster.' } });
      if (r.status === u.status) continue;
      await tx.$executeRaw`UPDATE make_up_attendance_records SET status=${u.status}::"AttendanceStatus",updated_at=clock_timestamp() WHERE id=${r.id}::uuid AND organization_id=${org}::uuid`;
      await this.event(tx, org, sheet.id, r.id, r.status === null ? 'MARKED' : 'CORRECTED', r.status, u.status);
      changed++;
    }
    return changed;
  }
  async submitEvents(tx: Tx, org: string, sheet: Sheet, state: Awaited<ReturnType<AttendanceParticipationService['inspect']>>) {
    const active = state.makeUp.filter(m => m.active);
    if (active.some(m => m.status === null)) throw new BadRequestException({ message: 'Mark all make-up participants before submitting.', fields: { status: 'Make-up participants are still unmarked.' } });
    for (const r of active) await this.event(tx, org, sheet.id, r.id, 'SUBMITTED', r.status, r.status);
  }
  private async event(tx: Tx, org: string, sheet: string, record: string, type: string, previous: AttendanceStatus | null, next: AttendanceStatus | null) {
    await tx.$executeRaw`INSERT INTO make_up_attendance_events(id,organization_id,attendance_sheet_id,attendance_record_id,event_type,previous_status,new_status)
     VALUES(${randomUUID()}::uuid,${org}::uuid,${sheet}::uuid,${record}::uuid,${type},${previous}::"AttendanceStatus",${next}::"AttendanceStatus")`;
  }
}
