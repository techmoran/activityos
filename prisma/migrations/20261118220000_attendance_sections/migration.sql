-- Additive attendance sections. Never infer a historical cohort from a weekday.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
CREATE TABLE attendance_sections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,class_group_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(class_group_id,organization_id) REFERENCES class_groups(id,organization_id),
 UNIQUE(id,organization_id,class_group_id),UNIQUE(organization_id,class_group_id,name));
ALTER TABLE class_sessions ADD COLUMN attendance_section_id uuid;
ALTER TABLE class_sessions ADD CONSTRAINT session_section_scope FOREIGN KEY(attendance_section_id,organization_id,class_group_id) REFERENCES attendance_sections(id,organization_id,class_group_id);
ALTER TABLE recurring_schedules ADD COLUMN attendance_section_id uuid;
ALTER TABLE recurring_schedules ADD CONSTRAINT schedule_section_scope FOREIGN KEY(attendance_section_id,organization_id,class_group_id) REFERENCES attendance_sections(id,organization_id,class_group_id);
CREATE TABLE enrollment_participation_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,enrollment_id uuid NOT NULL,student_id uuid NOT NULL,class_group_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('ALL_GROUP_SESSIONS','SECTION_BOUND')),effective_from timestamptz NOT NULL,effective_to timestamptz,
 command_key uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(effective_to IS NULL OR effective_to>effective_from),
 FOREIGN KEY(enrollment_id,organization_id,student_id,class_group_id) REFERENCES enrollments(id,organization_id,student_id,class_group_id),
 UNIQUE(id,organization_id,class_group_id),UNIQUE(organization_id,command_key),
 EXCLUDE USING gist(organization_id WITH =,enrollment_id WITH =,tstzrange(effective_from,effective_to,'[)') WITH &&));
CREATE TABLE enrollment_section_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,class_group_id uuid NOT NULL,plan_id uuid NOT NULL,section_id uuid NOT NULL,
 effective_from timestamptz NOT NULL,effective_to timestamptz,CHECK(effective_to IS NULL OR effective_to>effective_from),
 FOREIGN KEY(plan_id,organization_id,class_group_id) REFERENCES enrollment_participation_plans(id,organization_id,class_group_id),
 FOREIGN KEY(section_id,organization_id,class_group_id) REFERENCES attendance_sections(id,organization_id,class_group_id),
 EXCLUDE USING gist(plan_id WITH =,section_id WITH =,tstzrange(effective_from,effective_to,'[)') WITH &&));
