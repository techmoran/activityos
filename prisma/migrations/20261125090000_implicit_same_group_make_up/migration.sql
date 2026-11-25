-- Same-group identity needs no manual mapping; explicit disabled directions remain denied.
-- No attendance, credits, enrollments or compatibility records are modified.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.notice_destination_decision(org uuid, cid uuid, sid uuid, at_time timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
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
 IF (compat IS NULL AND s.class_group_id<>c.class_group_id) OR EXISTS(SELECT FROM class_group_make_up_compatibilities x WHERE x.organization_id=org AND x.source_class_group_id=c.class_group_id AND x.destination_class_group_id=s.class_group_id AND NOT x.enabled) THEN reasons:=array_append(reasons,'INCOMPATIBLE_GROUP'); END IF;
 IF is_regular_participant(org,c.student_id,s.class_group_id,s.attendance_section_id,s.starts_at) THEN reasons:=array_append(reasons,'REGULAR_PARTICIPATION'); END IF;
 IF EXISTS(SELECT FROM make_up_bookings WHERE organization_id=org AND student_id=c.student_id AND occurrence_root_session_id=make_up_root_session(s.id,org,s.class_group_id) AND status='CONFIRMED') THEN reasons:=array_append(reasons,'DUPLICATE_BOOKING'); END IF;
 IF EXISTS(SELECT FROM attendance_sheets WHERE organization_id=org AND class_session_id=s.id AND status='SUBMITTED') THEN reasons:=array_append(reasons,'ATTENDANCE_SUBMITTED'); END IF;
 occupied:=make_up_occupied_seats(org,s.class_group_id,make_up_root_session(s.id,org,s.class_group_id),s.starts_at);
 IF occupied>=g.capacity THEN reasons:=array_append(reasons,'CAPACITY_FULL'); END IF;
 RETURN jsonb_build_object('sectionId',s.attendance_section_id,'eligible',cardinality(reasons)=0,'reasons',reasons,'rulesId',r.id,'sourceAbsenceId',a.id,'sourceInstructorId',a.instructor_id,'destinationInstructorId',s.instructor_id,'sourceLevelId',d.source_level_id,'destinationLevelId',lvl,'compatibilityId',compat,'occupied',occupied,'capacity',g.capacity,'expiresAt',c.expires_at,'destinationStartsAt',s.starts_at,'destinationEndsAt',s.ends_at,'evaluatedAt',at_time);
END; $function$;


COMMIT;
