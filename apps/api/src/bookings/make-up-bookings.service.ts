import { assertOpenDate } from '../billing/billing-calendar';
import { assertParentStudent } from '../parent/student-grant';
import { requestIdentity } from '../identity/request-context';
import {recordApproval} from '../common/admin-approval';
import { BookingCancellationService } from './booking-cancellation.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { PrismaService } from '../prisma/prisma.service';
import { getCalendarDates } from '../class-sessions/session-time';
import { confirmMakeUpBooking } from './make-up-booking.domain';
import { CancelMakeUpBookingDto, ConfirmMakeUpBookingDto, EligibleMakeUpSessionsDto, ListMakeUpBookingsDto } from './make-up-booking.dto';

type Tx = Prisma.TransactionClient;
type Credit = { id:string; student_id:string; class_group_id:string; expires_at:Date };
type PersonView = { id:string; firstName:string; lastName:string };
type OccurrenceView = { rootSessionId:string; recurringScheduleId:string|null; sourceOccurrenceDate:string|null };
type SessionView = { location?:string|null; id:string; sessionDate:string; startsAt:string; endsAt:string; timeZone:string; status:string; startTime?:string; endTime?:string; instructor?:PersonView };
type BookingEventView = { id:string; type:string; occurredAt:string; reason:string|null; evidence:Prisma.JsonValue };
type BookingLedgerView = { id:string; transactionType:string; quantity:number; occurredAt:string; bookingEventId:string; consumptionId:string|null; reason:string|null };
type CancellationMetadata = { studentCancellationAllowed:boolean; blockedReason:string|null; evaluatedAt:string; studentCutoffAt:string; studentRefundEligible:boolean; providerRefundEligible:boolean; restorationWouldExpire:boolean; cancelledAt:string|null; reason:string|null; metadataOnly:true };
export type BookingView = {
  id:string; status:string; confirmedAt:string; student:PersonView;
  credit:{id:string;issuedAt:string;expiresAt:string}; classGroup:{id:string;name:string};
  occurrence:OccurrenceView; confirmedSession:SessionView; currentSession:SessionView;
  cancellation:CancellationMetadata; events?:BookingEventView[]; ledger?:BookingLedgerView[];
};
type EligibleSession = { session:SessionView & {classGroup:{id:string;name:string}}; occurrence:OccurrenceView; compatibilityId:string|null; capacity:{limit:number;occupied:number;remaining:number} };
const conflict=(reasonCode:string,message:string)=>new ConflictException({reasonCode,message});
const normalize=(s:string)=>s.toLowerCase();