CREATE TABLE regular_participation_evidence (
 attendance_record_id uuid PRIMARY KEY REFERENCES attendance_records(id),organization_id uuid NOT NULL REFERENCES organizations(id),
 enrollment_id uuid NOT NULL REFERENCES enrollments(id),section_id uuid NOT NULL REFERENCES attendance_sections(id),
 plan_id uuid REFERENCES enrollment_participation_plans(id),membership_id uuid REFERENCES enrollment_section_memberships(id),
 evaluated_start timestamptz NOT NULL,evidence jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE absence_participation_evidence (
 absence_id uuid PRIMARY KEY REFERENCES absence_requests(id),organization_id uuid NOT NULL REFERENCES organizations(id),
 enrollment_id uuid NOT NULL REFERENCES enrollments(id),section_id uuid NOT NULL REFERENCES attendance_sections(id),
 plan_id uuid REFERENCES enrollment_participation_plans(id),membership_id uuid REFERENCES enrollment_section_memberships(id),
 evaluated_start timestamptz NOT NULL,evidence jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());

-- No plan ever, or before its first boundary, preserves the legacy ALL behavior.
-- An explicitly configured plan gap or an empty SECTION_BOUND plan is an error, not an opt-out.
CREATE FUNCTION regular_participation(org uuid,gid uuid,section uuid,at_time timestamptz)
RETURNS TABLE(enrollment_id uuid,student_id uuid,plan_id uuid,membership_id uuid,mode text) LANGUAGE plpgsql STABLE AS $$
DECLARE e enrollments;p enrollment_participation_plans;m enrollment_section_memberships;periods integer;
BEGIN
 IF section IS NOT NULL AND NOT EXISTS(SELECT FROM attendance_sections s WHERE s.id=section AND s.organization_id=org AND s.class_group_id=gid) THEN RAISE EXCEPTION 'Section scope is invalid' USING ERRCODE='23514';END IF;
 FOR e IN SELECT * FROM enrollments WHERE organization_id=org AND class_group_id=gid AND enrolled_at<=at_time AND (ended_at IS NULL OR ended_at>at_time) ORDER BY id LOOP
  SELECT count(*) INTO periods FROM enrollments x WHERE x.organization_id=org AND x.class_group_id=gid AND x.student_id=e.student_id AND x.enrolled_at<=at_time AND (x.ended_at IS NULL OR x.ended_at>at_time);
  IF periods<>1 THEN RAISE EXCEPTION 'Historical enrollment is ambiguous' USING ERRCODE='23514';END IF;
  enrollment_id:=e.id;student_id:=e.student_id;plan_id:=NULL;membership_id:=NULL;mode:='ALL_GROUP_SESSIONS';
  IF section IS NULL THEN RETURN NEXT;CONTINUE;END IF;
  SELECT * INTO p FROM enrollment_participation_plans x WHERE x.organization_id=org AND x.enrollment_id=e.id AND tstzrange(x.effective_from,x.effective_to,'[)') @> at_time;
  IF NOT FOUND THEN
   IF EXISTS(SELECT FROM enrollment_participation_plans x WHERE x.enrollment_id=e.id AND x.effective_from<=at_time) THEN RAISE EXCEPTION 'Participation plan evidence is missing' USING ERRCODE='23514';END IF;
   RETURN NEXT;CONTINUE;
  END IF;
  plan_id:=p.id;mode:=p.mode;
  IF p.mode='ALL_GROUP_SESSIONS' THEN RETURN NEXT;CONTINUE;END IF;
  IF NOT EXISTS(SELECT FROM enrollment_section_memberships x WHERE x.plan_id=p.id AND tstzrange(x.effective_from,x.effective_to,'[)') @> at_time) THEN RAISE EXCEPTION 'Section membership evidence is missing' USING ERRCODE='23514';END IF;
  SELECT * INTO m FROM enrollment_section_memberships x WHERE x.plan_id=p.id AND x.section_id=section AND tstzrange(x.effective_from,x.effective_to,'[)') @> at_time;
  IF FOUND THEN membership_id:=m.id;RETURN NEXT;END IF;
 END LOOP;
END $$;
CREATE FUNCTION is_regular_participant(org uuid,student uuid,gid uuid,section uuid,at_time timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM regular_participation(org,gid,section,at_time) r WHERE r.student_id=student)
$$;
CREATE FUNCTION section_regular_participants(org uuid,sid uuid) RETURNS TABLE(enrollment_id uuid,student_id uuid,plan_id uuid,membership_id uuid,mode text) LANGUAGE sql STABLE AS $$
 SELECT r.* FROM class_sessions s CROSS JOIN LATERAL regular_participation(org,s.class_group_id,s.attendance_section_id,s.starts_at) r WHERE s.id=sid AND s.organization_id=org
$$;
CREATE FUNCTION protect_section_identity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inherited uuid;
BEGIN
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF TG_TABLE_NAME='recurring_schedules' THEN
  IF TG_OP='UPDATE' AND NEW.attendance_section_id IS DISTINCT FROM OLD.attendance_section_id AND EXISTS(SELECT FROM class_sessions WHERE recurring_schedule_id=NEW.id) THEN RAISE EXCEPTION 'Materialized series section is immutable' USING ERRCODE='55000';END IF;
 ELSE
  IF NEW.rescheduled_from_session_id IS NOT NULL THEN SELECT attendance_section_id INTO inherited FROM class_sessions WHERE id=NEW.rescheduled_from_session_id AND organization_id=NEW.organization_id;IF NEW.attendance_section_id IS NOT NULL AND NEW.attendance_section_id IS DISTINCT FROM inherited THEN RAISE EXCEPTION 'Rescheduling retains section identity' USING ERRCODE='23514';END IF;NEW.attendance_section_id:=inherited;
  ELSIF NEW.recurring_schedule_id IS NOT NULL THEN SELECT attendance_section_id INTO inherited FROM recurring_schedules WHERE id=NEW.recurring_schedule_id AND organization_id=NEW.organization_id;IF NEW.attendance_section_id IS NOT NULL AND NEW.attendance_section_id IS DISTINCT FROM inherited THEN RAISE EXCEPTION 'Materialization retains section identity' USING ERRCODE='23514';END IF;NEW.attendance_section_id:=inherited;END IF;
  IF TG_OP='UPDATE' AND NEW.attendance_section_id IS DISTINCT FROM OLD.attendance_section_id AND (EXISTS(SELECT FROM attendance_sheets WHERE class_session_id=OLD.id) OR EXISTS(SELECT FROM absence_requests WHERE resolved_session_id=OLD.id) OR EXISTS(SELECT FROM make_up_bookings WHERE confirmed_session_id=OLD.id OR occurrence_root_session_id=OLD.id)) THEN RAISE EXCEPTION 'Saved participation section cannot be reclassified' USING ERRCODE='55000';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_section_identity BEFORE INSERT OR UPDATE ON class_sessions FOR EACH ROW EXECUTE FUNCTION protect_section_identity();
CREATE TRIGGER a_schedule_section_identity BEFORE INSERT OR UPDATE ON recurring_schedules FOR EACH ROW EXECUTE FUNCTION protect_section_identity();
CREATE FUNCTION protect_participation_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Participation history is immutable' USING ERRCODE='55000';END IF;
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-'effective_to') IS DISTINCT FROM (to_jsonb(OLD)-'effective_to') OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL OR NEW.effective_to<=credit_command_now()) THEN RAISE EXCEPTION 'Append participation versions; only a future close is permitted' USING ERRCODE='55000';END IF;
 IF TG_OP='INSERT' AND NEW.effective_from<credit_command_now()-interval '1 minute' THEN RAISE EXCEPTION 'Participation changes cannot rewrite history' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_participation_plan BEFORE INSERT OR UPDATE OR DELETE ON enrollment_participation_plans FOR EACH ROW EXECUTE FUNCTION protect_participation_plan();
