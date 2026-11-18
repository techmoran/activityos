-- Expand only. Historical attendance-verified grants retain their rules and timestamps.
ALTER TYPE "MakeUpBookingStatus" ADD VALUE IF NOT EXISTS 'SOURCE_INVALIDATED';
ALTER TYPE "MakeUpBookingEventType" ADD VALUE IF NOT EXISTS 'SOURCE_INVALIDATED';
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
ALTER TABLE make_up_credits ADD COLUMN issuance_basis text NOT NULL DEFAULT 'ATTENDANCE_VERIFIED';
ALTER TABLE make_up_credits ALTER COLUMN qualifying_attendance_record_id DROP NOT NULL;
ALTER TABLE make_up_credits ALTER COLUMN qualifying_session_id DROP NOT NULL;
ALTER TABLE make_up_credits ADD CONSTRAINT credit_issuance_basis_check CHECK (
 (issuance_basis='ATTENDANCE_VERIFIED' AND qualifying_attendance_record_id IS NOT NULL AND qualifying_session_id IS NOT NULL)
 OR (issuance_basis='NOTICE_REPORTED' AND qualifying_attendance_record_id IS NULL AND qualifying_session_id IS NULL));
ALTER TABLE make_up_credits DROP CONSTRAINT make_up_credit_expiry_check;
ALTER TABLE make_up_credits ADD CONSTRAINT make_up_credit_expiry_check CHECK (
 (issuance_basis='ATTENDANCE_VERIFIED' AND expires_at=issued_at+interval '720 hours')
 OR (issuance_basis='NOTICE_REPORTED' AND expires_at>issued_at));

ALTER TABLE make_up_credits ADD CONSTRAINT notice_credit_org_key UNIQUE(id,organization_id);
CREATE TABLE make_up_policy_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 policy_version_id uuid, class_group_policy_version_id uuid, class_group_id uuid,
 minimum_notice_hours integer NOT NULL CHECK(minimum_notice_hours BETWEEN 0 AND 8760),
 enabled boolean NOT NULL, advance_allowed boolean NOT NULL DEFAULT true,
 expiry_days integer NOT NULL DEFAULT 30 CHECK(expiry_days=30),
 expiry_anchor text NOT NULL DEFAULT 'ORIGINAL_SESSION_END' CHECK(expiry_anchor='ORIGINAL_SESSION_END'),
 same_instructor boolean NOT NULL DEFAULT false, level_mode text NOT NULL DEFAULT 'NONE' CHECK(level_mode IN ('NONE','SAME')),
 cancellation_notice_hours integer NOT NULL DEFAULT 24 CHECK(cancellation_notice_hours BETWEEN 0 AND 8760),
 no_show_outcome text NOT NULL DEFAULT 'RETAIN_CONSUMPTION' CHECK(no_show_outcome='RETAIN_CONSUMPTION'),
 excused_outcome text NOT NULL DEFAULT 'RETAIN_CONSUMPTION' CHECK(excused_outcome='RETAIN_CONSUMPTION'),
 max_makeups integer CHECK(max_makeups>0), limit_window_days integer CHECK(limit_window_days BETWEEN 1 AND 366),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((policy_version_id IS NOT NULL AND class_group_policy_version_id IS NULL AND class_group_id IS NULL)
 OR (policy_version_id IS NULL AND class_group_policy_version_id IS NOT NULL AND class_group_id IS NOT NULL)),
 CHECK((max_makeups IS NULL)=(limit_window_days IS NULL)),
 FOREIGN KEY(policy_version_id,organization_id) REFERENCES organization_make_up_policy_versions(id,organization_id),
 FOREIGN KEY(class_group_policy_version_id,organization_id,class_group_id) REFERENCES class_group_make_up_policy_versions(id,organization_id,class_group_id),
 UNIQUE(policy_version_id),UNIQUE(class_group_policy_version_id),UNIQUE(id,organization_id));
CREATE TABLE class_levels (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),UNIQUE(id,organization_id),UNIQUE(organization_id,name));
CREATE TABLE class_group_level_versions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,class_group_id uuid NOT NULL,level_id uuid NOT NULL,effective_from timestamptz NOT NULL,effective_to timestamptz,
 FOREIGN KEY(class_group_id,organization_id) REFERENCES class_groups(id,organization_id),FOREIGN KEY(level_id,organization_id) REFERENCES class_levels(id,organization_id),CHECK(effective_to IS NULL OR effective_to>effective_from),
 EXCLUDE USING gist(organization_id WITH =,class_group_id WITH =,tstzrange(effective_from,effective_to,'[)') WITH &&));
CREATE TABLE absence_eligibility_decisions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,absence_id uuid NOT NULL UNIQUE,rules_id uuid,eligible boolean NOT NULL,reasons text[] NOT NULL,source_level_id uuid,evaluated_at timestamptz NOT NULL,
 FOREIGN KEY(absence_id,organization_id) REFERENCES absence_requests(id,organization_id),FOREIGN KEY(rules_id,organization_id) REFERENCES make_up_policy_rules(id,organization_id),FOREIGN KEY(source_level_id,organization_id) REFERENCES class_levels(id,organization_id),CHECK(eligible=(cardinality(reasons)=0)),UNIQUE(id,organization_id));
CREATE TABLE notice_credit_evidence (credit_id uuid PRIMARY KEY,organization_id uuid NOT NULL,decision_id uuid NOT NULL UNIQUE,anchor_end timestamptz NOT NULL,frozen_timezone text NOT NULL,expires_at timestamptz NOT NULL,calculation_version text NOT NULL DEFAULT 'PG17_LOCAL_CALENDAR_V1',
 FOREIGN KEY(credit_id,organization_id) REFERENCES make_up_credits(id,organization_id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(decision_id,organization_id) REFERENCES absence_eligibility_decisions(id,organization_id));
CREATE TABLE credit_source_state (credit_id uuid PRIMARY KEY,organization_id uuid NOT NULL,state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','VERIFIED','HOLD','INVALIDATED')),revision integer NOT NULL DEFAULT 1,last_event_id uuid,
 FOREIGN KEY(credit_id,organization_id) REFERENCES make_up_credits(id,organization_id));
CREATE TABLE credit_reconciliation_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,credit_id uuid NOT NULL,kind text NOT NULL,command_key uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),evidence jsonb NOT NULL DEFAULT '{}',occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(credit_id,organization_id) REFERENCES make_up_credits(id,organization_id),UNIQUE(organization_id,credit_id,command_key));
CREATE TABLE make_up_review_cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,credit_id uuid NOT NULL UNIQUE,status text NOT NULL DEFAULT 'REQUIRED' CHECK(status IN ('REQUIRED','RESOLVED')),reason text NOT NULL,revision integer NOT NULL DEFAULT 1,
 FOREIGN KEY(credit_id,organization_id) REFERENCES make_up_credits(id,organization_id),UNIQUE(id,organization_id));
