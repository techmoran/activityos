-- Additive, no historical grant/backfill or policy activation.
ALTER TYPE "CreditTransactionType" ADD VALUE IF NOT EXISTS 'ACCOUNT_DEBIT';
ALTER TYPE "CreditTransactionType" ADD VALUE IF NOT EXISTS 'DEBT_OFFSET';
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE credit_transactions ADD COLUMN account_booking_id uuid REFERENCES make_up_bookings(id), ADD COLUMN settles_debit_id uuid REFERENCES credit_transactions(id), ADD COLUMN attendance_event_id uuid REFERENCES attendance_events(id), ADD COLUMN refund_event_id uuid REFERENCES make_up_booking_events(id);
ALTER TABLE credit_transactions DROP CONSTRAINT credit_booking_shape_check;
ALTER TABLE credit_transactions ADD CONSTRAINT credit_booking_shape_check CHECK (
(transaction_type::text IN ('ISSUE','REVOKE','ACCOUNT_DEBIT','DEBT_OFFSET') AND booking_id IS NULL AND booking_event_id IS NULL AND consumption_id IS NULL)
OR(transaction_type::text='EXPIRE' AND consumption_id IS NULL AND ((booking_id IS NULL AND booking_event_id IS NULL) OR(booking_id IS NOT NULL AND booking_event_id IS NOT NULL)))
OR(transaction_type::text='CONSUME' AND booking_id IS NOT NULL AND booking_event_id IS NOT NULL AND consumption_id IS NULL)
OR(transaction_type::text IN ('RESTORE','FORFEIT') AND booking_id IS NOT NULL AND booking_event_id IS NOT NULL AND consumption_id IS NOT NULL));
ALTER TABLE credit_transactions ADD CONSTRAINT credit_account_adjustment_shape CHECK(
(transaction_type::text='ACCOUNT_DEBIT' AND attendance_event_id IS NOT NULL AND settles_debit_id IS NULL AND refund_event_id IS NULL AND reason IS NOT NULL)
OR(transaction_type::text='DEBT_OFFSET' AND settles_debit_id IS NOT NULL AND account_booking_id IS NULL AND attendance_event_id IS NULL AND reason IS NOT NULL)
OR(transaction_type::text NOT IN ('ACCOUNT_DEBIT','DEBT_OFFSET') AND account_booking_id IS NULL AND settles_debit_id IS NULL AND attendance_event_id IS NULL AND refund_event_id IS NULL));
CREATE UNIQUE INDEX credit_one_account_debit ON credit_transactions(credit_id) WHERE attendance_event_id IS NOT NULL;
CREATE UNIQUE INDEX credit_one_debt_offset ON credit_transactions(credit_id) WHERE settles_debit_id IS NOT NULL;
CREATE UNIQUE INDEX credit_debt_settled_once ON credit_transactions(settles_debit_id) WHERE settles_debit_id IS NOT NULL;
CREATE TABLE attendance_credit_origins (
 attendance_record_id uuid PRIMARY KEY REFERENCES attendance_records(id), organization_id uuid NOT NULL REFERENCES organizations(id), attendance_event_id uuid NOT NULL UNIQUE REFERENCES attendance_events(id), absence_id uuid NOT NULL REFERENCES absence_requests(id) DEFERRABLE INITIALLY DEFERRED, notified_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE attendance_credit_results (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id), attendance_record_id uuid NOT NULL REFERENCES attendance_records(id), attendance_event_id uuid REFERENCES attendance_events(id), operation text NOT NULL CHECK(operation IN ('SAVE','RECONCILE')), result_code text NOT NULL, result jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE NULLS NOT DISTINCT(attendance_record_id,attendance_event_id,operation,result_code));
CREATE INDEX attendance_credit_result_lookup ON attendance_credit_results(organization_id,attendance_record_id,occurred_at DESC);
CREATE TRIGGER immutable_origin BEFORE UPDATE OR DELETE ON attendance_credit_origins FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER immutable_origin_no_truncate BEFORE TRUNCATE ON attendance_credit_origins FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER immutable_result BEFORE UPDATE OR DELETE ON attendance_credit_results FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER immutable_result_no_truncate BEFORE TRUNCATE ON attendance_credit_results FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE FUNCTION attendance_notice_evidence(a absence_requests) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM attendance_credit_origins o JOIN attendance_records ar ON ar.id=o.attendance_record_id AND ar.organization_id=o.organization_id JOIN attendance_events ev ON ev.id=o.attendance_event_id AND ev.organization_id=o.organization_id AND ev.attendance_record_id=ar.id JOIN class_sessions s ON s.id=ar.class_session_id AND s.organization_id=ar.organization_id
 WHERE o.absence_id=a.id AND o.organization_id=a.organization_id AND ar.student_id=a.student_id AND ar.enrollment_id=a.enrollment_id AND ar.class_group_id=a.class_group_id AND ar.status='ABSENT' AND ev.new_status='ABSENT' AND ev.previous_status IS DISTINCT FROM 'ABSENT' AND ev.occurred_at=o.notified_at AND o.notified_at=a.recorded_at AND ev.occurred_at<=clock_timestamp() AND s.id=a.resolved_session_id AND s.starts_at=a.starts_at AND s.ends_at=a.ends_at AND s.instructor_id=a.instructor_id AND s.time_zone=a.time_zone AND is_regular_participant(ar.organization_id,ar.student_id,ar.class_group_id,s.attendance_section_id,s.starts_at))