CREATE FUNCTION protect_section_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p enrollment_participation_plans;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Section membership history is immutable' USING ERRCODE='55000';END IF;
 SELECT * INTO p FROM enrollment_participation_plans WHERE id=NEW.plan_id;
 PERFORM id FROM organizations WHERE id=p.organization_id FOR UPDATE;
 IF p.mode<>'SECTION_BOUND' OR NEW.effective_from<p.effective_from OR NEW.effective_from<credit_command_now()-interval '1 minute' THEN RAISE EXCEPTION 'Membership requires a current or future scoped SECTION_BOUND plan' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_section_membership BEFORE INSERT OR UPDATE OR DELETE ON enrollment_section_memberships FOR EACH ROW EXECUTE FUNCTION protect_section_membership();
CREATE FUNCTION capture_regular_participation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s class_sessions;r record;
BEGIN
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=NEW.class_session_id AND organization_id=NEW.organization_id;
 IF s.attendance_section_id IS NULL THEN RETURN NEW;END IF;
 SELECT * INTO r FROM section_regular_participants(NEW.organization_id,s.id) WHERE enrollment_id=NEW.enrollment_id AND student_id=NEW.student_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Regular attendance requires occurrence-specific participation' USING ERRCODE='23514';END IF;
 INSERT INTO regular_participation_evidence(attendance_record_id,organization_id,enrollment_id,section_id,plan_id,membership_id,evaluated_start,evidence) VALUES(NEW.id,NEW.organization_id,NEW.enrollment_id,s.attendance_section_id,r.plan_id,r.membership_id,s.starts_at,to_jsonb(r));RETURN NEW;
END $$;
CREATE TRIGGER capture_regular_participation AFTER INSERT ON attendance_records FOR EACH ROW EXECUTE FUNCTION capture_regular_participation();
CREATE FUNCTION capture_absence_participation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE section uuid;r record;
BEGIN
 IF NEW.resolved_session_id IS NOT NULL THEN SELECT attendance_section_id INTO section FROM class_sessions WHERE id=NEW.resolved_session_id AND organization_id=NEW.organization_id;
 ELSE SELECT attendance_section_id INTO section FROM recurring_schedules WHERE id=NEW.recurring_schedule_id AND organization_id=NEW.organization_id;END IF;
 IF section IS NULL THEN RETURN NEW;END IF;
 SELECT * INTO r FROM regular_participation(NEW.organization_id,NEW.class_group_id,section,NEW.starts_at) WHERE enrollment_id=NEW.enrollment_id AND student_id=NEW.student_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Absence requires a regular seat in this occurrence' USING ERRCODE='23514';END IF;
 INSERT INTO absence_participation_evidence(absence_id,organization_id,enrollment_id,section_id,plan_id,membership_id,evaluated_start,evidence) VALUES(NEW.id,NEW.organization_id,NEW.enrollment_id,section,r.plan_id,r.membership_id,NEW.starts_at,to_jsonb(r));RETURN NEW;