CREATE TABLE make_up_review_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,review_id uuid NOT NULL,command_key uuid NOT NULL,resolution text NOT NULL CHECK(resolution IN ('HONOR_USAGE','CONFIRM_INVALIDATION','REAFFIRM_SOURCE')),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),FOREIGN KEY(review_id,organization_id) REFERENCES make_up_review_cases(id,organization_id),UNIQUE(organization_id,command_key));
CREATE TABLE booking_eligibility_evidence (booking_id uuid PRIMARY KEY,organization_id uuid NOT NULL,decision jsonb NOT NULL,CONSTRAINT booking_evidence_scope FOREIGN KEY(booking_id,organization_id,student_id,credit_id) REFERENCES make_up_bookings(id,organization_id,student_id,credit_id) DEFERRABLE INITIALLY DEFERRED,student_id uuid NOT NULL,credit_id uuid NOT NULL);
CREATE TABLE make_up_command_receipts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),command_key uuid NOT NULL,operation text NOT NULL,fingerprint text NOT NULL CHECK(length(fingerprint)=64),result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(organization_id,command_key));
-- Existing grants have a scoped key with student, not id/org alone.
CREATE FUNCTION notice_credit_expiry(ends_at timestamptz,zone text) RETURNS timestamptz LANGUAGE sql STABLE STRICT AS $$
 SELECT ((ends_at AT TIME ZONE zone)+interval '30 days') AT TIME ZONE zone
$$;
CREATE FUNCTION notice_policy_for(a absence_requests) RETURNS make_up_policy_rules LANGUAGE sql STABLE AS $$
 SELECT r FROM make_up_policy_rules r WHERE r.organization_id=a.organization_id AND
 ((a.policy_version_id IS NOT NULL AND r.policy_version_id=a.policy_version_id) OR (a.class_group_policy_version_id IS NOT NULL AND r.class_group_policy_version_id=a.class_group_policy_version_id))
$$;
CREATE FUNCTION initialize_notice_credit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r make_up_policy_rules; reasons text[]:=ARRAY[]::text[]; lvl uuid; decision uuid:=gen_random_uuid();cid uuid:=gen_random_uuid();p_enabled boolean;notice_hours integer;policy_start timestamptz;policy_end timestamptz;periods integer;quota integer;
BEGIN
 IF NEW.state<>'RECORDED' THEN RETURN NEW; END IF;
 r:=notice_policy_for(NEW);
 IF r.id IS NULL THEN INSERT INTO absence_eligibility_decisions(organization_id,absence_id,eligible,reasons,evaluated_at) VALUES(NEW.organization_id,NEW.id,false,ARRAY['NOTICE_POLICY_NOT_CONFIGURED'],NEW.recorded_at); RETURN NEW; END IF; -- No retrofit of legacy grants.
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF NEW.recorded_at>credit_command_now() OR NEW.recorded_at<credit_command_now()-interval '1 minute' THEN RAISE EXCEPTION 'Notice timestamp must be captured by this command' USING ERRCODE='23514'; END IF;
 IF NEW.policy_version_id IS NOT NULL THEN SELECT credits_enabled,minimum_notice_hours,effective_from,effective_to INTO p_enabled,notice_hours,policy_start,policy_end FROM organization_make_up_policy_versions WHERE id=NEW.policy_version_id;
 ELSE SELECT credits_enabled,minimum_notice_hours,effective_from,effective_to INTO p_enabled,notice_hours,policy_start,policy_end FROM class_group_make_up_policy_versions WHERE id=NEW.class_group_policy_version_id; END IF;
 IF policy_start IS NULL OR NEW.recorded_at<policy_start OR (policy_end IS NOT NULL AND NEW.recorded_at>=policy_end) THEN RAISE EXCEPTION 'Recorded policy is not effective at the notice instant' USING ERRCODE='23514';END IF;
 IF NOT r.enabled OR p_enabled IS DISTINCT FROM true THEN reasons:=array_append(reasons,'MAKE_UP_DISABLED'); END IF;
 IF NEW.recorded_at>NEW.starts_at-r.minimum_notice_hours*interval '1 hour' OR NEW.recorded_at>NEW.starts_at-notice_hours*interval '1 hour' THEN reasons:=array_append(reasons,'NOTICE_DEADLINE_MISSED'); END IF;
 IF EXISTS(SELECT FROM attendance_sheets sh WHERE sh.organization_id=NEW.organization_id AND sh.class_session_id=NEW.resolved_session_id AND sh.status='SUBMITTED') THEN reasons:=array_append(reasons,'SOURCE_ATTENDANCE_ALREADY_SUBMITTED'); END IF;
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
END; $$;
CREATE TRIGGER initialize_notice_credit AFTER INSERT ON absence_requests FOR EACH ROW EXECUTE FUNCTION initialize_notice_credit();

CREATE OR REPLACE FUNCTION validate_make_up_credit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a absence_requests%ROWTYPE; p organization_make_up_policy_versions%ROWTYPE;
 mark attendance_records%ROWTYPE; sheet attendance_sheets%ROWTYPE;
 session class_sessions%ROWTYPE; root class_sessions%ROWTYPE; enrollment enrollments%ROWTYPE;
 approval legacy_credit_policy_approvals%ROWTYPE; visited uuid[]:=ARRAY[]::uuid[]; periods integer;