$$;
CREATE FUNCTION make_up_outstanding_debt(org uuid,student uuid,at_time timestamptz DEFAULT clock_timestamp()) RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT count(*) FROM credit_transactions d WHERE d.organization_id=org AND d.student_id=student AND d.transaction_type::text='ACCOUNT_DEBIT' AND d.occurred_at<=at_time AND NOT EXISTS(SELECT FROM credit_transactions st WHERE st.settles_debit_id=d.id AND st.occurred_at<=at_time)
$$;
CREATE FUNCTION make_up_booking_consumed(bid uuid,org uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM make_up_bookings b WHERE b.id=bid AND b.organization_id=org AND b.status::text IN ('CONFIRMED','CANCELLED_FORFEITED') AND (b.status::text='CANCELLED_FORFEITED' OR EXISTS(SELECT FROM make_up_attendance_records ar JOIN attendance_sheets sh ON sh.id=ar.attendance_sheet_id WHERE ar.booking_id=b.id AND ar.organization_id=org AND ar.active AND (ar.status IN ('PRESENT','LATE') OR(sh.status='SUBMITTED' AND ar.status IS NOT NULL)))))
$$;
CREATE OR REPLACE FUNCTION public.prepare_credit_transaction()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE c make_up_credits%ROWTYPE; as_of timestamptz; typ text:=NEW.transaction_type::text; e make_up_booking_events%ROWTYPE; prior credit_transactions%ROWTYPE; q bigint; outstanding bigint; terminals bigint;
BEGIN
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF NEW.transaction_type::text IN ('ACCOUNT_DEBIT','DEBT_OFFSET') THEN
  SELECT * INTO c FROM make_up_credits WHERE id=NEW.credit_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id FOR UPDATE;
  IF NOT FOUND OR NEW.quantity<>1 OR NEW.occurred_at IS NOT NULL OR credit_command_now()<c.issued_at THEN RAISE EXCEPTION 'Invalid account adjustment scope or timestamp' USING ERRCODE='23514'; END IF;
  IF NEW.transaction_type::text='ACCOUNT_DEBIT' THEN
   IF current_setting('activityos.attendance_credit_authorized',true) IS DISTINCT FROM 'on' OR NOT EXISTS(SELECT FROM credit_source_state WHERE credit_id=c.id AND state='INVALIDATED') OR NOT EXISTS(SELECT FROM attendance_events ae JOIN attendance_records ar ON ar.id=ae.attendance_record_id JOIN absence_requests a ON a.id=c.absence_request_id WHERE ae.id=NEW.attendance_event_id AND ae.organization_id=c.organization_id AND ar.organization_id=c.organization_id AND ar.student_id=c.student_id AND ar.status IN ('PRESENT','LATE') AND ae.new_status=ar.status AND make_up_root_session(ar.class_session_id,ar.organization_id,ar.class_group_id)=notice_source_root(a)) THEN RAISE EXCEPTION 'Account debit requires authorized original attendance correction evidence' USING ERRCODE='23514'; END IF;
   IF NOT((NEW.account_booking_id IS NOT NULL AND EXISTS(SELECT FROM make_up_bookings b WHERE b.id=NEW.account_booking_id AND b.credit_id=c.id AND b.organization_id=c.organization_id AND b.student_id=c.student_id AND make_up_booking_consumed(b.id,b.organization_id))) OR(NEW.account_booking_id IS NULL AND EXISTS(SELECT FROM credit_transactions WHERE credit_id=c.id AND transaction_type::text='DEBT_OFFSET'))) THEN RAISE EXCEPTION 'Account debit requires actual usage or an immutable prior debt offset' USING ERRCODE='23514'; END IF;
  ELSE
   IF NOT EXISTS(SELECT FROM credit_transactions d WHERE d.id=NEW.settles_debit_id AND d.organization_id=c.organization_id AND d.student_id=c.student_id AND d.transaction_type::text='ACCOUNT_DEBIT' AND NOT EXISTS(SELECT FROM credit_transactions st WHERE st.settles_debit_id=d.id)) THEN RAISE EXCEPTION 'Debt offset requires one unsettled debit in the same student account' USING ERRCODE='23514'; END IF;
   IF NEW.refund_event_id IS NOT NULL AND NOT EXISTS(SELECT FROM make_up_booking_events re JOIN credit_transactions rt ON rt.booking_event_id=re.id AND rt.transaction_type::text='RESTORE' WHERE re.id=NEW.refund_event_id AND re.organization_id=c.organization_id AND re.student_id=c.student_id AND re.credit_id=c.id) THEN RAISE EXCEPTION 'Debt offset refund provenance mismatch' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0 ELSE -quantity END),0) INTO q FROM credit_transactions WHERE credit_id=c.id;
   IF q<>1 OR credit_command_now()>=c.expires_at OR EXISTS(SELECT FROM credit_source_state WHERE credit_id=c.id AND state IN ('HOLD','INVALIDATED')) THEN RAISE EXCEPTION 'Only an available unexpired earned credit may settle debt' USING ERRCODE='23514'; END IF;
  END IF;
  NEW.occurred_at:=credit_command_now();RETURN NEW;
 END IF;
 SELECT * INTO c FROM make_up_credits WHERE id=NEW.credit_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credit not found in student organization' USING ERRCODE='23503'; END IF;
 IF NEW.occurred_at IS NOT NULL THEN RAISE EXCEPTION 'Ledger timestamp is database-derived' USING ERRCODE='23514'; END IF;
 as_of:=CASE WHEN typ='ISSUE' THEN c.issued_at ELSE credit_command_now() END;
 IF NEW.booking_id IS NOT NULL THEN
  SELECT * INTO e FROM make_up_booking_events WHERE id=NEW.booking_event_id AND booking_id=NEW.booking_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND credit_id=NEW.credit_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking ledger event mismatch' USING ERRCODE='23503'; END IF;
  as_of:=e.occurred_at;
 END IF;
 IF as_of<c.issued_at THEN RAISE EXCEPTION 'Command clock precedes issuance' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0 ELSE -quantity END),0),
 count(*) FILTER(WHERE transaction_type::text='CONSUME')-count(*) FILTER(WHERE transaction_type::text IN ('RESTORE','FORFEIT')),
 count(*) FILTER(WHERE transaction_type::text IN ('EXPIRE','REVOKE','FORFEIT','DEBT_OFFSET')) INTO q,outstanding,terminals FROM credit_transactions WHERE credit_id=c.id;
 IF typ IN ('EXPIRE','REVOKE','CONSUME') AND (q<>1 OR outstanding<>0 OR terminals<>0) THEN RAISE EXCEPTION 'Credit is consumed or terminal' USING ERRCODE='23514'; END IF;
 IF typ='EXPIRE' AND as_of<c.expires_at THEN RAISE EXCEPTION 'Credit is not expired' USING ERRCODE='23514'; END IF;
 IF typ IN ('REVOKE','CONSUME') AND as_of>=c.expires_at THEN RAISE EXCEPTION 'Expired credit cannot be revoked or consumed' USING ERRCODE='23514'; END IF;
 IF typ='CONSUME' AND EXISTS(SELECT FROM credit_source_state WHERE credit_id=c.id AND state IN ('HOLD','INVALIDATED')) THEN RAISE EXCEPTION 'Source entitlement unavailable' USING ERRCODE='23514'; END IF;
 IF typ='CONSUME' AND e.event_type<>'CONFIRMED' THEN RAISE EXCEPTION 'Consumption requires confirmation' USING ERRCODE='23514'; END IF;
 IF typ IN ('RESTORE','FORFEIT') THEN
  SELECT * INTO prior FROM credit_transactions WHERE id=NEW.consumption_id AND credit_id=c.id AND organization_id=c.organization_id AND student_id=c.student_id AND booking_id=NEW.booking_id AND transaction_type::text='CONSUME';
  IF NOT FOUND OR outstanding<>1 OR q<>0 OR terminals<>0 OR EXISTS(SELECT FROM credit_transactions WHERE consumption_id=prior.id) THEN RAISE EXCEPTION 'Matching unrestored consumption required' USING ERRCODE='23514'; END IF;
  IF typ='RESTORE' AND e.event_type NOT IN ('STUDENT_CANCELLED_RESTORED','PROVIDER_CANCELLED','SOURCE_INVALIDATED') THEN RAISE EXCEPTION 'Restoration requires eligible cancellation' USING ERRCODE='23514'; END IF;
  IF typ='FORFEIT' AND e.event_type<>'STUDENT_CANCELLED_FORFEITED' THEN RAISE EXCEPTION 'Forfeiture requires late student cancellation' USING ERRCODE='23514'; END IF;
 END IF;
 IF typ='EXPIRE' AND NEW.booking_id IS NOT NULL AND NOT EXISTS(SELECT FROM credit_transactions WHERE booking_event_id=e.id AND transaction_type::text='RESTORE') THEN RAISE EXCEPTION 'Booking expiration requires restoration in this command' USING ERRCODE='23514'; END IF;
 NEW.occurred_at:=as_of;RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.validate_credit_ledger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE cid uuid; issues bigint; terminals bigint; q bigint; outstanding bigint;