END $$;
CREATE TRIGGER a_capture_absence_participation AFTER INSERT ON absence_requests FOR EACH ROW EXECUTE FUNCTION capture_absence_participation();
CREATE OR REPLACE FUNCTION make_up_occupied_seats(org uuid,grp uuid,root uuid,starts timestamptz) RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT count(*) FROM (
 SELECT r.student_id FROM class_sessions s CROSS JOIN LATERAL regular_participation(org,grp,s.attendance_section_id,starts) r WHERE s.id=make_up_current_session(root,org,grp)
 UNION SELECT r.student_id FROM attendance_records r WHERE r.organization_id=org AND r.class_session_id=make_up_current_session(root,org,grp)
 UNION SELECT student_id FROM make_up_bookings WHERE organization_id=org AND destination_class_group_id=grp AND occurrence_root_session_id=root AND status='CONFIRMED') participants
$$;
-- Additional section-wide conflict checks run at transaction end, sharing the organization lock.
CREATE FUNCTION validate_section_participation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org uuid;gid uuid;s class_sessions;cap integer;b record;p enrollment_participation_plans;
BEGIN
 org:=COALESCE(NEW.organization_id,OLD.organization_id);gid:=COALESCE(NEW.class_group_id,OLD.class_group_id);
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 IF TG_TABLE_NAME='enrollment_participation_plans' THEN
  SELECT * INTO p FROM enrollment_participation_plans WHERE id=NEW.id;
  IF p.mode='SECTION_BOUND' AND NOT EXISTS(SELECT FROM enrollment_section_memberships m WHERE m.plan_id=p.id AND m.effective_from<=p.effective_from AND (m.effective_to IS NULL OR m.effective_to>p.effective_from)) THEN RAISE EXCEPTION 'SECTION_BOUND plan needs effective membership in the same transaction' USING ERRCODE='23514';END IF;
 END IF;
 SELECT capacity INTO cap FROM class_groups WHERE id=gid AND organization_id=org;
 FOR s IN SELECT * FROM class_sessions WHERE organization_id=org AND class_group_id=gid AND attendance_section_id IS NOT NULL AND starts_at>=credit_command_now() AND status='SCHEDULED' LOOP
  IF make_up_occupied_seats(org,gid,make_up_root_session(s.id,org,gid),s.starts_at)>cap THEN RAISE EXCEPTION 'Section occurrence capacity exceeded' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT FROM attendance_records a WHERE a.class_session_id=s.id AND NOT EXISTS(SELECT FROM section_regular_participants(org,s.id) r WHERE r.enrollment_id=a.enrollment_id AND r.student_id=a.student_id)) THEN RAISE EXCEPTION 'Saved regular attendance would lose participation; review required' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT FROM make_up_bookings x WHERE x.organization_id=org AND x.status='CONFIRMED' AND make_up_current_session(x.occurrence_root_session_id,org,gid)=s.id AND is_regular_participant(org,x.student_id,gid,s.attendance_section_id,s.starts_at)) THEN RAISE EXCEPTION 'Membership would create duplicate regular/make-up participation' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT FROM absence_requests a JOIN make_up_credits c ON c.absence_request_id=a.id WHERE a.resolved_session_id=s.id AND NOT is_regular_participant(org,a.student_id,gid,s.attendance_section_id,s.starts_at)) THEN RAISE EXCEPTION 'Membership would invalidate a frozen original absence; review required' USING ERRCODE='23514';END IF;
 END LOOP;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER section_plan_conflicts AFTER INSERT OR UPDATE ON enrollment_participation_plans DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_section_participation();