BEGIN

 IF NEW.issuance_basis='NOTICE_REPORTED' THEN
  PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
  SELECT * INTO a FROM absence_requests WHERE id=NEW.absence_request_id AND organization_id=NEW.organization_id FOR UPDATE;
  IF NOT FOUND OR a.state<>'RECORDED' OR a.student_id<>NEW.student_id OR a.enrollment_id<>NEW.enrollment_id OR a.class_group_id<>NEW.class_group_id OR a.policy_version_id IS DISTINCT FROM NEW.policy_version_id OR a.class_group_policy_version_id IS DISTINCT FROM NEW.class_group_policy_version_id OR NEW.legacy_approval_id IS NOT NULL THEN RAISE EXCEPTION 'Invalid notice grant scope' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT FROM absence_eligibility_decisions d WHERE d.absence_id=a.id AND d.organization_id=a.organization_id AND d.eligible AND d.evaluated_at=a.recorded_at) THEN RAISE EXCEPTION 'Eligible notice decision required' USING ERRCODE='23514'; END IF;
  IF NEW.issued_at IS NOT NULL OR NEW.expires_at IS NOT NULL THEN RAISE EXCEPTION 'Server timestamps required' USING ERRCODE='23514'; END IF;
  NEW.issued_at:=credit_command_now();NEW.expires_at:=notice_credit_expiry(a.ends_at,a.time_zone);
  IF NEW.issued_at>=NEW.expires_at THEN RAISE EXCEPTION 'Notice entitlement already expired' USING ERRCODE='23514'; END IF;
  NEW.issuance_evidence:=jsonb_build_object('basis','NOTICE_REPORTED','absenceId',a.id,'originalStartsAt',a.starts_at,'originalEndsAt',a.ends_at,'timezone',a.time_zone,'expiresAt',NEW.expires_at,'calculationVersion','PG17_LOCAL_CALENDAR_V1');
  RETURN NEW;
 END IF;
 -- Shared supported-writer protocol: org -> student -> group advisory/row -> session -> absence -> attendance.
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 PERFORM id FROM students WHERE id=NEW.student_id AND organization_id=NEW.organization_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text),hashtext('class-group:'||NEW.class_group_id::text));
 PERFORM id FROM class_groups WHERE id=NEW.class_group_id AND organization_id=NEW.organization_id FOR UPDATE;
 SELECT * INTO session FROM class_sessions WHERE id=NEW.qualifying_session_id AND organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Source session not found' USING ERRCODE='23503'; END IF;
 SELECT * INTO a FROM absence_requests WHERE id=NEW.absence_request_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Source absence not found' USING ERRCODE='23503'; END IF;
 IF EXISTS(SELECT FROM absence_eligibility_decisions d WHERE d.absence_id=a.id AND d.organization_id=a.organization_id AND d.rules_id IS NOT NULL) THEN RAISE EXCEPTION 'Notice policy cannot use attendance-verified issuance' USING ERRCODE='23514'; END IF;
 SELECT * INTO sheet FROM attendance_sheets WHERE class_session_id=session.id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Submitted attendance required' USING ERRCODE='23514'; END IF;
 SELECT * INTO mark FROM attendance_records WHERE id=NEW.qualifying_attendance_record_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Qualifying attendance not found' USING ERRCODE='23503'; END IF;
 IF a.student_id<>NEW.student_id OR a.policy_version_id IS DISTINCT FROM NEW.policy_version_id OR a.class_group_policy_version_id IS DISTINCT FROM NEW.class_group_policy_version_id OR a.enrollment_id<>NEW.enrollment_id OR a.class_group_id<>NEW.class_group_id
 OR mark.student_id<>NEW.student_id OR mark.enrollment_id<>NEW.enrollment_id OR mark.class_group_id<>NEW.class_group_id OR mark.class_session_id<>session.id OR mark.attendance_sheet_id<>sheet.id THEN
  RAISE EXCEPTION 'Credit source scope mismatch' USING ERRCODE='23503';
 END IF;
 IF a.class_group_policy_version_id IS NOT NULL THEN
  SELECT g.id,g.organization_id,g.version,g.effective_from,g.effective_to,g.minimum_notice_hours,g.eligible_absence_statuses,g.credit_lifetime_days,g.credit_quantity,g.credits_enabled
    INTO p.id,p.organization_id,p.version,p.effective_from,p.effective_to,p.minimum_notice_hours,p.eligible_absence_statuses,p.credit_lifetime_days,p.credit_quantity,p.credits_enabled FROM class_group_make_up_policy_versions g WHERE g.id=a.class_group_policy_version_id AND g.organization_id=NEW.organization_id AND g.class_group_id=a.class_group_id AND g.mode='OVERRIDE';
 ELSE
  SELECT * INTO p FROM organization_make_up_policy_versions WHERE id=a.policy_version_id AND organization_id=NEW.organization_id;
 END IF;
 IF p.id IS NULL OR NOT(tstzrange(p.effective_from,p.effective_to,'[)') @> a.recorded_at) THEN RAISE EXCEPTION 'Recorded policy missing or outside effective interval' USING ERRCODE='23503'; END IF;
 IF p.credits_enabled IS NULL THEN
  SELECT * INTO approval FROM legacy_credit_policy_approvals WHERE id=NEW.legacy_approval_id AND organization_id=NEW.organization_id AND policy_version_id=p.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Legacy credit policy approval required' USING ERRCODE='23514'; END IF;
 ELSIF NOT p.credits_enabled OR NEW.legacy_approval_id IS NOT NULL THEN
  RAISE EXCEPTION 'Policy does not permit this credit approval' USING ERRCODE='23514';
 END IF;
 IF a.state<>'ACKNOWLEDGED' OR sheet.status<>'SUBMITTED' OR mark.status IS NULL OR NOT(mark.status=ANY(p.eligible_absence_statuses)) THEN
  RAISE EXCEPTION 'Acknowledged absence and qualifying submitted attendance required' USING ERRCODE='23514';
 END IF;
 IF NOT a.override_notice AND a.recorded_at>a.starts_at-p.minimum_notice_hours*interval '1 hour' THEN
  RAISE EXCEPTION 'Late notice needs a recorded notice override' USING ERRCODE='23514';
 END IF;
 IF a.starts_at<>session.starts_at OR a.ends_at<>session.ends_at OR session.status='CANCELLED'
 OR EXISTS(SELECT FROM class_sessions WHERE organization_id=NEW.organization_id AND rescheduled_from_session_id=session.id) THEN
  RAISE EXCEPTION 'Source occurrence changed or is not the current noncancelled session' USING ERRCODE='23514';
 END IF;
 root:=session;
 WHILE root.rescheduled_from_session_id IS NOT NULL LOOP
  IF root.id=ANY(visited) OR cardinality(visited)>=32 THEN RAISE EXCEPTION 'Ambiguous source chain' USING ERRCODE='23514'; END IF;
  visited:=array_append(visited,root.id);
  SELECT * INTO root FROM class_sessions WHERE id=root.rescheduled_from_session_id AND organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Source chain missing' USING ERRCODE='23503'; END IF;
 END LOOP;
 IF (a.source_kind='SESSION' AND (root.id IS DISTINCT FROM a.root_session_id OR root.recurring_schedule_id IS NOT NULL))
 OR (a.source_kind='RECURRING' AND (root.recurring_schedule_id IS DISTINCT FROM a.recurring_schedule_id OR root.source_occurrence_date IS DISTINCT FROM a.source_occurrence_date)) THEN
  RAISE EXCEPTION 'Canonical source identity mismatch' USING ERRCODE='23514';
 END IF;
 SELECT * INTO enrollment FROM enrollments WHERE id=NEW.enrollment_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.class_group_id;
 SELECT count(*) INTO periods FROM enrollments WHERE organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.class_group_id AND enrolled_at<=session.starts_at AND (ended_at IS NULL OR ended_at>session.starts_at);
 IF enrollment.id IS NULL OR enrollment.enrolled_at>session.starts_at OR (enrollment.ended_at IS NOT NULL AND enrollment.ended_at<=session.starts_at) OR periods<>1 THEN
  RAISE EXCEPTION 'Historical enrollment invalid or ambiguous' USING ERRCODE='23514';
 END IF;
 IF NEW.issued_at IS NOT NULL OR NEW.expires_at IS NOT NULL THEN RAISE EXCEPTION 'Credit timestamps are database-derived' USING ERRCODE='23514'; END IF;
 NEW.issued_at:=credit_command_now();
 IF session.ends_at>NEW.issued_at THEN RAISE EXCEPTION 'Source session has not ended' USING ERRCODE='23514'; END IF;
 NEW.expires_at:=NEW.issued_at+interval '720 hours';
 NEW.issuance_evidence:=NEW.issuance_evidence||jsonb_build_object('policyVersionId',NEW.policy_version_id,'classGroupPolicyVersionId',NEW.class_group_policy_version_id,'policyScope',CASE WHEN NEW.class_group_policy_version_id IS NULL THEN 'ORGANIZATION' ELSE 'CLASS_GROUP' END,'legacyApprovalId',NEW.legacy_approval_id,'attendanceRecordId',mark.id,'attendanceStatus',mark.status,'sheetId',sheet.id,'sheetRevision',sheet.revision,'enrollmentId',enrollment.id,'sourceSessionId',session.id,'startsAt',session.starts_at,'endsAt',session.ends_at,'issuedAt',NEW.issued_at,'expiresAt',NEW.expires_at,'quantity',1,'lifetimeHours',720,'noticeEvaluation',a.notice_evaluation,'noticeOverride',a.override_notice);
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION make_up_credit_available_quantity(p_credit uuid,p_organization uuid,p_as_of timestamptz DEFAULT credit_command_now()) RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN p_as_of<c.issued_at OR p_as_of>=c.expires_at OR EXISTS(SELECT FROM credit_source_state s WHERE s.credit_id=c.id AND s.state IN ('HOLD','INVALIDATED')) THEN 0::bigint ELSE COALESCE((SELECT sum(CASE WHEN t.transaction_type::text IN ('ISSUE','RESTORE') THEN t.quantity::bigint WHEN t.transaction_type::text='FORFEIT' THEN 0::bigint ELSE -t.quantity::bigint END) FROM credit_transactions t WHERE t.credit_id=c.id AND t.occurred_at<=p_as_of),0) END FROM make_up_credits c WHERE c.id=p_credit AND c.organization_id=p_organization
$$;
CREATE FUNCTION notice_destination_decision(org uuid,cid uuid,sid uuid,at_time timestamptz) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE c make_up_credits; a absence_requests;r make_up_policy_rules;s class_sessions;g class_groups;d absence_eligibility_decisions;reasons text[]:=ARRAY[]::text[];lvl uuid;occupied integer;compat uuid;
BEGIN
 SELECT * INTO c FROM make_up_credits WHERE id=cid AND organization_id=org;
 IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'reasons',ARRAY['CREDIT_NOT_FOUND']); END IF;
 IF c.issuance_basis<>'NOTICE_REPORTED' THEN RETURN jsonb_build_object('eligible',true,'legacy',true); END IF;
 SELECT * INTO a FROM absence_requests WHERE id=c.absence_request_id AND organization_id=org;
 SELECT * INTO d FROM absence_eligibility_decisions WHERE absence_id=a.id AND organization_id=org;r:=notice_policy_for(a);
 SELECT * INTO s FROM class_sessions WHERE id=sid AND organization_id=org;
 IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'reasons',ARRAY['DESTINATION_NOT_FOUND']); END IF;
 SELECT * INTO g FROM class_groups WHERE id=s.class_group_id AND organization_id=org;
 IF make_up_credit_available_quantity(cid,org,at_time)<>1 THEN reasons:=array_append(reasons,'ENTITLEMENT_UNAVAILABLE'); END IF;
 IF a.state='WITHDRAWN' THEN reasons:=array_append(reasons,'NOTICE_WITHDRAWN'); END IF;
 IF NOT EXISTS(SELECT FROM students WHERE id=c.student_id AND organization_id=org AND status='ACTIVE') THEN reasons:=array_append(reasons,'STUDENT_INACTIVE'); END IF;
 IF s.status<>'SCHEDULED' OR s.starts_at<=at_time OR g.status<>'ACTIVE' OR make_up_current_session(make_up_root_session(s.id,org,s.class_group_id),org,s.class_group_id)<>s.id THEN reasons:=array_append(reasons,'DESTINATION_UNAVAILABLE'); END IF;
 IF s.ends_at>c.expires_at OR s.starts_at>=c.expires_at THEN reasons:=array_append(reasons,'REPLACEMENT_AFTER_EXPIRY'); END IF;
 IF NOT r.advance_allowed AND s.starts_at<a.starts_at THEN reasons:=array_append(reasons,'ADVANCE_NOT_ALLOWED'); END IF;
 IF r.same_instructor AND s.instructor_id<>a.instructor_id THEN reasons:=array_append(reasons,'INSTRUCTOR_MISMATCH'); END IF;
 SELECT level_id INTO lvl FROM class_group_level_versions WHERE organization_id=org AND class_group_id=s.class_group_id AND tstzrange(effective_from,effective_to,'[)') @> s.starts_at;
 IF r.level_mode='SAME' AND (d.source_level_id IS NULL OR lvl IS DISTINCT FROM d.source_level_id) THEN reasons:=array_append(reasons,'LEVEL_MISMATCH_OR_MISSING'); END IF;
 SELECT id INTO compat FROM class_group_make_up_compatibilities WHERE organization_id=org AND source_class_group_id=c.class_group_id AND destination_class_group_id=s.class_group_id AND enabled;
 IF compat IS NULL THEN reasons:=array_append(reasons,'INCOMPATIBLE_GROUP'); END IF;
 IF EXISTS(SELECT FROM enrollments WHERE organization_id=org AND student_id=c.student_id AND class_group_id=s.class_group_id AND enrolled_at<=s.starts_at AND (ended_at IS NULL OR ended_at>s.starts_at)) THEN reasons:=array_append(reasons,'REGULAR_PARTICIPATION'); END IF;
 IF EXISTS(SELECT FROM make_up_bookings WHERE organization_id=org AND student_id=c.student_id AND occurrence_root_session_id=make_up_root_session(s.id,org,s.class_group_id) AND status='CONFIRMED') THEN reasons:=array_append(reasons,'DUPLICATE_BOOKING'); END IF;
 IF EXISTS(SELECT FROM attendance_sheets WHERE organization_id=org AND class_session_id=s.id AND status='SUBMITTED') THEN reasons:=array_append(reasons,'ATTENDANCE_SUBMITTED'); END IF;
 occupied:=make_up_occupied_seats(org,s.class_group_id,make_up_root_session(s.id,org,s.class_group_id),s.starts_at);
 IF occupied>=g.capacity THEN reasons:=array_append(reasons,'CAPACITY_FULL'); END IF;
 RETURN jsonb_build_object('eligible',cardinality(reasons)=0,'reasons',reasons,'rulesId',r.id,'sourceAbsenceId',a.id,'sourceInstructorId',a.instructor_id,'destinationInstructorId',s.instructor_id,'sourceLevelId',d.source_level_id,'destinationLevelId',lvl,'compatibilityId',compat,'occupied',occupied,'capacity',g.capacity,'expiresAt',c.expires_at,'destinationStartsAt',s.starts_at,'destinationEndsAt',s.ends_at,'evaluatedAt',at_time);