BEGIN
 IF TG_TABLE_NAME='make_up_credits' THEN cid:=NEW.id; ELSE cid:=NEW.credit_id; END IF;
 PERFORM id FROM make_up_credits WHERE id=cid FOR UPDATE;
 SELECT count(*) FILTER(WHERE transaction_type::text='ISSUE'),count(*) FILTER(WHERE transaction_type::text IN ('EXPIRE','REVOKE','FORFEIT','DEBT_OFFSET')),
 COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0 ELSE -quantity END),0),
 count(*) FILTER(WHERE transaction_type::text='CONSUME')-count(*) FILTER(WHERE transaction_type::text IN ('RESTORE','FORFEIT')) INTO issues,terminals,q,outstanding FROM credit_transactions WHERE credit_id=cid;
 IF issues<>1 OR terminals>1 OR outstanding NOT IN (0,1) OR q<0 OR q>1 OR (terminals=0 AND q<>1-outstanding) OR (terminals=1 AND (q<>0 OR outstanding<>0)) OR EXISTS(SELECT FROM credit_transactions WHERE credit_id=cid AND quantity<>1) THEN RAISE EXCEPTION 'Credit requires exactly one unit ISSUE and at most one full terminal debit; nonnegative balance required; invalid extended accounting state' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $function$;

