-- Preferences and per-occurrence opt-in are separate from immutable absence policies.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE organizations ADD COLUMN accept_make_up_bookings_by_default boolean NOT NULL DEFAULT false, ADD COLUMN make_up_eligibility_criteria text[] NOT NULL DEFAULT ARRAY['SAME_CLASS_GROUP']::text[];
ALTER TABLE organizations ADD CONSTRAINT supported_make_up_criteria CHECK(make_up_eligibility_criteria=ARRAY['SAME_CLASS_GROUP']::text[]);
ALTER TABLE class_sessions ADD COLUMN accept_make_up_bookings boolean NOT NULL DEFAULT false;
ALTER TABLE make_up_bookings ADD COLUMN regular_enrollment_id uuid REFERENCES enrollments(id), ALTER COLUMN compatibility_id DROP NOT NULL;
ALTER TABLE make_up_bookings ADD CONSTRAINT implicit_compatibility_same_group CHECK(compatibility_id IS NOT NULL OR source_class_group_id=destination_class_group_id);
CREATE OR REPLACE FUNCTION public.notice_destination_decision(org uuid, cid uuid, sid uuid, at_time timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE c make_up_credits; a absence_requests;r make_up_policy_rules;s class_sessions;g class_groups;d absence_eligibility_decisions;reasons text[]:=ARRAY[]::text[];lvl uuid;occupied integer;compat uuid;
BEGIN
 SELECT * INTO c FROM make_up_credits WHERE id=cid AND organization_id=org;
 IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'reasons',ARRAY['CREDIT_NOT_FOUND']); END IF;
 IF c.issuance_basis<>'NOTICE_REPORTED' THEN RETURN jsonb_build_object('eligible',EXISTS(SELECT FROM class_sessions x WHERE x.id=sid AND x.organization_id=org AND x.class_group_id=c.class_group_id AND x.accept_make_up_bookings),'legacy',true,'reasons',CASE WHEN EXISTS(SELECT FROM class_sessions x WHERE x.id=sid AND x.organization_id=org AND x.class_group_id=c.class_group_id AND x.accept_make_up_bookings) THEN ARRAY[]::text[] ELSE ARRAY['SESSION_NOT_ACCEPTING_MAKE_UPS_OR_WRONG_GROUP'] END); END IF;
 SELECT * INTO a FROM absence_requests WHERE id=c.absence_request_id AND organization_id=org;
 SELECT * INTO d FROM absence_eligibility_decisions WHERE absence_id=a.id AND organization_id=org;r:=notice_policy_for(a);
 SELECT * INTO s FROM class_sessions WHERE id=sid AND organization_id=org;
 IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'reasons',ARRAY['DESTINATION_NOT_FOUND']); END IF;
 SELECT * INTO g FROM class_groups WHERE id=s.class_group_id AND organization_id=org;
 IF NOT s.accept_make_up_bookings THEN reasons:=array_append(reasons,'SESSION_NOT_ACCEPTING_MAKE_UPS'); END IF;
 IF make_up_credit_available_quantity(cid,org,at_time)<>1 THEN reasons:=array_append(reasons,'ENTITLEMENT_UNAVAILABLE'); END IF;
 IF make_up_root_session(s.id,org,s.class_group_id)=notice_source_root(a) THEN reasons:=array_append(reasons,'ORIGINAL_OCCURRENCE');END IF;
 IF EXISTS(SELECT FROM attendance_records ar WHERE ar.organization_id=org AND ar.class_session_id=s.id AND ar.student_id=c.student_id AND (ar.status IS NOT NULL OR NOT EXISTS(SELECT FROM section_regular_participants(org,s.id) rp WHERE rp.student_id=ar.student_id AND rp.enrollment_id=ar.enrollment_id))) THEN reasons:=array_append(reasons,'SAVED_REGULAR_PARTICIPATION');END IF;
 IF a.state='WITHDRAWN' THEN reasons:=array_append(reasons,'NOTICE_WITHDRAWN'); END IF;
 IF NOT EXISTS(SELECT FROM students WHERE id=c.student_id AND organization_id=org AND status='ACTIVE') THEN reasons:=array_append(reasons,'STUDENT_INACTIVE'); END IF;
 IF s.status<>'SCHEDULED' OR s.starts_at<=at_time OR g.status<>'ACTIVE' OR make_up_current_session(make_up_root_session(s.id,org,s.class_group_id),org,s.class_group_id)<>s.id THEN reasons:=array_append(reasons,'DESTINATION_UNAVAILABLE'); END IF;
 IF s.ends_at>c.expires_at OR s.starts_at>=c.expires_at THEN reasons:=array_append(reasons,'REPLACEMENT_AFTER_EXPIRY'); END IF;
 IF NOT r.advance_allowed AND s.starts_at<a.starts_at THEN reasons:=array_append(reasons,'ADVANCE_NOT_ALLOWED'); END IF;
 IF r.same_instructor AND s.instructor_id<>a.instructor_id THEN reasons:=array_append(reasons,'INSTRUCTOR_MISMATCH'); END IF;
 SELECT level_id INTO lvl FROM class_group_level_versions WHERE organization_id=org AND class_group_id=s.class_group_id AND tstzrange(effective_from,effective_to,'[)') @> s.starts_at;
 IF r.level_mode='SAME' AND (d.source_level_id IS NULL OR lvl IS DISTINCT FROM d.source_level_id) THEN reasons:=array_append(reasons,'LEVEL_MISMATCH_OR_MISSING'); END IF;
 SELECT id INTO compat FROM class_group_make_up_compatibilities WHERE organization_id=org AND source_class_group_id=c.class_group_id AND destination_class_group_id=s.class_group_id AND enabled;
 IF s.class_group_id<>c.class_group_id THEN reasons:=array_append(reasons,'INCOMPATIBLE_GROUP'); END IF;
 IF EXISTS(SELECT FROM make_up_bookings WHERE organization_id=org AND student_id=c.student_id AND occurrence_root_session_id=make_up_root_session(s.id,org,s.class_group_id) AND status='CONFIRMED') THEN reasons:=array_append(reasons,'DUPLICATE_BOOKING'); END IF;
 IF EXISTS(SELECT FROM attendance_sheets WHERE organization_id=org AND class_session_id=s.id AND status='SUBMITTED') THEN reasons:=array_append(reasons,'ATTENDANCE_SUBMITTED'); END IF;
 occupied:=make_up_occupied_seats(org,s.class_group_id,make_up_root_session(s.id,org,s.class_group_id),s.starts_at);
 IF occupied>LEAST(g.capacity,COALESCE(s.capacity_limit,g.capacity)) OR (occupied>=LEAST(g.capacity,COALESCE(s.capacity_limit,g.capacity)) AND NOT is_regular_participant(org,c.student_id,s.class_group_id,s.attendance_section_id,s.starts_at)) THEN reasons:=array_append(reasons,'CAPACITY_FULL'); END IF;
 RETURN jsonb_build_object('regularParticipation',(SELECT to_jsonb(rp) FROM section_regular_participants(org,s.id) rp WHERE rp.student_id=c.student_id),'sectionId',s.attendance_section_id,'eligible',cardinality(reasons)=0,'reasons',reasons,'rulesId',r.id,'sourceAbsenceId',a.id,'sourceInstructorId',a.instructor_id,'destinationInstructorId',s.instructor_id,'sourceLevelId',d.source_level_id,'destinationLevelId',lvl,'compatibilityId',compat,'occupied',occupied,'capacity',g.capacity,'expiresAt',c.expires_at,'destinationStartsAt',s.starts_at,'destinationEndsAt',s.ends_at,'evaluatedAt',at_time);