END; $$;
CREATE FUNCTION validate_notice_booking() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE decision jsonb;
BEGIN
 IF (SELECT issuance_basis FROM make_up_credits WHERE id=NEW.credit_id)<>'NOTICE_REPORTED' THEN RETURN NEW; END IF;
 decision:=notice_destination_decision(NEW.organization_id,NEW.credit_id,NEW.confirmed_session_id,credit_command_now());
 IF NOT (decision->>'eligible')::boolean THEN RAISE EXCEPTION 'Notice booking ineligible: %',decision->'reasons' USING ERRCODE='23514'; END IF;
 -- Runs before INSERT, under prepare_make_up_booking subject locks (trigger order).
 INSERT INTO booking_eligibility_evidence(booking_id,organization_id,student_id,credit_id,decision) VALUES(NEW.id,NEW.organization_id,NEW.student_id,NEW.credit_id,decision);
 RETURN NEW;
END; $$;
CREATE TRIGGER z_validate_notice_booking BEFORE INSERT ON make_up_bookings FOR EACH ROW EXECUTE FUNCTION validate_notice_booking();
CREATE FUNCTION reconcile_notice_credit(org uuid,cid uuid,kind text,reason text,key uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE c make_up_credits;b make_up_bookings;s class_sessions;eid uuid:=gen_random_uuid();bid_event uuid;consume uuid;qty bigint;newstate text;review uuid;unsafe boolean:=false;terminal text;result jsonb;prior record;
BEGIN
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
  SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text='FORFEIT' THEN 0 ELSE -quantity END),0) INTO qty FROM credit_transactions WHERE credit_id=cid;
  IF qty=1 THEN
   terminal:=CASE WHEN credit_command_now()>=c.expires_at THEN 'EXPIRE' ELSE 'REVOKE' END;
   INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,booking_id,booking_event_id)
    VALUES(gen_random_uuid(),org,c.student_id,cid,terminal::"CreditTransactionType",1,reason,md5(key::text||':TERMINAL')::uuid,encode(sha256(convert_to(key::text||':TERMINAL','UTF8')),'hex'),CASE WHEN terminal='EXPIRE' THEN b.id ELSE NULL END,CASE WHEN terminal='EXPIRE' THEN bid_event ELSE NULL END);
  END IF;
 END IF;
 RETURN result;