@Injectable()
export class MakeUpBookingsService {
  constructor(private readonly prisma:PrismaService,private readonly organization:DemoOrganizationService,private readonly cancellation:BookingCancellationService) {}
  private async run<T>(write:boolean,work:(tx:Tx,org:string)=>Promise<T>):Promise<T>{
    const org=await this.organization.getId();
    return this.prisma.$transaction(async tx=>{
      if(!write)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      const [schema]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT
        to_regclass('public.make_up_bookings') IS NOT NULL AND to_regclass('public.absence_eligibility_decisions') IS NOT NULL AND to_regclass('public.make_up_booking_events') IS NOT NULL
        AND to_regclass('public.class_group_make_up_compatibilities') IS NOT NULL
        AND to_regprocedure('public.lock_make_up_booking_subject(uuid,uuid,uuid,uuid,uuid,uuid)') IS NOT NULL
        AND to_regprocedure('public.make_up_credit_available_quantity(uuid,uuid,timestamp with time zone)') IS NOT NULL AS ready`;
      if(!schema.ready)throw new ServiceUnavailableException({reasonCode:'BOOKING_FOUNDATION_PENDING',message:'Make-up booking is unavailable until its approved database foundation is deployed.'});
      if(write)await lockOrganizationRow(tx,org);
      await assertParentStudent(tx, org);
      return work(tx,org);
    },{isolationLevel:write?Prisma.TransactionIsolationLevel.ReadCommitted:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
  }
  private async clock(tx:Tx){const [r]=await tx.$queryRaw<Array<{now:string}>>`SELECT credit_command_now()::text AS now`;return r.now;}
  private async subject(tx:Tx,org:string,studentId:string,creditId:string):Promise<Credit>{
    const student=await tx.student.findFirst({where:{id:studentId,organizationId:org},select:{id:true,status:true}});
    if(!student)throw new NotFoundException('Student not found');
    const [credit]=await tx.$queryRaw<Credit[]>`SELECT id,student_id,class_group_id,expires_at FROM make_up_credits WHERE id=${creditId}::uuid AND organization_id=${org}::uuid AND student_id=${studentId}::uuid`;
    if(!credit)throw new NotFoundException('Credit not found');
    if(student.status!=='ACTIVE')throw conflict('STUDENT_INACTIVE','Only active students can make a new booking.');
    return credit;
  }
  private async available(tx:Tx,org:string,creditId:string,asOf:string){
    const [r]=await tx.$queryRaw<Array<{available:bigint}>>`SELECT make_up_credit_available_quantity(${creditId}::uuid,${org}::uuid,${asOf}::timestamptz) available`;
    if(Number(r.available)!==1)throw conflict('CREDIT_UNAVAILABLE','This credit has expired, is consumed, or is otherwise unavailable.');
  }
  private page(page:number,pageSize:number,total:number){const totalPages=Math.ceil(total/pageSize);return {page:Math.min(page,Math.max(1,totalPages)),pageSize,totalRecords:total,totalPages};}
  private async dateRange(tx:Tx,org:string,q:EligibleMakeUpSessionsDto,asOf:string){
    const [dates]=await tx.$queryRaw<Array<{today:string}>>`SELECT (${asOf}::timestamptz AT TIME ZONE timezone)::date::text today FROM organizations WHERE id=${org}::uuid`;
    const from=q.fromDate??dates.today;
    const date=new Date(from+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+55);
    const to=q.toDate??date.toISOString().slice(0,10);
    try{getCalendarDates(from,to,'UTC',56);}catch{throw new BadRequestException({message:'Choose valid local dates in order, spanning no more than 56 calendar days.',fields:{toDate:'Use a range of 1–56 local calendar days.'}});}
    return {from,to};
  }
  private candidates(org:string,student:string,sourceGroup:string,creditId:string,asOf:string,from:string,to:string){
    return Prisma.sql`WITH candidates AS MATERIALIZED (
      SELECT s.*,g.name group_name,LEAST(g.capacity,COALESCE(s.capacity_limit,g.capacity)) capacity,NULL::uuid compatibility_id,i.first_name instructor_first_name,i.last_name instructor_last_name,
        make_up_root_session(s.id,s.organization_id,s.class_group_id) root_id
      FROM class_sessions s JOIN class_groups g ON g.id=s.class_group_id AND g.organization_id=s.organization_id AND g.status='ACTIVE'
      JOIN instructors i ON i.id=s.instructor_id AND i.organization_id=s.organization_id
      WHERE s.class_group_id=${sourceGroup}::uuid AND s.accept_make_up_bookings AND s.organization_id=${org}::uuid AND s.status='SCHEDULED' AND s.starts_at>${asOf}::timestamptz
        AND s.session_date BETWEEN ${from}::date AND ${to}::date
        AND s.ends_at<=(SELECT expires_at FROM make_up_credits WHERE id=${creditId}::uuid AND organization_id=${org}::uuid)
        AND NOT EXISTS(SELECT 1 FROM attendance_sheets a WHERE a.organization_id=${org}::uuid AND a.class_session_id=s.id AND a.status='SUBMITTED')
        AND NOT EXISTS(SELECT 1 FROM class_sessions child WHERE child.organization_id=${org}::uuid AND child.rescheduled_from_session_id=s.id)
    ), evaluated AS MATERIALIZED (
      SELECT c.*,root.recurring_schedule_id root_schedule_id,root.source_occurrence_date root_date,
        make_up_occupied_seats(${org}::uuid,c.class_group_id,c.root_id,c.starts_at)::int occupied
      FROM candidates c JOIN class_sessions root ON root.id=c.root_id AND root.organization_id=${org}::uuid AND root.class_group_id=c.class_group_id
      WHERE (notice_destination_decision(${org}::uuid,${creditId}::uuid,c.id,${asOf}::timestamptz)->>'eligible')::boolean
        AND (root.recurring_schedule_id IS NULL OR root.source_occurrence_date IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM make_up_bookings b WHERE b.organization_id=${org}::uuid AND b.student_id=${student}::uuid AND b.occurrence_root_session_id=c.root_id AND b.status='CONFIRMED')
    )`;
  }
  async eligible(q:EligibleMakeUpSessionsDto){return this.run(false,async(tx,org)=>{
    await assertParentStudent(tx, org, q.studentId);
    const credit=await this.subject(tx,org,q.studentId,q.creditId),asOf=await this.clock(tx);await this.available(tx,org,credit.id,asOf);
    // The simplified picker spans this credit’s remaining lifetime; legacy date filters retain their 56-day contract.
    const {from,to}=q.range==='credit'?(await tx.$queryRaw<Array<{from:string;to:string}>>`SELECT (${asOf}::timestamptz AT TIME ZONE timezone)::date::text "from",(${credit.expires_at}::timestamptz AT TIME ZONE timezone)::date::text "to" FROM organizations WHERE id=${org}::uuid`)[0]:await this.dateRange(tx,org,q,asOf),cte=this.candidates(org,q.studentId,credit.class_group_id,credit.id,asOf,from,to);
    const [count]=await tx.$queryRaw<Array<{total:number}>>(Prisma.sql`${cte} SELECT count(*)::int total FROM evaluated WHERE occupied<capacity OR (occupied=capacity AND is_regular_participant(${org}::uuid,${q.studentId}::uuid,class_group_id,attendance_section_id,starts_at))`);
    const pagination=this.page(q.page,q.pageSize,count.total),direction=q.sortOrder==='desc'?Prisma.sql`DESC`:Prisma.sql`ASC`;
    const rows=await tx.$queryRaw<Array<{item:EligibleSession}>>(Prisma.sql`${cte} SELECT jsonb_build_object(
      'session',jsonb_build_object('id',id,'classGroup',jsonb_build_object('id',class_group_id,'name',group_name),'instructor',jsonb_build_object('id',instructor_id,'firstName',instructor_first_name,'lastName',instructor_last_name),'level',(SELECT l.name FROM class_group_level_versions v JOIN class_levels l ON l.id=v.level_id WHERE v.organization_id=${org}::uuid AND v.class_group_id=evaluated.class_group_id AND tstzrange(v.effective_from,v.effective_to,'[)') @> evaluated.starts_at),'location',location,'sessionDate',session_date,'startTime',start_time,'endTime',end_time,'timeZone',time_zone,'startsAt',starts_at,'endsAt',ends_at,'status',status),
      'occurrence',jsonb_build_object('rootSessionId',root_id,'recurringScheduleId',root_schedule_id,'sourceOccurrenceDate',root_date),
      'regularSeat',is_regular_participant(${org}::uuid,${q.studentId}::uuid,class_group_id,attendance_section_id,starts_at),'attendanceSectionId',attendance_section_id,'attendanceSectionName',(SELECT name FROM attendance_sections WHERE id=attendance_section_id),'compatibilityId',compatibility_id,'capacity',jsonb_build_object('limit',capacity,'occupied',occupied,'remaining',capacity-occupied)) item
      FROM evaluated WHERE occupied<capacity OR (occupied=capacity AND is_regular_participant(${org}::uuid,${q.studentId}::uuid,class_group_id,attendance_section_id,starts_at)) ORDER BY starts_at ${direction},id ${direction} LIMIT ${q.pageSize} OFFSET ${(pagination.page-1)*q.pageSize}`);
    let emptyReason:string|undefined;
    if(count.total===0){
      const same=await tx.$queryRaw<Array<{decision:{reasons:string[]}}>>`SELECT notice_destination_decision(${org}::uuid,${credit.id}::uuid,s.id,${asOf}::timestamptz) decision FROM class_sessions s WHERE s.organization_id=${org}::uuid AND s.class_group_id=${credit.class_group_id}::uuid AND s.status='SCHEDULED' AND s.starts_at>${asOf}::timestamptz AND s.session_date BETWEEN ${from}::date AND ${to}::date AND NOT EXISTS(SELECT FROM attendance_sheets sh WHERE sh.class_session_id=s.id AND sh.status='SUBMITTED') AND NOT EXISTS(SELECT FROM make_up_credits mc JOIN absence_requests a ON a.id=mc.absence_request_id WHERE mc.id=${credit.id}::uuid AND notice_source_root(a)=make_up_root_session(s.id,s.organization_id,s.class_group_id)) ORDER BY s.starts_at,s.id LIMIT 10`;
      if(same.some(x=>(x.decision.reasons??[]).includes('SESSION_NOT_ACCEPTING_MAKE_UPS')))emptyReason='No eligible sessions currently accept make-up bookings. Enable Accept make-up bookings on an eligible session in this Class Group.';
      if(!emptyReason)emptyReason='No eligible sessions in this Class Group currently accept make-up bookings.';}
    return {data:rows.map(r=>r.item),pagination,...(emptyReason?{emptyReason}:{}),eligibility:{studentId:normalize(q.studentId),creditId:credit.id,asOf,originalExpiresAt:credit.expires_at,fromDate:from,toDate:to,advisory:true,persistedOnly:true}};
  });}
  async confirm(dto:ConfirmMakeUpBookingDto){return this.run(true,async(tx,org)=>{
    await assertParentStudent(tx, org, dto.studentId);
    const [prior]=await tx.$queryRaw<Array<{booking_id:string;student_id:string;credit_id:string;confirmed_session_id:string;compatibility_id:string|null;event_type:string}>>`
      SELECT e.booking_id,e.event_type,b.student_id,b.credit_id,b.confirmed_session_id,b.compatibility_id
      FROM make_up_booking_events e JOIN make_up_bookings b ON b.id=e.booking_id AND b.organization_id=e.organization_id
      WHERE e.organization_id=${org}::uuid AND e.idempotency_key=${dto.idempotencyKey}::uuid`;
    let compatibilityId:string|null;
    if(prior){
      if(prior.event_type!=='CONFIRMED'||prior.student_id!==normalize(dto.studentId)||prior.credit_id!==normalize(dto.creditId)||prior.confirmed_session_id!==normalize(dto.destinationSessionId))throw conflict('IDEMPOTENCY_KEY_REUSED','This command key belongs to a different booking request.');
      compatibilityId=prior.compatibility_id;
    }else{
      const credit=await this.subject(tx,org,dto.studentId,dto.creditId);
      const session=await tx.classSession.findFirst({where:{id:dto.destinationSessionId,organizationId:org},select:{id:true,classGroupId:true,startsAt:true}});
      if(!session)throw new NotFoundException('Destination session not found');
      await assertOpenDate(tx,org,session.startsAt);
      await tx.$queryRaw`SELECT lock_make_up_booking_subject(${org}::uuid,${dto.studentId}::uuid,${credit.class_group_id}::uuid,${session.classGroupId}::uuid,${session.id}::uuid,${credit.id}::uuid) IS NULL`;
      await this.subject(tx,org,dto.studentId,dto.creditId);const asOf=await this.clock(tx);await this.available(tx,org,credit.id,asOf);
      const [noticeDecision]=await tx.$queryRaw<Array<{decision:{eligible:boolean;reasons:string[]}}>>`SELECT notice_destination_decision(${org}::uuid,${credit.id}::uuid,${session.id}::uuid,${asOf}::timestamptz) decision`;
      if(!noticeDecision.decision.eligible)throw new ConflictException({reasonCode:noticeDecision.decision.reasons[0],message:'The replacement no longer satisfies this notice policy.',blockers:noticeDecision.decision.reasons});
      const [state]=await tx.$queryRaw<Array<{scheduled:boolean;active:boolean;current:boolean;identity:boolean;regular:boolean;booked:boolean;full:boolean;overfull:boolean;compatibility_id:string|null}>>`
        SELECT s.status='SCHEDULED' AND s.starts_at>${asOf}::timestamptz scheduled,g.status='ACTIVE' active,
          make_up_current_session(root.id,${org}::uuid,s.class_group_id)=s.id current,
          (root.recurring_schedule_id IS NULL OR root.source_occurrence_date IS NOT NULL) identity,
          is_regular_participant(${org}::uuid,${dto.studentId}::uuid,s.class_group_id,s.attendance_section_id,s.starts_at) regular,
          EXISTS(SELECT 1 FROM make_up_bookings b WHERE b.organization_id=${org}::uuid AND b.student_id=${dto.studentId}::uuid AND b.occurrence_root_session_id=root.id AND b.status='CONFIRMED') booked,
          make_up_occupied_seats(${org}::uuid,s.class_group_id,root.id,s.starts_at)>=LEAST(g.capacity,COALESCE(s.capacity_limit,g.capacity)) full,make_up_occupied_seats(${org}::uuid,s.class_group_id,root.id,s.starts_at)>LEAST(g.capacity,COALESCE(s.capacity_limit,g.capacity)) overfull,c.id compatibility_id
        FROM class_sessions s JOIN class_groups g ON g.id=s.class_group_id AND g.organization_id=${org}::uuid
        JOIN class_sessions root ON root.id=make_up_root_session(s.id,${org}::uuid,s.class_group_id) AND root.organization_id=${org}::uuid
        LEFT JOIN class_group_make_up_compatibilities c ON c.organization_id=${org}::uuid AND c.source_class_group_id=${credit.class_group_id}::uuid AND c.destination_class_group_id=s.class_group_id AND c.enabled
        WHERE s.id=${session.id}::uuid AND s.organization_id=${org}::uuid`;
      if(!state.scheduled||!state.current||!state.active)throw conflict('DESTINATION_UNAVAILABLE','Choose a future, current, scheduled session in an active class group.');
      if(!state.identity)throw conflict('UNKNOWN_OCCURRENCE_IDENTITY','This recurring occurrence has no verified source identity.');
      if(session.classGroupId!==credit.class_group_id)throw conflict('INCOMPATIBLE_CLASS','These class groups have no enabled directional make-up compatibility.');
      if(state.booked)throw conflict('DUPLICATE_ACTIVE_BOOKING','This student already has a make-up booking for this occurrence.');
      if(state.overfull||(state.full&&!state.regular))throw conflict('OCCURRENCE_CAPACITY_CONFLICT','This class session has no remaining capacity.');
      compatibilityId=null;
    }
    const result=await confirmMakeUpBooking(tx,org,{creditId:dto.creditId,sessionId:dto.destinationSessionId,compatibilityId,idempotencyKey:dto.idempotencyKey});
    return {booking:await this.view(tx,org,result.event.booking_id,await this.clock(tx),true),confirmationEvent:{id:result.event.id,occurredAt:result.event.occurred_at},duplicate:result.duplicate};
  });}
  cancel(id:string,dto:CancelMakeUpBookingDto){
    if(dto.cancellationSource!=='STUDENT_REQUEST')throw new ForbiddenException({reasonCode:'PROVIDER_SESSION_ACTION_REQUIRED',message:'Provider refunds must originate from the authorized class-session cancellation action.'});
    return this.run(true,async(tx,org)=>{
      const parentStudentId = requestIdentity.getStore()?.parentStudentId;
      if (parentStudentId && !await tx.makeUpBooking.findFirst({ where: { id, organizationId: org, studentId: parentStudentId }, select: { id: true } })) {
        throw new NotFoundException('Booking not found');
      }
      const result=await this.cancellation.student(tx,org,id,dto.cancellationReason,dto.idempotencyKey);
      const [outcome]=await tx.$queryRaw<Array<{restored:boolean;forfeited:boolean;expiredOnRestore:boolean}>>`SELECT count(*) FILTER(WHERE transaction_type::text='RESTORE')=1 restored,count(*) FILTER(WHERE transaction_type::text='FORFEIT')=1 forfeited,count(*) FILTER(WHERE transaction_type::text='EXPIRE')=1 AS "expiredOnRestore" FROM credit_transactions WHERE organization_id=${org}::uuid AND booking_id=${id}::uuid`;
      const [availability]=await tx.$queryRaw<Array<{quantity:bigint;sourceUnavailable:boolean;debtOffset:boolean}>>`SELECT make_up_credit_available_quantity(b.credit_id,b.organization_id,credit_command_now()) quantity,EXISTS(SELECT FROM credit_transactions t WHERE t.credit_id=b.credit_id AND t.refund_event_id=${result.event.id}::uuid AND t.transaction_type::text='DEBT_OFFSET') AS "debtOffset",EXISTS(SELECT FROM credit_source_state st WHERE st.credit_id=b.credit_id AND st.state IN ('HOLD','INVALIDATED')) AS "sourceUnavailable" FROM make_up_bookings b WHERE b.id=${id}::uuid AND b.organization_id=${org}::uuid`;
      return {booking:await this.view(tx,org,id,await this.clock(tx),true),cancellationEvent:{id:result.event.id,type:result.event.event_type,occurredAt:result.event.occurred_at},cancellationOutcome:{...outcome,availableQuantityReturned:outcome.restored&&!outcome.expiredOnRestore&&!availability.sourceUnavailable&&!availability.debtOffset?1:0,...(availability.debtOffset?{debtOffset:true}:{}),...(availability.sourceUnavailable?{sourceUnavailable:true}:{})},duplicate:result.duplicate};
    });
  }
  private viewSql(org:string,asOf:string,details:boolean){return Prisma.sql`SELECT jsonb_build_object(
    'id',b.id,'regularEnrollmentId',b.regular_enrollment_id,'status',b.status,'confirmedAt',b.confirmed_at,
    'source',(SELECT jsonb_build_object('absenceId',a.id,'classGroupId',a.class_group_id,'classGroupName',(SELECT name FROM class_groups WHERE id=a.class_group_id AND organization_id=a.organization_id),'startsAt',a.starts_at,'endsAt',a.ends_at,'timeZone',a.time_zone,'reason',a.reason,'issuanceBasis',c.issuance_basis,'state',st.state,'reviewId',rv.id,'reviewStatus',rv.status) FROM absence_requests a LEFT JOIN credit_source_state st ON st.credit_id=c.id LEFT JOIN make_up_review_cases rv ON rv.credit_id=c.id WHERE a.id=c.absence_request_id),
    'student',jsonb_build_object('id',st.id,'firstName',st.first_name,'lastName',st.last_name),
    'credit',jsonb_build_object('id',c.id,'issuedAt',c.issued_at,'expiresAt',c.expires_at),
    'classGroup',jsonb_build_object('id',g.id,'name',g.name),
    'occurrence',jsonb_build_object('rootSessionId',b.occurrence_root_session_id,'recurringScheduleId',b.recurring_schedule_id,'sourceOccurrenceDate',b.source_occurrence_date),
    'confirmedSession',jsonb_build_object('id',saved.id,'sessionDate',saved.session_date,'startsAt',saved.starts_at,'endsAt',saved.ends_at,'timeZone',saved.time_zone,'status',saved.status),
    'currentSession',jsonb_build_object('id',leaf.id,'location',leaf.location,'sessionDate',leaf.session_date,'startTime',leaf.start_time,'endTime',leaf.end_time,'startsAt',leaf.starts_at,'endsAt',leaf.ends_at,'timeZone',leaf.time_zone,'status',leaf.status,'instructor',jsonb_build_object('id',i.id,'firstName',i.first_name,'lastName',i.last_name)),
    'cancellation',jsonb_build_object('evaluatedAt',${asOf}::timestamptz,'studentCutoffAt',leaf.starts_at-COALESCE((SELECT r.cancellation_notice_hours FROM absence_requests a JOIN make_up_policy_rules r ON r.policy_version_id=a.policy_version_id OR r.class_group_policy_version_id=a.class_group_policy_version_id WHERE a.id=c.absence_request_id AND c.issuance_basis='NOTICE_REPORTED'),24)*interval '1 hour','studentRefundEligible',b.status='CONFIRMED' AND leaf.status='SCHEDULED' AND (sheet.id IS NULL OR sheet.status<>'SUBMITTED') AND ${asOf}::timestamptz<=leaf.starts_at-COALESCE((SELECT r.cancellation_notice_hours FROM absence_requests a JOIN make_up_policy_rules r ON r.policy_version_id=a.policy_version_id OR r.class_group_policy_version_id=a.class_group_policy_version_id WHERE a.id=c.absence_request_id AND c.issuance_basis='NOTICE_REPORTED'),24)*interval '1 hour','providerRefundEligible',b.status='CONFIRMED' AND leaf.status='SCHEDULED' AND sheet.id IS NULL,'studentCancellationAllowed',NOT make_up_booking_consumed(b.id,b.organization_id) AND b.status='CONFIRMED' AND leaf.status='SCHEDULED' AND (sheet.id IS NULL OR sheet.status<>'SUBMITTED'),'blockedReason',CASE WHEN b.status<>'CONFIRMED' THEN 'BOOKING_ALREADY_CANCELLED' WHEN leaf.status='COMPLETED' THEN 'COMPLETED_SESSION_CANCELLATION_FORBIDDEN' WHEN sheet.status='SUBMITTED' THEN 'ATTENDANCE_SUBMITTED' WHEN leaf.status<>'SCHEDULED' THEN 'DESTINATION_UNAVAILABLE' ELSE NULL END,'restorationWouldExpire',${asOf}::timestamptz>=c.expires_at,'cancelledAt',b.cancelled_at,'reason',b.cancellation_reason,'metadataOnly',true)
    ${details?Prisma.sql`, 'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'type',e.event_type,'occurredAt',e.occurred_at,'reason',e.reason,'evidence',e.evidence) ORDER BY e.occurred_at,e.id),'[]') FROM make_up_booking_events e WHERE e.organization_id=${org}::uuid AND e.booking_id=b.id),
    'ledger',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'transactionType',t.transaction_type,'quantity',t.quantity,'occurredAt',t.occurred_at,'bookingEventId',t.booking_event_id,'consumptionId',t.consumption_id,'reason',t.reason) ORDER BY t.occurred_at,t.id),'[]') FROM credit_transactions t WHERE t.organization_id=${org}::uuid AND (t.booking_id=b.id OR t.account_booking_id=b.id OR EXISTS(SELECT FROM make_up_booking_events refund WHERE refund.id=t.refund_event_id AND refund.booking_id=b.id)))` : Prisma.empty}
    ) item
    FROM make_up_bookings b JOIN students st ON st.id=b.student_id AND st.organization_id=b.organization_id
    JOIN make_up_credits c ON c.id=b.credit_id AND c.organization_id=b.organization_id AND c.student_id=b.student_id
    JOIN class_groups g ON g.id=b.destination_class_group_id AND g.organization_id=b.organization_id
    JOIN class_sessions saved ON saved.id=b.confirmed_session_id AND saved.organization_id=b.organization_id
    JOIN class_sessions leaf ON leaf.id=make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id) AND leaf.organization_id=b.organization_id
    JOIN instructors i ON i.id=leaf.instructor_id AND i.organization_id=b.organization_id
    LEFT JOIN attendance_sheets sheet ON sheet.organization_id=b.organization_id AND sheet.class_session_id=leaf.id`;
  }
  private async view(tx:Tx,org:string,id:string,asOf:string,details:boolean){
    const [row]=await tx.$queryRaw<Array<{item:BookingView}>>(Prisma.sql`${this.viewSql(org,asOf,details)} WHERE b.organization_id=${org}::uuid AND b.id=${id}::uuid`);
    if(!row)throw new NotFoundException('Booking not found');return row.item;
  }
  detail(id:string){return this.run(false,async(tx,org)=>this.view(tx,org,id,await this.clock(tx),true));}
  list(q:ListMakeUpBookingsDto, upcomingOnly=false){return this.run(false,async(tx,org)=>{
    await assertParentStudent(tx, org, q.studentId);
    const studentId = requestIdentity.getStore()?.parentStudentId ?? q.studentId;
    const where=Prisma.sql`b.organization_id=${org}::uuid ${studentId?Prisma.sql`AND b.student_id=${studentId}::uuid`:Prisma.empty}
      ${q.classGroupId?Prisma.sql`AND b.destination_class_group_id=${q.classGroupId}::uuid`:Prisma.empty} ${q.status?Prisma.sql`AND b.status::text=${q.status}`:Prisma.empty}
      ${upcomingOnly?Prisma.sql`AND b.status='CONFIRMED' AND leaf.status='SCHEDULED' AND leaf.starts_at>clock_timestamp()`:Prisma.empty}
      ${q.destinationSessionId?Prisma.sql`AND (b.confirmed_session_id=${q.destinationSessionId}::uuid OR leaf.id=${q.destinationSessionId}::uuid)`:Prisma.empty}`;
    const asOf=await this.clock(tx),[count]=await tx.$queryRaw<Array<{total:number}>>(Prisma.sql`SELECT count(*)::int total FROM make_up_bookings b JOIN class_sessions leaf ON leaf.id=make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id) AND leaf.organization_id=b.organization_id WHERE ${where}`);
    const pagination=this.page(q.page,q.pageSize,count.total),direction=q.sortOrder==='desc'?Prisma.sql`DESC`:Prisma.sql`ASC`;
    const rows=await tx.$queryRaw<Array<{item:BookingView}>>(Prisma.sql`${this.viewSql(org,asOf,false)} WHERE ${where} ORDER BY b.confirmed_at ${direction},b.id ${direction} LIMIT ${q.pageSize} OFFSET ${(pagination.page-1)*q.pageSize}`);
    return {data:rows.map(r=>r.item),pagination,asOf};
  });}
}