END; $function$;
CREATE OR REPLACE FUNCTION public.prepare_make_up_booking()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
  IF NEW.regular_enrollment_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL OR NEW.occurrence_root_session_id IS NOT NULL OR NEW.recurring_schedule_id IS NOT NULL OR NEW.source_occurrence_date IS NOT NULL THEN RAISE EXCEPTION 'Booking identity/time is database-derived' USING ERRCODE='23514'; END IF;
  IF NEW.status<>'CONFIRMED' OR NEW.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Booking must begin confirmed' USING ERRCODE='23514'; END IF;
  IF s.id<>NEW.confirmed_session_id OR s.status<>'SCHEDULED' OR s.starts_at<=now_at THEN RAISE EXCEPTION 'Book a future current scheduled session' USING ERRCODE='23514'; END IF;
  SELECT * INTO grp FROM class_groups WHERE id=NEW.destination_class_group_id AND organization_id=NEW.organization_id;
  IF grp.status<>'ACTIVE' OR NOT EXISTS(SELECT FROM students WHERE id=NEW.student_id AND organization_id=NEW.organization_id AND status='ACTIVE') THEN RAISE EXCEPTION 'Active student and destination group required' USING ERRCODE='23514'; END IF;
  IF NOT s.accept_make_up_bookings OR NEW.source_class_group_id<>NEW.destination_class_group_id THEN RAISE EXCEPTION 'Choose an opted-in session in the same Class Group' USING ERRCODE='23514';END IF;
  IF s.ends_at>c.expires_at OR s.starts_at>=c.expires_at THEN RAISE EXCEPTION 'Replacement must finish within the credit validity period' USING ERRCODE='23514'; END IF;
  SELECT rp.enrollment_id INTO NEW.regular_enrollment_id FROM section_regular_participants(NEW.organization_id,s.id) rp WHERE rp.student_id=NEW.student_id;
  NEW.occurrence_root_session_id:=make_up_root_session(s.id,NEW.organization_id,NEW.destination_class_group_id);
  IF NEW.occurrence_root_session_id=(SELECT notice_source_root(a) FROM absence_requests a WHERE a.id=c.absence_request_id) THEN RAISE EXCEPTION 'Original canonical occurrence is not a replacement' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT FROM attendance_records ar WHERE ar.organization_id=NEW.organization_id AND ar.class_session_id=s.id AND ar.student_id=NEW.student_id AND (ar.enrollment_id IS DISTINCT FROM NEW.regular_enrollment_id OR ar.status IS NOT NULL)) THEN RAISE EXCEPTION 'Saved regular attendance prevents duplicate participation' USING ERRCODE='23514';END IF;
  SELECT * INTO root FROM class_sessions WHERE id=NEW.occurrence_root_session_id;
  IF root.recurring_schedule_id IS NOT NULL AND root.source_occurrence_date IS NULL THEN RAISE EXCEPTION 'Recurring identity is unknown; do not infer legacy dates' USING ERRCODE='23514'; END IF;
  NEW.recurring_schedule_id:=root.recurring_schedule_id;NEW.source_occurrence_date:=root.source_occurrence_date;NEW.confirmed_at:=now_at;
  IF make_up_occupied_seats(NEW.organization_id,NEW.destination_class_group_id,NEW.occurrence_root_session_id,s.starts_at)+(CASE WHEN NEW.regular_enrollment_id IS NULL THEN 1 ELSE 0 END)>LEAST(grp.capacity,COALESCE(s.capacity_limit,grp.capacity)) THEN RAISE EXCEPTION 'Destination occurrence is full' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','cancelled_at','cancellation_starts_at','cancellation_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','cancellation_starts_at','cancellation_reason']) OR OLD.status<>'CONFIRMED' OR NEW.status='CONFIRMED' THEN RAISE EXCEPTION 'Invalid booking transition or immutable-field update' USING ERRCODE='55000'; END IF;
  IF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at OR NEW.cancellation_starts_at IS DISTINCT FROM OLD.cancellation_starts_at THEN RAISE EXCEPTION 'Cancellation time is database-derived' USING ERRCODE='23514'; END IF;
  NEW.cancelled_at:=now_at;NEW.cancellation_starts_at:=s.starts_at;NEW.cancellation_reason:=btrim(NEW.cancellation_reason);
  IF NEW.status IN ('CANCELLED_RESTORED','CANCELLED_FORFEITED') AND make_up_booking_consumed(OLD.id,NEW.organization_id) THEN RAISE EXCEPTION 'Recorded replacement attendance requires audited correction' USING ERRCODE='23514';END IF;
  IF NEW.status IN ('CANCELLED_RESTORED','CANCELLED_FORFEITED') THEN NEW.status:=CASE WHEN s.starts_at-now_at>=COALESCE((SELECT r.cancellation_notice_hours FROM absence_requests a JOIN make_up_policy_rules r ON (r.policy_version_id=a.policy_version_id OR r.class_group_policy_version_id=a.class_group_policy_version_id) WHERE a.id=c.absence_request_id AND c.issuance_basis='NOTICE_REPORTED'),24)*interval '1 hour' THEN 'CANCELLED_RESTORED'::"MakeUpBookingStatus" ELSE 'CANCELLED_FORFEITED'::"MakeUpBookingStatus" END; END IF;
 END IF;
 RETURN NEW;