END; $$;

CREATE FUNCTION notice_source_root(a absence_requests) RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN a.resolved_session_id IS NOT NULL THEN make_up_root_session(a.resolved_session_id,a.organization_id,a.class_group_id) ELSE (SELECT saved.id FROM class_sessions saved WHERE saved.organization_id=a.organization_id AND saved.class_group_id=a.class_group_id AND saved.recurring_schedule_id=a.recurring_schedule_id AND saved.source_occurrence_date=a.source_occurrence_date AND saved.rescheduled_from_session_id IS NULL) END
$$;
CREATE FUNCTION reconcile_notice_source(org uuid,sid uuid,kind text,key uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE item record;mark text;mark_enrollment uuid;policy organization_make_up_policy_versions;allowed text[];eventkind text;
BEGIN
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 FOR item IN SELECT c.id,a.id aid,a.student_id,a.policy_version_id,a.class_group_policy_version_id,a.enrollment_id FROM make_up_credits c JOIN absence_requests a ON a.id=c.absence_request_id
 WHERE c.organization_id=org AND c.issuance_basis='NOTICE_REPORTED' AND
 notice_source_root(a)=make_up_root_session(sid,org,(SELECT class_group_id FROM class_sessions WHERE id=sid AND organization_id=org)) ORDER BY c.id LOOP
 eventkind:=kind;
 IF kind='ATTENDANCE' THEN
 SELECT ar.status::text,ar.enrollment_id INTO mark,mark_enrollment FROM attendance_records ar JOIN attendance_sheets sh ON sh.id=ar.attendance_sheet_id WHERE ar.organization_id=org AND ar.class_session_id=sid AND ar.student_id=item.student_id AND sh.status='SUBMITTED';
 IF item.policy_version_id IS NOT NULL THEN SELECT eligible_absence_statuses::text[] INTO allowed FROM organization_make_up_policy_versions WHERE id=item.policy_version_id;ELSE SELECT eligible_absence_statuses::text[] INTO allowed FROM class_group_make_up_policy_versions WHERE id=item.class_group_policy_version_id;END IF;
 IF mark IN ('PRESENT','LATE') THEN eventkind:='ORIGINAL_ATTENDED';ELSIF mark=ANY(allowed) AND mark_enrollment=item.enrollment_id THEN eventkind:='VERIFIED';ELSE eventkind:='SOURCE_CHANGED';END IF;
 END IF;
 PERFORM reconcile_notice_credit(org,item.id,eventkind,'Source event: '||eventkind,md5(key::text||item.id::text)::uuid);
 END LOOP;
END; $$;
CREATE FUNCTION notice_attendance_reconciliation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item record;
BEGIN
 IF NEW.status='SUBMITTED' AND OLD.status='DRAFT' THEN
  FOR item IN SELECT b.credit_id FROM make_up_bookings b JOIN make_up_credits c ON c.id=b.credit_id JOIN credit_source_state st ON st.credit_id=c.id
   WHERE b.organization_id=NEW.organization_id AND b.status='CONFIRMED' AND make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id)=NEW.class_session_id AND st.state IN ('HOLD','INVALIDATED') LOOP
   RAISE EXCEPTION 'Replacement source requires administrator review' USING ERRCODE='23514';
  END LOOP;
  PERFORM reconcile_notice_source(NEW.organization_id,NEW.class_session_id,'ATTENDANCE',md5(NEW.id::text||':SUBMITTED')::uuid);
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER notice_attendance_reconciliation AFTER UPDATE OF status ON attendance_sheets FOR EACH ROW EXECUTE FUNCTION notice_attendance_reconciliation();
CREATE FUNCTION notice_session_reconciliation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='CANCELLED' AND OLD.status<>'CANCELLED' THEN
  PERFORM reconcile_notice_source(NEW.organization_id,NEW.id,CASE WHEN EXISTS(SELECT FROM class_sessions WHERE rescheduled_from_session_id=NEW.id) THEN 'SOURCE_CHANGED' ELSE 'SOURCE_CANCELLED' END,md5(NEW.id::text||':CANCELLED')::uuid);
 ELSIF (NEW.starts_at,NEW.ends_at,NEW.instructor_id,NEW.time_zone) IS DISTINCT FROM (OLD.starts_at,OLD.ends_at,OLD.instructor_id,OLD.time_zone) THEN
  PERFORM reconcile_notice_source(NEW.organization_id,NEW.id,'SOURCE_CHANGED',md5(NEW.id::text||to_jsonb(NEW)::text||':EDITED')::uuid);
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER notice_session_reconciliation AFTER UPDATE ON class_sessions FOR EACH ROW EXECUTE FUNCTION notice_session_reconciliation();