CREATE OR REPLACE FUNCTION public.make_up_credit_available_quantity(p_credit uuid, p_organization uuid, p_as_of timestamp with time zone DEFAULT credit_command_now())
 RETURNS bigint
 LANGUAGE sql
 STABLE
AS $function$
 SELECT CASE WHEN p_as_of<c.issued_at OR p_as_of>=c.expires_at OR EXISTS(SELECT FROM credit_source_state s WHERE s.credit_id=c.id AND s.state IN ('HOLD','INVALIDATED')) OR make_up_outstanding_debt(p_organization,c.student_id,p_as_of)>0 THEN 0::bigint ELSE COALESCE((SELECT sum(CASE WHEN t.transaction_type::text IN ('ISSUE','RESTORE') THEN t.quantity::bigint WHEN t.transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0::bigint ELSE -t.quantity::bigint END) FROM credit_transactions t WHERE t.credit_id=c.id AND t.occurred_at<=p_as_of),0) END FROM make_up_credits c WHERE c.id=p_credit AND c.organization_id=p_organization
$function$;

CREATE OR REPLACE FUNCTION public.initialize_notice_credit()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE r make_up_policy_rules; reasons text[]:=ARRAY[]::text[]; lvl uuid; decision uuid:=gen_random_uuid();cid uuid:=gen_random_uuid();p_enabled boolean;notice_hours integer;policy_start timestamptz;policy_end timestamptz;periods integer;quota integer;
BEGIN
 IF NEW.state<>'RECORDED' THEN RETURN NEW; END IF;
 r:=notice_policy_for(NEW);
 IF r.id IS NULL THEN INSERT INTO absence_eligibility_decisions(organization_id,absence_id,eligible,reasons,evaluated_at) VALUES(NEW.organization_id,NEW.id,false,ARRAY['NOTICE_POLICY_NOT_CONFIGURED'],NEW.recorded_at); RETURN NEW; END IF; -- No retrofit of legacy grants.
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF (NEW.recorded_at>credit_command_now() OR NEW.recorded_at<credit_command_now()-interval '1 minute') AND NOT attendance_notice_evidence(NEW) THEN RAISE EXCEPTION 'Notice timestamp must be captured by this command' USING ERRCODE='23514'; END IF;
 IF NEW.policy_version_id IS NOT NULL THEN SELECT credits_enabled,minimum_notice_hours,effective_from,effective_to INTO p_enabled,notice_hours,policy_start,policy_end FROM organization_make_up_policy_versions WHERE id=NEW.policy_version_id;
 ELSE SELECT credits_enabled,minimum_notice_hours,effective_from,effective_to INTO p_enabled,notice_hours,policy_start,policy_end FROM class_group_make_up_policy_versions WHERE id=NEW.class_group_policy_version_id; END IF;
 IF policy_start IS NULL OR NEW.recorded_at<policy_start OR (policy_end IS NOT NULL AND NEW.recorded_at>=policy_end) THEN RAISE EXCEPTION 'Recorded policy is not effective at the notice instant' USING ERRCODE='23514';END IF;
 IF attendance_notice_evidence(NEW) AND r.created_at>NEW.recorded_at THEN reasons:=array_append(reasons,'NOTICE_POLICY_NOT_CONFIGURED_AT_NOTICE'); END IF;
 IF NOT r.enabled OR p_enabled IS DISTINCT FROM true THEN reasons:=array_append(reasons,'MAKE_UP_DISABLED'); END IF;
 IF NEW.recorded_at>NEW.starts_at-r.minimum_notice_hours*interval '1 hour' OR NEW.recorded_at>NEW.starts_at-notice_hours*interval '1 hour' THEN reasons:=array_append(reasons,'NOTICE_DEADLINE_MISSED'); END IF;
 IF NOT(attendance_notice_evidence(NEW) AND NEW.starts_at>credit_command_now()) AND EXISTS(SELECT FROM attendance_sheets sh WHERE sh.organization_id=NEW.organization_id AND sh.class_session_id=NEW.resolved_session_id AND sh.status='SUBMITTED') THEN reasons:=array_append(reasons,'SOURCE_ATTENDANCE_ALREADY_SUBMITTED'); END IF;
 IF NEW.ends_at<=NEW.recorded_at THEN reasons:=array_append(reasons,'SOURCE_ALREADY_ENDED'); END IF;
 IF NOT EXISTS(SELECT FROM students WHERE id=NEW.student_id AND organization_id=NEW.organization_id AND status='ACTIVE') THEN reasons:=array_append(reasons,'STUDENT_INACTIVE'); END IF;
 SELECT count(*) INTO periods FROM enrollments WHERE organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.class_group_id AND enrolled_at<=NEW.starts_at AND (ended_at IS NULL OR ended_at>NEW.starts_at);
 IF periods<>1 OR NOT EXISTS(SELECT FROM enrollments WHERE id=NEW.enrollment_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.class_group_id AND enrolled_at<=NEW.starts_at AND (ended_at IS NULL OR ended_at>NEW.starts_at)) THEN reasons:=array_append(reasons,'ENROLLMENT_INVALID'); END IF;
 IF NEW.resolved_session_id IS NOT NULL AND NOT EXISTS(SELECT FROM class_sessions WHERE id=NEW.resolved_session_id AND organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id AND status='SCHEDULED' AND starts_at=NEW.starts_at AND ends_at=NEW.ends_at AND instructor_id=NEW.instructor_id AND time_zone=NEW.time_zone AND make_up_current_session(make_up_root_session(id,organization_id,class_group_id),organization_id,class_group_id)=id) THEN reasons:=array_append(reasons,'SOURCE_UNAVAILABLE'); END IF;
 SELECT level_id INTO lvl FROM class_group_level_versions WHERE organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id AND tstzrange(effective_from,effective_to,'[)') @> NEW.starts_at;
 IF r.level_mode='SAME' AND lvl IS NULL THEN reasons:=array_append(reasons,'SOURCE_LEVEL_MISSING'); END IF;
 IF r.max_makeups IS NOT NULL THEN
 SELECT count(*) INTO quota FROM make_up_credits c WHERE c.organization_id=NEW.organization_id AND c.student_id=NEW.student_id AND c.issued_at>NEW.recorded_at-r.limit_window_days*interval '1 day';
 IF quota>=r.max_makeups THEN reasons:=array_append(reasons,'MAKE_UP_LIMIT'); END IF; END IF;
 INSERT INTO absence_eligibility_decisions(id,organization_id,absence_id,rules_id,eligible,reasons,source_level_id,evaluated_at) VALUES(decision,NEW.organization_id,NEW.id,r.id,cardinality(reasons)=0,reasons,lvl,NEW.recorded_at);
 IF cardinality(reasons)>0 THEN RETURN NEW; END IF;
 INSERT INTO make_up_credits(id,organization_id,student_id,absence_request_id,policy_version_id,class_group_policy_version_id,enrollment_id,class_group_id,issuance_basis,issuance_evidence)
 VALUES(cid,NEW.organization_id,NEW.student_id,NEW.id,NEW.policy_version_id,NEW.class_group_policy_version_id,NEW.enrollment_id,NEW.class_group_id,'NOTICE_REPORTED','{}');
 INSERT INTO notice_credit_evidence(credit_id,organization_id,decision_id,anchor_end,frozen_timezone,expires_at) VALUES(cid,NEW.organization_id,decision,NEW.ends_at,NEW.time_zone,notice_credit_expiry(NEW.ends_at,NEW.time_zone));
 INSERT INTO credit_source_state(credit_id,organization_id) VALUES(cid,NEW.organization_id);
 INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,idempotency_key,command_fingerprint) VALUES(gen_random_uuid(),NEW.organization_id,NEW.student_id,cid,'ISSUE',1,md5(NEW.id::text||':NOTICE_ISSUE')::uuid,encode(sha256(convert_to(NEW.id::text||':NOTICE_ISSUE','UTF8')),'hex'));
 RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.reconcile_notice_credit(org uuid, cid uuid, kind text, reason text, key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE c make_up_credits;b make_up_bookings;s class_sessions;eid uuid:=gen_random_uuid();bid_event uuid;consume uuid;qty bigint;newstate text;review uuid;unsafe boolean:=false;terminal text;result jsonb;prior record;
BEGIN
 IF kind='ORIGINAL_ATTENDED' AND current_setting('activityos.attendance_credit_authorized',true)='on' AND EXISTS(SELECT FROM make_up_credits cr JOIN absence_requests a ON a.id=cr.absence_request_id JOIN attendance_records ar ON ar.organization_id=org AND ar.student_id=cr.student_id AND make_up_root_session(ar.class_session_id,ar.organization_id,ar.class_group_id)=notice_source_root(a) JOIN attendance_events ev ON ev.attendance_record_id=ar.id AND ev.new_status=ar.status WHERE cr.id=cid AND cr.organization_id=org AND ar.status IN ('PRESENT','LATE')) THEN RETURN reconcile_attendance_entitlement(org,cid,key); END IF;
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 IF kind NOT IN ('VERIFIED','ORIGINAL_ATTENDED','SOURCE_CANCELLED','SOURCE_CHANGED','DESTINATION_CHANGED','NOTICE_WITHDRAWN','ADMIN_INVALIDATION') OR length(btrim(reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid reconciliation' USING ERRCODE='23514'; END IF;
 SELECT e.kind,e.reason,e.evidence INTO prior FROM credit_reconciliation_events e WHERE e.organization_id=org AND e.credit_id=cid AND e.command_key=key;
 IF FOUND THEN IF prior.kind<>kind OR prior.reason<>reason THEN RAISE EXCEPTION 'Reconciliation idempotency key reused' USING ERRCODE='23514';END IF;RETURN prior.evidence;END IF;
 SELECT * INTO c FROM make_up_credits WHERE id=cid AND organization_id=org AND issuance_basis='NOTICE_REPORTED' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('legacy',true); END IF;
 -- A provider batch may have made constraints immediate. Validate the composite
 -- restoration/invalidation bundle at commit, never an incomplete statement prefix.
 SET CONSTRAINTS ALL DEFERRED;
 SELECT * INTO b FROM make_up_bookings WHERE organization_id=org AND credit_id=cid AND status='CONFIRMED' FOR UPDATE;
 IF FOUND THEN
 SELECT * INTO s FROM class_sessions WHERE id=make_up_current_session(b.occurrence_root_session_id,org,b.destination_class_group_id) FOR UPDATE;
 unsafe:=EXISTS(SELECT FROM attendance_sheets sh WHERE sh.class_session_id=s.id AND sh.status='SUBMITTED') OR (kind<>'ADMIN_INVALIDATION' AND (s.starts_at<=credit_command_now() OR EXISTS(SELECT FROM make_up_attendance_records m WHERE m.booking_id=b.id AND m.status IS NOT NULL)));
 END IF;
 IF kind='VERIFIED' THEN
  IF (SELECT state FROM credit_source_state WHERE credit_id=cid)<>'PENDING' THEN RETURN jsonb_build_object('unchanged',true); END IF;
  newstate:='VERIFIED';
 ELSIF kind IN ('SOURCE_CHANGED','DESTINATION_CHANGED') THEN newstate:='HOLD';
 ELSE newstate:='INVALIDATED'; END IF;
 result:=jsonb_build_object('state',newstate,'sourceKind',kind,'bookingId',b.id,'absenceId',c.absence_request_id,'sourceSessionId',(SELECT resolved_session_id FROM absence_requests WHERE id=c.absence_request_id),'policyVersionId',c.policy_version_id,'classGroupPolicyVersionId',c.class_group_policy_version_id,'commandKey',key,'reviewRequired',unsafe OR kind IN ('SOURCE_CHANGED','DESTINATION_CHANGED'));
 INSERT INTO credit_reconciliation_events(id,organization_id,credit_id,kind,command_key,reason,evidence) VALUES(eid,org,cid,kind,key,reason,result);
 UPDATE credit_source_state SET state=newstate,revision=revision+1,last_event_id=eid WHERE credit_id=cid AND organization_id=org;
 IF unsafe OR kind IN ('SOURCE_CHANGED','DESTINATION_CHANGED') THEN
 INSERT INTO make_up_review_cases(organization_id,credit_id,reason) VALUES(org,cid,reason) ON CONFLICT(credit_id) DO UPDATE SET status='REQUIRED',reason=EXCLUDED.reason,revision=make_up_review_cases.revision+1,last_resolution_event_id=NULL;
 END IF;
 IF newstate='INVALIDATED' AND NOT unsafe THEN
  IF b.id IS NOT NULL THEN
   bid_event:=gen_random_uuid();
   UPDATE make_up_bookings SET status='SOURCE_INVALIDATED',cancellation_reason=reason WHERE id=b.id;
   INSERT INTO make_up_booking_events(id,organization_id,booking_id,student_id,credit_id,event_type,reason,idempotency_key,command_fingerprint)
    VALUES(bid_event,org,b.id,c.student_id,cid,'SOURCE_INVALIDATED',reason,md5(key::text||':BOOKING')::uuid,encode(sha256(convert_to(key::text||':BOOKING','UTF8')),'hex'));
   SELECT id INTO consume FROM credit_transactions WHERE booking_id=b.id AND transaction_type::text='CONSUME';
   INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,booking_id,booking_event_id,consumption_id)
    VALUES(gen_random_uuid(),org,c.student_id,cid,'RESTORE',1,reason,md5(key::text||':RESTORE')::uuid,encode(sha256(convert_to(key::text||':RESTORE','UTF8')),'hex'),b.id,bid_event,consume);
  END IF;
  SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0 ELSE -quantity END),0) INTO qty FROM credit_transactions WHERE credit_id=cid;
  IF qty=1 THEN
   terminal:=CASE WHEN credit_command_now()>=c.expires_at THEN 'EXPIRE' ELSE 'REVOKE' END;
   INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,booking_id,booking_event_id)
    VALUES(gen_random_uuid(),org,c.student_id,cid,terminal::"CreditTransactionType",1,reason,md5(key::text||':TERMINAL')::uuid,encode(sha256(convert_to(key::text||':TERMINAL','UTF8')),'hex'),CASE WHEN terminal='EXPIRE' THEN b.id ELSE NULL END,CASE WHEN terminal='EXPIRE' THEN bid_event ELSE NULL END);
  END IF;
 END IF;
 RETURN result;