END; $function$;
CREATE OR REPLACE FUNCTION public.validate_section_participation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
  IF EXISTS(SELECT FROM make_up_bookings x WHERE x.organization_id=org AND x.status='CONFIRMED' AND make_up_current_session(x.occurrence_root_session_id,org,gid)=s.id AND x.regular_enrollment_id IS NULL AND is_regular_participant(org,x.student_id,gid,s.attendance_section_id,s.starts_at)) THEN RAISE EXCEPTION 'Membership would create duplicate regular/make-up participation' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT FROM absence_requests a JOIN make_up_credits c ON c.absence_request_id=a.id WHERE a.resolved_session_id=s.id AND NOT is_regular_participant(org,a.student_id,gid,s.attendance_section_id,s.starts_at)) THEN RAISE EXCEPTION 'Membership would invalidate a frozen original absence; review required' USING ERRCODE='23514';END IF;
 END LOOP;
 RETURN NULL;
END $function$;
CREATE FUNCTION validate_regular_make_up_seat() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org uuid;b record;
BEGIN
 org:=COALESCE(NEW.organization_id,OLD.organization_id);
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 FOR b IN SELECT x.*,make_up_current_session(x.occurrence_root_session_id,org,x.destination_class_group_id) sid FROM make_up_bookings x WHERE x.organization_id=org AND x.status='CONFIRMED' AND x.regular_enrollment_id IS NOT NULL LOOP
 IF EXISTS(SELECT FROM class_sessions s WHERE s.id=b.sid AND s.starts_at>=credit_command_now()) AND NOT EXISTS(SELECT FROM section_regular_participants(org,b.sid) p WHERE p.enrollment_id=b.regular_enrollment_id AND p.student_id=b.student_id) THEN RAISE EXCEPTION 'An existing regular-seat make-up booking retains its enrollment entitlement. Resolve the booking before changing participation.' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['enrollments','enrollment_participation_plans','enrollment_section_memberships','class_sessions'] LOOP EXECUTE format('CREATE CONSTRAINT TRIGGER regular_make_up_entitlement AFTER INSERT OR UPDATE OR DELETE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_regular_make_up_seat()',tab);END LOOP;END $$;