CREATE OR REPLACE FUNCTION prepare_credit_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c make_up_credits%ROWTYPE; as_of timestamptz; typ text:=NEW.transaction_type::text; e make_up_booking_events%ROWTYPE; prior credit_transactions%ROWTYPE; q bigint; outstanding bigint; terminals bigint;
BEGIN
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
 SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text='FORFEIT' THEN 0 ELSE -quantity END),0),
 count(*) FILTER(WHERE transaction_type::text='CONSUME')-count(*) FILTER(WHERE transaction_type::text IN ('RESTORE','FORFEIT')),
 count(*) FILTER(WHERE transaction_type::text IN ('EXPIRE','REVOKE','FORFEIT')) INTO q,outstanding,terminals FROM credit_transactions WHERE credit_id=c.id;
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
END; $$;
CREATE OR REPLACE FUNCTION prepare_make_up_booking() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c make_up_credits%ROWTYPE; s class_sessions%ROWTYPE; root class_sessions%ROWTYPE; grp class_groups%ROWTYPE; now_at timestamptz; leaf uuid;
BEGIN
 IF TG_OP='DELETE' OR TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'Booking history cannot be deleted' USING ERRCODE='55000'; END IF;
 PERFORM lock_make_up_booking_subject(NEW.organization_id,NEW.student_id,NEW.source_class_group_id,NEW.destination_class_group_id,NEW.confirmed_session_id,NEW.credit_id);
 SELECT * INTO c FROM make_up_credits WHERE id=NEW.credit_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.source_class_group_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credit booking scope mismatch' USING ERRCODE='23503'; END IF;
 leaf:=make_up_current_session(make_up_root_session(NEW.confirmed_session_id,NEW.organization_id,NEW.destination_class_group_id),NEW.organization_id,NEW.destination_class_group_id);
 SELECT * INTO s FROM class_sessions WHERE id=leaf;
 now_at:=credit_command_now();
 IF TG_OP='INSERT' THEN
  IF NEW.confirmed_at IS NOT NULL OR NEW.occurrence_root_session_id IS NOT NULL OR NEW.recurring_schedule_id IS NOT NULL OR NEW.source_occurrence_date IS NOT NULL THEN RAISE EXCEPTION 'Booking identity/time is database-derived' USING ERRCODE='23514'; END IF;
  IF NEW.status<>'CONFIRMED' OR NEW.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Booking must begin confirmed' USING ERRCODE='23514'; END IF;
  IF s.id<>NEW.confirmed_session_id OR s.status<>'SCHEDULED' OR s.starts_at<=now_at THEN RAISE EXCEPTION 'Book a future current scheduled session' USING ERRCODE='23514'; END IF;
  SELECT * INTO grp FROM class_groups WHERE id=NEW.destination_class_group_id AND organization_id=NEW.organization_id;
  IF grp.status<>'ACTIVE' OR NOT EXISTS(SELECT FROM students WHERE id=NEW.student_id AND organization_id=NEW.organization_id AND status='ACTIVE') THEN RAISE EXCEPTION 'Active student and destination group required' USING ERRCODE='23514'; END IF;
  PERFORM id FROM class_group_make_up_compatibilities WHERE id=NEW.compatibility_id AND organization_id=NEW.organization_id AND source_class_group_id=NEW.source_class_group_id AND destination_class_group_id=NEW.destination_class_group_id AND enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'Explicit directional compatibility required' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM enrollments WHERE organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.destination_class_group_id AND enrolled_at<=s.starts_at AND (ended_at IS NULL OR ended_at>s.starts_at)) THEN RAISE EXCEPTION 'Student already has a regular seat' USING ERRCODE='23514'; END IF;
  NEW.occurrence_root_session_id:=make_up_root_session(s.id,NEW.organization_id,NEW.destination_class_group_id);
  SELECT * INTO root FROM class_sessions WHERE id=NEW.occurrence_root_session_id;
  IF root.recurring_schedule_id IS NOT NULL AND root.source_occurrence_date IS NULL THEN RAISE EXCEPTION 'Recurring identity is unknown; do not infer legacy dates' USING ERRCODE='23514'; END IF;
  NEW.recurring_schedule_id:=root.recurring_schedule_id;NEW.source_occurrence_date:=root.source_occurrence_date;NEW.confirmed_at:=now_at;
  IF make_up_occupied_seats(NEW.organization_id,NEW.destination_class_group_id,NEW.occurrence_root_session_id,s.starts_at)>=grp.capacity THEN RAISE EXCEPTION 'Destination occurrence is full' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','cancelled_at','cancellation_starts_at','cancellation_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','cancellation_starts_at','cancellation_reason']) OR OLD.status<>'CONFIRMED' OR NEW.status='CONFIRMED' THEN RAISE EXCEPTION 'Invalid booking transition or immutable-field update' USING ERRCODE='55000'; END IF;
  IF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at OR NEW.cancellation_starts_at IS DISTINCT FROM OLD.cancellation_starts_at THEN RAISE EXCEPTION 'Cancellation time is database-derived' USING ERRCODE='23514'; END IF;
  NEW.cancelled_at:=now_at;NEW.cancellation_starts_at:=s.starts_at;NEW.cancellation_reason:=btrim(NEW.cancellation_reason);
  IF NEW.status IN ('CANCELLED_RESTORED','CANCELLED_FORFEITED') THEN NEW.status:=CASE WHEN s.starts_at-now_at>=COALESCE((SELECT r.cancellation_notice_hours FROM absence_requests a JOIN make_up_policy_rules r ON (r.policy_version_id=a.policy_version_id OR r.class_group_policy_version_id=a.class_group_policy_version_id) WHERE a.id=c.absence_request_id AND c.issuance_basis='NOTICE_REPORTED'),24)*interval '1 hour' THEN 'CANCELLED_RESTORED'::"MakeUpBookingStatus" ELSE 'CANCELLED_FORFEITED'::"MakeUpBookingStatus" END; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION prepare_make_up_booking_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b make_up_bookings%ROWTYPE;
BEGIN
 SELECT * INTO b FROM make_up_bookings WHERE id=NEW.booking_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND credit_id=NEW.credit_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Booking event scope mismatch' USING ERRCODE='23503'; END IF;
 IF NEW.occurred_at IS NOT NULL OR NEW.actor_id IS NOT NULL OR NEW.evidence IS NOT NULL THEN RAISE EXCEPTION 'Event time/evidence/actor are server-derived' USING ERRCODE='23514'; END IF;
 IF NEW.event_type='CONFIRMED' THEN
  IF b.status<>'CONFIRMED' OR NEW.idempotency_key<>b.idempotency_key OR NEW.command_fingerprint<>b.command_fingerprint THEN RAISE EXCEPTION 'Confirmation event mismatch' USING ERRCODE='23514'; END IF;
  NEW.occurred_at:=b.confirmed_at;
 ELSE
  IF (NEW.event_type='STUDENT_CANCELLED_RESTORED' AND b.status<>'CANCELLED_RESTORED') OR (NEW.event_type='STUDENT_CANCELLED_FORFEITED' AND b.status<>'CANCELLED_FORFEITED') OR (NEW.event_type='PROVIDER_CANCELLED' AND b.status<>'PROVIDER_CANCELLED') OR (NEW.event_type::text='SOURCE_INVALIDATED' AND b.status::text<>'SOURCE_INVALIDATED') OR b.status='CONFIRMED' THEN RAISE EXCEPTION 'Cancellation event mismatch' USING ERRCODE='23514'; END IF;
  IF NEW.reason IS DISTINCT FROM b.cancellation_reason THEN RAISE EXCEPTION 'Cancellation reason mismatch' USING ERRCODE='23514'; END IF;
  NEW.occurred_at:=b.cancelled_at;
 END IF;
 NEW.evidence:=jsonb_build_object('status',b.status,'occurrenceRootSessionId',b.occurrence_root_session_id,'confirmedSessionId',b.confirmed_session_id,'recurringScheduleId',b.recurring_schedule_id,'sourceOccurrenceDate',b.source_occurrence_date,'evaluatedStartsAt',b.cancellation_starts_at,'originalExpiresAt',(SELECT expires_at FROM make_up_credits WHERE id=b.credit_id));
 RETURN NEW;