END; $function$;

CREATE FUNCTION settle_account_debt_for(org_id uuid, student_key uuid, restore_event uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE debit credit_transactions; grant_row make_up_credits; key uuid;
BEGIN
 PERFORM id FROM organizations WHERE id=org_id FOR UPDATE;
 LOOP
  SELECT * INTO debit FROM credit_transactions d WHERE d.organization_id=org_id AND d.student_id=student_key AND d.transaction_type::text='ACCOUNT_DEBIT' AND NOT EXISTS(SELECT FROM credit_transactions st WHERE st.settles_debit_id=d.id) ORDER BY d.occurred_at,d.id LIMIT 1;
  EXIT WHEN NOT FOUND;
  SELECT * INTO grant_row FROM make_up_credits c WHERE c.organization_id=org_id AND c.student_id=student_key AND c.issued_at<=credit_command_now() AND c.expires_at>credit_command_now() AND NOT EXISTS(SELECT FROM credit_source_state st WHERE st.credit_id=c.id AND st.state IN ('HOLD','INVALIDATED')) AND (SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0 ELSE -quantity END),0) FROM credit_transactions WHERE credit_id=c.id)=1 ORDER BY c.issued_at,c.id LIMIT 1 FOR UPDATE;
  EXIT WHEN NOT FOUND;
  key:=md5(debit.id::text||grant_row.id::text||':OFFSET')::uuid;
  INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,settles_debit_id,refund_event_id) VALUES(gen_random_uuid(),org_id,student_key,grant_row.id,'DEBT_OFFSET',1,'Earned make-up credit offsets prior negative adjustment.',key,encode(sha256(convert_to(key::text,'UTF8')),'hex'),debit.id,CASE WHEN (SELECT credit_id FROM make_up_booking_events WHERE id=restore_event)=grant_row.id THEN restore_event ELSE NULL END);
 END LOOP;
 RETURN;