CREATE OR REPLACE FUNCTION make_up_booking_consumed(bid uuid,org uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM make_up_bookings b WHERE b.id=bid AND b.organization_id=org AND b.status::text IN('CONFIRMED','CANCELLED_FORFEITED') AND (b.status::text='CANCELLED_FORFEITED' OR
 EXISTS(SELECT FROM make_up_attendance_records m JOIN attendance_sheets sh ON sh.id=m.attendance_sheet_id WHERE m.booking_id=b.id AND m.organization_id=org AND m.active AND (m.status IN('PRESENT','LATE') OR(sh.status='SUBMITTED'AND m.status IS NOT NULL))) OR
 EXISTS(SELECT FROM attendance_records a JOIN attendance_sheets sh ON sh.id=a.attendance_sheet_id WHERE b.regular_enrollment_id IS NOT NULL AND a.organization_id=org AND a.student_id=b.student_id AND a.enrollment_id=b.regular_enrollment_id AND a.class_session_id=make_up_current_session(b.occurrence_root_session_id,org,b.destination_class_group_id) AND (a.status IN('PRESENT','LATE') OR(sh.status='SUBMITTED'AND a.status IS NOT NULL)))))
$$;
CREATE VIEW make_up_participation_attendance AS
 SELECT m.booking_id,m.organization_id,m.attendance_sheet_id,m.class_session_id,m.class_group_id,m.student_id,m.status,m.active,NULL::uuid regular_enrollment_id FROM make_up_attendance_records m
 UNION ALL
 SELECT b.id,b.organization_id,a.attendance_sheet_id,a.class_session_id,a.class_group_id,a.student_id,a.status,b.status='CONFIRMED',b.regular_enrollment_id FROM make_up_bookings b JOIN attendance_records a ON a.organization_id=b.organization_id AND a.student_id=b.student_id AND a.enrollment_id=b.regular_enrollment_id AND a.class_session_id=make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id) WHERE b.regular_enrollment_id IS NOT NULL;
CREATE FUNCTION prevent_second_make_up_attendance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF EXISTS(SELECT FROM make_up_bookings b WHERE b.id=NEW.booking_id AND b.organization_id=NEW.organization_id AND b.regular_enrollment_id IS NOT NULL) THEN RAISE EXCEPTION 'A regular-seat booking uses the existing regular attendance entry' USING ERRCODE='23514'; END IF; RETURN NEW;END $$;
CREATE TRIGGER regular_seat_attendance_guard BEFORE INSERT ON make_up_attendance_records FOR EACH ROW EXECUTE FUNCTION prevent_second_make_up_attendance();
CREATE OR REPLACE FUNCTION public.resolve_make_up_review(org uuid, rid uuid, expected integer, action text, reason text, key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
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
 IF NOT EXISTS(SELECT FROM make_up_bookings b JOIN make_up_participation_attendance m ON m.booking_id=b.id JOIN attendance_sheets sh ON sh.id=m.attendance_sheet_id WHERE b.credit_id=cid AND b.status='CONFIRMED' AND sh.status='SUBMITTED') THEN RAISE EXCEPTION 'Honor usage requires submitted replacement attendance' USING ERRCODE='23514';END IF;
 END IF;
 INSERT INTO make_up_review_events(organization_id,review_id,command_key,resolution,reason) VALUES(org,rid,key,action,reason) RETURNING * INTO e;
 UPDATE make_up_review_cases SET status='RESOLVED',revision=revision+1,last_resolution_event_id=e.id WHERE id=rid;
 RETURN to_jsonb(e);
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
 unsafe:=EXISTS(SELECT FROM attendance_sheets sh WHERE sh.class_session_id=s.id AND sh.status='SUBMITTED') OR (kind<>'ADMIN_INVALIDATION' AND (s.starts_at<=credit_command_now() OR EXISTS(SELECT FROM make_up_participation_attendance m WHERE m.booking_id=b.id AND m.status IS NOT NULL)));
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
COMMIT;