END; $$;
CREATE FUNCTION notice_withdrawal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c record;
BEGIN
 IF NEW.state='WITHDRAWN' AND OLD.state IS DISTINCT FROM NEW.state THEN
 FOR c IN SELECT id,issuance_basis FROM make_up_credits WHERE absence_request_id=NEW.id AND organization_id=NEW.organization_id LOOP
 IF c.issuance_basis='ATTENDANCE_VERIFIED' THEN RAISE EXCEPTION 'Issued legacy credit prevents withdrawal' USING ERRCODE='23514'; END IF;
 PERFORM reconcile_notice_credit(NEW.organization_id,c.id,'NOTICE_WITHDRAWN',NEW.withdrawal_reason,md5(NEW.id::text||':WITHDRAWN')::uuid);
 END LOOP;
 END IF;RETURN NEW;
END; $$;
DROP TRIGGER absence_credit_withdrawal_guard ON absence_requests;
CREATE TRIGGER absence_credit_withdrawal_guard BEFORE UPDATE OF state ON absence_requests FOR EACH ROW EXECUTE FUNCTION notice_withdrawal_guard();
CREATE FUNCTION require_notice_credit_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.issuance_basis='NOTICE_REPORTED' AND NOT EXISTS(SELECT FROM notice_credit_evidence e JOIN absence_eligibility_decisions d ON d.id=e.decision_id JOIN credit_source_state st ON st.credit_id=e.credit_id WHERE e.credit_id=NEW.id AND e.organization_id=NEW.organization_id AND e.anchor_end=(SELECT ends_at FROM absence_requests WHERE id=NEW.absence_request_id) AND e.expires_at=NEW.expires_at AND e.expires_at=notice_credit_expiry(e.anchor_end,e.frozen_timezone) AND d.absence_id=NEW.absence_request_id AND d.eligible) THEN RAISE EXCEPTION 'Complete immutable notice grant evidence required' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER notice_credit_evidence_required AFTER INSERT ON make_up_credits DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_notice_credit_evidence();
CREATE FUNCTION protect_notice_policy_creation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF EXISTS(SELECT FROM absence_requests a WHERE (a.policy_version_id=NEW.policy_version_id OR a.class_group_policy_version_id=NEW.class_group_policy_version_id)) THEN RAISE EXCEPTION 'Append a new policy version instead of retrofitting recorded notices' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER protect_notice_policy_creation BEFORE INSERT ON make_up_policy_rules FOR EACH ROW EXECUTE FUNCTION protect_notice_policy_creation();
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['make_up_policy_rules','class_levels','class_group_level_versions','absence_eligibility_decisions','notice_credit_evidence','credit_reconciliation_events','make_up_review_events','booking_eligibility_evidence','make_up_command_receipts'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation()',t);
 EXECUTE format('CREATE TRIGGER immutable_history_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation()',t);
 END LOOP;
END $$;

CREATE FUNCTION protect_credit_source_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'Source history cannot be erased' USING ERRCODE='55000'; END IF;
 IF NEW.credit_id<>OLD.credit_id OR NEW.organization_id<>OLD.organization_id OR NEW.revision<>OLD.revision+1 OR NEW.last_event_id IS NOT DISTINCT FROM OLD.last_event_id OR NOT EXISTS(SELECT FROM credit_reconciliation_events e WHERE e.id=NEW.last_event_id AND e.credit_id=NEW.credit_id AND e.organization_id=NEW.organization_id AND e.evidence->>'state'=NEW.state) THEN RAISE EXCEPTION 'Source state requires matching new immutable event' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER source_projection_guard BEFORE UPDATE OR DELETE ON credit_source_state FOR EACH ROW EXECUTE FUNCTION protect_credit_source_projection();
CREATE TRIGGER source_projection_no_truncate BEFORE TRUNCATE ON credit_source_state FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER review_no_delete BEFORE DELETE ON make_up_review_cases FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER review_no_truncate BEFORE TRUNCATE ON make_up_review_cases FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE FUNCTION resolve_make_up_review(org uuid,rid uuid,expected integer,action text,reason text,key uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE rv make_up_review_cases;e make_up_review_events;cid uuid;aid uuid;orig absence_requests;current_source class_sessions;event_id uuid:=gen_random_uuid();result jsonb;
BEGIN
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 SELECT * INTO e FROM make_up_review_events WHERE organization_id=org AND command_key=key;
 IF FOUND THEN IF e.review_id<>rid OR e.resolution<>action OR e.reason<>reason THEN RAISE EXCEPTION 'Idempotency key reused' USING ERRCODE='23514';END IF;RETURN to_jsonb(e);END IF;
 SELECT * INTO rv FROM make_up_review_cases WHERE id=rid AND organization_id=org FOR UPDATE;
 IF NOT FOUND OR rv.revision<>expected OR rv.status<>'REQUIRED' OR action NOT IN ('HONOR_USAGE','CONFIRM_INVALIDATION','REAFFIRM_SOURCE') OR length(btrim(reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Stale or invalid review command' USING ERRCODE='23514'; END IF;
 cid:=rv.credit_id;
 IF action='REAFFIRM_SOURCE' THEN
 IF (SELECT state FROM credit_source_state WHERE credit_id=cid)<>'HOLD' THEN RAISE EXCEPTION 'Only reschedule holds may be reaffirmed' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT FROM credit_source_state st JOIN credit_reconciliation_events ev ON ev.id=st.last_event_id WHERE st.credit_id=cid AND ev.kind='SOURCE_CHANGED') THEN RAISE EXCEPTION 'Destination changes require cancellation or a separate audited correction' USING ERRCODE='23514';END IF;
 SELECT a.* INTO orig FROM absence_requests a JOIN make_up_credits c ON c.absence_request_id=a.id WHERE c.id=cid;
 IF notice_source_root(orig) IS NULL THEN RAISE EXCEPTION 'Save the current source explicitly before reaffirming' USING ERRCODE='23514'; END IF;
 SELECT * INTO current_source FROM class_sessions WHERE id=make_up_current_session(notice_source_root(orig),org,orig.class_group_id);
 IF current_source.status<>'SCHEDULED' OR current_source.starts_at<=credit_command_now() OR NOT EXISTS(SELECT FROM enrollments WHERE id=orig.enrollment_id AND enrolled_at<=current_source.starts_at AND (ended_at IS NULL OR ended_at>current_source.starts_at)) THEN RAISE EXCEPTION 'Current source or exact enrollment cannot be reaffirmed' USING ERRCODE='23514'; END IF;
 INSERT INTO credit_reconciliation_events(id,organization_id,credit_id,kind,command_key,reason,evidence) VALUES(event_id,org,cid,'REAFFIRMED',key,reason,jsonb_build_object('state','PENDING','currentSourceId',current_source.id,'frozenExpiryRetained',true));
 UPDATE credit_source_state SET state='PENDING',revision=revision+1,last_event_id=event_id WHERE credit_id=cid;
 ELSIF action='CONFIRM_INVALIDATION' THEN PERFORM reconcile_notice_credit(org,cid,'ADMIN_INVALIDATION',reason,key);
 ELSE
 IF (SELECT state FROM credit_source_state WHERE credit_id=cid)<>'INVALIDATED' THEN RAISE EXCEPTION 'Honor usage only resolves preserved invalidated usage' USING ERRCODE='23514';END IF;
 IF NOT EXISTS(SELECT FROM make_up_bookings b JOIN make_up_attendance_records m ON m.booking_id=b.id JOIN attendance_sheets sh ON sh.id=m.attendance_sheet_id WHERE b.credit_id=cid AND b.status='CONFIRMED' AND sh.status='SUBMITTED') THEN RAISE EXCEPTION 'Honor usage requires submitted replacement attendance' USING ERRCODE='23514';END IF;
 END IF;
 INSERT INTO make_up_review_events(organization_id,review_id,command_key,resolution,reason) VALUES(org,rid,key,action,reason) RETURNING * INTO e;
 UPDATE make_up_review_cases SET status='RESOLVED',revision=revision+1,last_resolution_event_id=e.id WHERE id=rid;
 RETURN to_jsonb(e);
END; $$;

ALTER TABLE make_up_review_cases ADD COLUMN last_resolution_event_id uuid REFERENCES make_up_review_events(id);
CREATE FUNCTION protect_make_up_review_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id<>OLD.id OR NEW.credit_id<>OLD.credit_id OR NEW.organization_id<>OLD.organization_id OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Review identity/revision immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status='RESOLVED' THEN
  IF NEW.last_resolution_event_id IS NOT DISTINCT FROM OLD.last_resolution_event_id OR NOT EXISTS(SELECT FROM make_up_review_events e WHERE e.id=NEW.last_resolution_event_id AND e.review_id=NEW.id AND e.organization_id=NEW.organization_id) THEN RAISE EXCEPTION 'Resolution requires a matching new immutable review event' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='REQUIRED' THEN
  IF NOT EXISTS(SELECT FROM credit_source_state st JOIN credit_reconciliation_events e ON e.id=st.last_event_id WHERE st.credit_id=NEW.credit_id AND st.organization_id=NEW.organization_id AND e.reason=NEW.reason AND (e.evidence->>'reviewRequired')::boolean) THEN RAISE EXCEPTION 'Review requires source evidence' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END; $$;
CREATE TRIGGER protect_make_up_review_projection BEFORE UPDATE ON make_up_review_cases FOR EACH ROW EXECUTE FUNCTION protect_make_up_review_projection();
CREATE FUNCTION notice_destination_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item record;r make_up_policy_rules;a absence_requests;lvl uuid;
BEGIN
 FOR item IN SELECT b.credit_id FROM make_up_bookings b JOIN make_up_credits c ON c.id=b.credit_id WHERE b.organization_id=NEW.organization_id AND b.status='CONFIRMED' AND c.issuance_basis='NOTICE_REPORTED' AND b.destination_class_group_id=NEW.class_group_id AND make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id)=NEW.id LOOP
  SELECT a0.* INTO a FROM absence_requests a0 JOIN make_up_credits c ON c.absence_request_id=a0.id WHERE c.id=item.credit_id;r:=notice_policy_for(a);
  SELECT level_id INTO lvl FROM class_group_level_versions WHERE organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id AND tstzrange(effective_from,effective_to,'[)') @> NEW.starts_at;
  IF NEW.ends_at>(SELECT expires_at FROM make_up_credits WHERE id=item.credit_id) OR (r.same_instructor AND NEW.instructor_id<>a.instructor_id) OR (NOT r.advance_allowed AND NEW.starts_at<a.starts_at) OR (r.level_mode='SAME' AND (lvl IS NULL OR lvl IS DISTINCT FROM (SELECT source_level_id FROM absence_eligibility_decisions WHERE absence_id=a.id))) THEN
   PERFORM reconcile_notice_credit(NEW.organization_id,item.credit_id,'DESTINATION_CHANGED','Replacement changed outside its recorded policy',md5(NEW.id::text||to_jsonb(NEW)::text||item.credit_id::text||':DESTINATION_CHANGED')::uuid);
  END IF;
 END LOOP;RETURN NEW;
END; $$;
CREATE TRIGGER notice_destination_changed AFTER INSERT OR UPDATE ON class_sessions FOR EACH ROW EXECUTE FUNCTION notice_destination_changed();

-- Existing projected notices remain protected without activating recurring creation.
CREATE FUNCTION notice_projection_dependency_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j jsonb:=to_jsonb(NEW);org uuid:=(j->>'organization_id')::uuid;item record;change_kind text:='SOURCE_CHANGED';reason text;boundary timestamptz;
BEGIN
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 IF TG_TABLE_NAME='recurring_schedule_pauses' THEN
  IF NEW.cancelled_at IS NOT NULL THEN RETURN NEW; END IF;
  change_kind:='SOURCE_CANCELLED';
 END IF;
 reason:='Projected source dependency changed: '||TG_TABLE_NAME;
 FOR item IN SELECT c.id FROM make_up_credits c JOIN absence_requests a ON a.id=c.absence_request_id JOIN credit_source_state st ON st.credit_id=c.id WHERE c.organization_id=org AND c.issuance_basis='NOTICE_REPORTED' AND a.source_kind='RECURRING' AND notice_source_root(a) IS NULL AND st.state<>'INVALIDATED'
 AND (j->>'class_group_id' IS NULL OR a.class_group_id=(j->>'class_group_id')::uuid)
 AND (j->>'schedule_id' IS NULL OR a.recurring_schedule_id=(j->>'schedule_id')::uuid)
 AND (TG_TABLE_NAME<>'recurring_schedules' OR a.recurring_schedule_id=(j->>'id')::uuid)
 AND (TG_TABLE_NAME<>'recurring_schedule_pauses' OR (a.source_occurrence_date>=(j->>'starts_on')::date AND (j->>'ends_before' IS NULL OR a.source_occurrence_date<(j->>'ends_before')::date))) ORDER BY c.id LOOP
 PERFORM reconcile_notice_credit(org,item.id,change_kind,reason,md5(TG_TABLE_NAME||j::text||item.id::text)::uuid);
 END LOOP;RETURN NEW;
END; $$;
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['recurring_schedules','recurring_schedule_versions','recurring_schedule_pauses','organization_timezone_versions','class_group_instructor_assignments'] LOOP
 EXECUTE format('CREATE TRIGGER notice_projection_dependency_changed AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION notice_projection_dependency_changed()',t);
END LOOP;END $$;

CREATE FUNCTION notice_invalid_restoration_closed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.transaction_type::text='RESTORE' AND EXISTS(SELECT FROM credit_source_state WHERE credit_id=NEW.credit_id AND state='INVALIDATED') AND NOT EXISTS(SELECT FROM credit_transactions WHERE credit_id=NEW.credit_id AND transaction_type::text IN ('REVOKE','EXPIRE')) THEN RAISE EXCEPTION 'Invalidated restoration requires an atomic terminal entry' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER notice_invalid_restoration_closed AFTER INSERT ON credit_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION notice_invalid_restoration_closed();
COMMIT;