END $$;
CREATE FUNCTION settle_make_up_debt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.transaction_type::text NOT IN ('ISSUE','ACCOUNT_DEBIT','RESTORE') THEN RETURN NULL; END IF;
 IF NEW.transaction_type::text='RESTORE' AND EXISTS(SELECT FROM make_up_booking_events WHERE id=NEW.booking_event_id AND event_type::text='SOURCE_INVALIDATED') THEN RETURN NULL; END IF;
 PERFORM settle_account_debt_for(NEW.organization_id,NEW.student_id,CASE WHEN NEW.transaction_type::text='RESTORE' THEN NEW.booking_event_id ELSE NULL END);RETURN NULL;
END $$;
CREATE TRIGGER settle_account_debt AFTER INSERT ON credit_transactions FOR EACH ROW EXECUTE FUNCTION settle_make_up_debt();

CREATE FUNCTION reconcile_attendance_entitlement(org uuid,cid uuid,key uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE c make_up_credits;b make_up_bookings;ev attendance_events;att_row make_up_attendance_records;rid uuid:=gen_random_uuid();be uuid;consume uuid;qty bigint;consumed boolean;offset_used boolean;result jsonb;why text;code text;msg text;
BEGIN
 IF current_setting('activityos.attendance_credit_authorized',true) IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'Attendance credit reconciliation requires authorized administration' USING ERRCODE='42501'; END IF;
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 SELECT * INTO c FROM make_up_credits WHERE id=cid AND organization_id=org AND issuance_basis='NOTICE_REPORTED' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('code','LEGACY_CREDIT','message','Existing attendance-verified credits retain their original audited correction workflow.'); END IF;
 SELECT e.* INTO ev FROM attendance_events e JOIN attendance_records ar ON ar.id=e.attendance_record_id JOIN absence_requests a ON a.id=c.absence_request_id WHERE e.organization_id=org AND ar.organization_id=org AND ar.student_id=c.student_id AND e.new_status=ar.status AND ar.status IN ('PRESENT','LATE') AND make_up_root_session(ar.class_session_id,org,ar.class_group_id)=notice_source_root(a) ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original attendance correction requires recorded status evidence' USING ERRCODE='23514'; END IF;
 IF (SELECT state FROM credit_source_state WHERE credit_id=cid)='INVALIDATED' THEN
  SELECT evidence INTO result FROM credit_reconciliation_events WHERE credit_id=cid AND kind='ATTENDANCE_PRESENT' ORDER BY occurred_at DESC LIMIT 1;
  RETURN COALESCE(result,jsonb_build_object('code','ALREADY_CANCELLED','message','Attendance updated. The original make-up entitlement is already unavailable.','creditId',cid));
 END IF;
 SET CONSTRAINTS ALL DEFERRED;
 SELECT * INTO b FROM make_up_bookings WHERE credit_id=cid AND organization_id=org ORDER BY (status='CONFIRMED') DESC,confirmed_at DESC,id DESC LIMIT 1 FOR UPDATE;
 consumed:=COALESCE(make_up_booking_consumed(b.id,org),false);
 offset_used:=EXISTS(SELECT FROM credit_transactions WHERE credit_id=cid AND transaction_type::text='DEBT_OFFSET');
 why:='Original absence corrected to Present after make-up was consumed.';
 IF consumed OR offset_used THEN code:='NEGATIVE_ADJUSTMENT';msg:='Attendance updated. A −1 make-up credit adjustment was recorded.';
 ELSIF b.status='CONFIRMED' THEN code:='BOOKING_CANCELLED';msg:='Attendance updated. Make-up booking and credit cancelled.';
 ELSE code:='UNUSED_CANCELLED';msg:='Attendance updated. Unused make-up credit cancelled.'; END IF;
 result:=jsonb_build_object('code',code,'message',msg,'state','INVALIDATED','sourceKind','ORIGINAL_ATTENDED','reviewRequired',false,'creditId',cid,'bookingId',b.id,'attendanceEventId',ev.id,'negativeAdjustmentQuantity',CASE WHEN consumed OR offset_used THEN 1 ELSE 0 END);
 INSERT INTO credit_reconciliation_events(id,organization_id,credit_id,kind,command_key,reason,evidence) VALUES(rid,org,cid,'ATTENDANCE_PRESENT',key,CASE WHEN consumed THEN why WHEN offset_used THEN 'Original absence corrected to Present after its credit settled a negative balance.' ELSE 'Original absence corrected to Present.' END,result);
 UPDATE credit_source_state SET state='INVALIDATED',revision=revision+1,last_event_id=rid WHERE credit_id=cid;
 IF consumed OR offset_used THEN
  INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,account_booking_id,attendance_event_id) VALUES(gen_random_uuid(),org,c.student_id,cid,'ACCOUNT_DEBIT',1,CASE WHEN consumed THEN why ELSE 'Original absence corrected to Present after its credit settled a negative balance.' END,md5(cid::text||':ACCOUNT_DEBIT')::uuid,encode(sha256(convert_to(cid::text||':ACCOUNT_DEBIT','UTF8')),'hex'),CASE WHEN consumed THEN b.id ELSE NULL END,ev.id);
 ELSE
  IF b.status='CONFIRMED' THEN
   be:=gen_random_uuid();UPDATE make_up_bookings SET status='SOURCE_INVALIDATED',cancellation_reason='Original absence corrected to Present.' WHERE id=b.id;
   INSERT INTO make_up_booking_events(id,organization_id,booking_id,student_id,credit_id,event_type,reason,idempotency_key,command_fingerprint) VALUES(be,org,b.id,c.student_id,cid,'SOURCE_INVALIDATED','Original absence corrected to Present.',md5(key::text||':BOOKING')::uuid,encode(sha256(convert_to(key::text||':BOOKING','UTF8')),'hex'));
   FOR att_row IN SELECT ar.* FROM make_up_attendance_records ar JOIN attendance_sheets sh ON sh.id=ar.attendance_sheet_id WHERE ar.booking_id=b.id AND ar.organization_id=org AND ar.active AND sh.status='DRAFT' FOR UPDATE OF ar LOOP
    UPDATE make_up_attendance_records SET active=false,updated_at=clock_timestamp() WHERE id=att_row.id;
    INSERT INTO make_up_attendance_events(id,organization_id,attendance_sheet_id,attendance_record_id,event_type,previous_status,new_status) VALUES(gen_random_uuid(),org,att_row.attendance_sheet_id,att_row.id,'REMOVED',att_row.status,att_row.status);
   END LOOP;
   SELECT id INTO consume FROM credit_transactions WHERE booking_id=b.id AND transaction_type::text='CONSUME';
   INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,booking_id,booking_event_id,consumption_id) VALUES(gen_random_uuid(),org,c.student_id,cid,'RESTORE',1,'Original absence corrected to Present.',md5(key::text||':RESTORE')::uuid,encode(sha256(convert_to(key::text||':RESTORE','UTF8')),'hex'),b.id,be,consume);
  END IF;
  SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text IN ('FORFEIT','ACCOUNT_DEBIT') THEN 0 ELSE -quantity END),0) INTO qty FROM credit_transactions WHERE credit_id=cid;
  IF qty=1 THEN INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint) VALUES(gen_random_uuid(),org,c.student_id,cid,CASE WHEN credit_command_now()>=c.expires_at THEN 'EXPIRE'::"CreditTransactionType" ELSE 'REVOKE'::"CreditTransactionType" END,1,'Original absence corrected to Present.',md5(key::text||':TERMINAL')::uuid,encode(sha256(convert_to(key::text||':TERMINAL','UTF8')),'hex'));END IF;
 END IF;
 RETURN result;