CREATE CONSTRAINT TRIGGER section_membership_conflicts AFTER INSERT ON enrollment_section_memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_section_participation();
CREATE CONSTRAINT TRIGGER section_session_conflicts AFTER INSERT OR UPDATE ON class_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_section_participation();
CREATE CONSTRAINT TRIGGER section_enrollment_conflicts AFTER INSERT OR UPDATE OR DELETE ON enrollments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_section_participation();
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['attendance_sections','regular_participation_evidence','absence_participation_evidence'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['attendance_sections','enrollment_participation_plans','enrollment_section_memberships','regular_participation_evidence','absence_participation_evidence'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_history_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation()',t);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION notice_destination_decision(org uuid,cid uuid,sid uuid,at_time timestamptz) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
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
 IF make_up_root_session(s.id,org,s.class_group_id)=notice_source_root(a) THEN reasons:=array_append(reasons,'ORIGINAL_OCCURRENCE');END IF;
 IF EXISTS(SELECT FROM attendance_records ar WHERE ar.organization_id=org AND ar.class_session_id=s.id AND ar.student_id=c.student_id) THEN reasons:=array_append(reasons,'SAVED_REGULAR_PARTICIPATION');END IF;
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
 IF is_regular_participant(org,c.student_id,s.class_group_id,s.attendance_section_id,s.starts_at) THEN reasons:=array_append(reasons,'REGULAR_PARTICIPATION'); END IF;
 IF EXISTS(SELECT FROM make_up_bookings WHERE organization_id=org AND student_id=c.student_id AND occurrence_root_session_id=make_up_root_session(s.id,org,s.class_group_id) AND status='CONFIRMED') THEN reasons:=array_append(reasons,'DUPLICATE_BOOKING'); END IF;
 IF EXISTS(SELECT FROM attendance_sheets WHERE organization_id=org AND class_session_id=s.id AND status='SUBMITTED') THEN reasons:=array_append(reasons,'ATTENDANCE_SUBMITTED'); END IF;
 occupied:=make_up_occupied_seats(org,s.class_group_id,make_up_root_session(s.id,org,s.class_group_id),s.starts_at);
 IF occupied>=g.capacity THEN reasons:=array_append(reasons,'CAPACITY_FULL'); END IF;
 RETURN jsonb_build_object('sectionId',s.attendance_section_id,'eligible',cardinality(reasons)=0,'reasons',reasons,'rulesId',r.id,'sourceAbsenceId',a.id,'sourceInstructorId',a.instructor_id,'destinationInstructorId',s.instructor_id,'sourceLevelId',d.source_level_id,'destinationLevelId',lvl,'compatibilityId',compat,'occupied',occupied,'capacity',g.capacity,'expiresAt',c.expires_at,'destinationStartsAt',s.starts_at,'destinationEndsAt',s.ends_at,'evaluatedAt',at_time);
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
  IF is_regular_participant(NEW.organization_id,NEW.student_id,s.class_group_id,s.attendance_section_id,s.starts_at) THEN RAISE EXCEPTION 'Student already has a regular seat' USING ERRCODE='23514'; END IF;
  NEW.occurrence_root_session_id:=make_up_root_session(s.id,NEW.organization_id,NEW.destination_class_group_id);
  IF NEW.occurrence_root_session_id=(SELECT notice_source_root(a) FROM absence_requests a WHERE a.id=c.absence_request_id) THEN RAISE EXCEPTION 'Original canonical occurrence is not a replacement' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT FROM attendance_records ar WHERE ar.organization_id=NEW.organization_id AND ar.class_session_id=s.id AND ar.student_id=NEW.student_id) THEN RAISE EXCEPTION 'Saved regular attendance prevents duplicate participation' USING ERRCODE='23514';END IF;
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

CREATE OR REPLACE FUNCTION resolve_make_up_review(org uuid,rid uuid,expected integer,action text,reason text,key uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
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
 IF NOT is_regular_participant(org,orig.student_id,current_source.class_group_id,current_source.attendance_section_id,current_source.starts_at) OR current_source.status<>'SCHEDULED' OR current_source.starts_at<=credit_command_now() OR NOT EXISTS(SELECT FROM enrollments WHERE id=orig.enrollment_id AND enrolled_at<=current_source.starts_at AND (ended_at IS NULL OR ended_at>current_source.starts_at)) THEN RAISE EXCEPTION 'Current source or exact enrollment cannot be reaffirmed' USING ERRCODE='23514'; END IF;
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
COMMIT;