END $$;
CREATE FUNCTION settle_reaffirmed_make_up_debt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.state='HOLD' AND NEW.state IN ('PENDING','VERIFIED') THEN PERFORM settle_account_debt_for(NEW.organization_id,(SELECT student_id FROM make_up_credits WHERE id=NEW.credit_id)); END IF;RETURN NULL;
END $$;
CREATE TRIGGER settle_reaffirmed_make_up_debt AFTER UPDATE ON credit_source_state FOR EACH ROW EXECUTE FUNCTION settle_reaffirmed_make_up_debt();
CREATE FUNCTION validate_attendance_credit_result() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT FROM attendance_records ar WHERE ar.id=NEW.attendance_record_id AND ar.organization_id=NEW.organization_id) OR (NEW.attendance_event_id IS NOT NULL AND NOT EXISTS(SELECT FROM attendance_events ev WHERE ev.id=NEW.attendance_event_id AND ev.organization_id=NEW.organization_id AND ev.attendance_record_id=NEW.attendance_record_id)) THEN RAISE EXCEPTION 'Attendance credit audit scope mismatch' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER validate_attendance_credit_result BEFORE INSERT ON attendance_credit_results FOR EACH ROW EXECUTE FUNCTION validate_attendance_credit_result();
CREATE FUNCTION validate_attendance_credit_origin() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT FROM absence_requests a WHERE a.id=NEW.absence_id AND attendance_notice_evidence(a)) THEN RAISE EXCEPTION 'Original attendance notification evidence does not match its notice' USING ERRCODE='23514'; END IF;RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER validate_attendance_credit_origin AFTER INSERT ON attendance_credit_origins DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_attendance_credit_origin();
COMMIT;
