-- New changes only; delivery is off until validated and explicitly enabled.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE organizations ADD COLUMN session_reschedule_emails_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN session_cancellation_emails_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE parent_preferences ADD COLUMN schedule_changes boolean NOT NULL DEFAULT false;
CREATE TABLE session_change_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 session_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('RESCHEDULE','CANCELLATION')),
 previous_values jsonb NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(session_id,organization_id) REFERENCES class_sessions(id,organization_id)
);
CREATE TABLE session_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 event_id uuid NOT NULL REFERENCES session_change_events(id),session_id uuid NOT NULL,
 guardian_id uuid NOT NULL,account_id uuid NOT NULL REFERENCES user_accounts(id),recipient text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('RESCHEDULE','CANCELLATION')),payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),first_attempt_at timestamptz,attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),lease_until timestamptz,processed_at timestamptz,failed_at timestamptz,suppressed_at timestamptz,last_error text,provider_message_id text,
 FOREIGN KEY(session_id,organization_id) REFERENCES class_sessions(id,organization_id),
 FOREIGN KEY(guardian_id,organization_id) REFERENCES guardians(id,organization_id),UNIQUE(event_id,recipient)
);
CREATE INDEX session_notifications_org_created ON session_notifications(organization_id,created_at);
CREATE INDEX session_notifications_pending ON session_notifications(next_attempt_at);
CREATE FUNCTION capture_session_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE replacement class_sessions;dest class_sessions;org organizations;teacher instructors;k text;body jsonb;
BEGIN
 IF OLD.status<>'SCHEDULED' OR OLD.starts_at<=clock_timestamp() THEN RETURN NULL;END IF;
 IF NEW.status='CANCELLED' THEN
  SELECT * INTO replacement FROM class_sessions WHERE rescheduled_from_session_id=OLD.id AND organization_id=OLD.organization_id;
  IF FOUND THEN k:='RESCHEDULE';dest:=replacement;ELSE k:='CANCELLATION';dest:=NEW;END IF;
 ELSIF NEW.status='SCHEDULED' AND (OLD.starts_at,OLD.ends_at) IS DISTINCT FROM (NEW.starts_at,NEW.ends_at) THEN k:='RESCHEDULE';dest:=NEW;
 ELSE RETURN NULL;END IF;
 SELECT * INTO org FROM organizations WHERE id=NEW.organization_id;
 IF (k='RESCHEDULE' AND NOT org.session_reschedule_emails_enabled) OR (k='CANCELLATION' AND NOT org.session_cancellation_emails_enabled) THEN RETURN NULL;END IF;
 SELECT * INTO teacher FROM instructors WHERE id=dest.instructor_id AND organization_id=NEW.organization_id;
 body:=jsonb_build_object('version',1,'organization',org.name,'className',(SELECT name FROM class_groups WHERE id=NEW.class_group_id AND organization_id=NEW.organization_id),'instructor',concat_ws(' ',teacher.first_name,teacher.last_name),'oldStartsAt',OLD.starts_at,'oldEndsAt',OLD.ends_at,'oldTimeZone',OLD.time_zone,'startsAt',dest.starts_at,'endsAt',dest.ends_at,'timeZone',dest.time_zone,'location',dest.location,'reason',CASE WHEN k='CANCELLATION' THEN NEW.cancellation_reason ELSE NULL END,'sessionId',dest.id);
 INSERT INTO session_change_events(organization_id,session_id,kind,previous_values,payload)VALUES(NEW.organization_id,OLD.id,k,to_jsonb(OLD),body);
 RETURN NULL;
END $$;
CREATE TRIGGER session_change_capture AFTER UPDATE ON class_sessions FOR EACH ROW EXECUTE FUNCTION capture_session_change();
CREATE FUNCTION queue_session_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- Resolve the original occurrence, not the replacement date. Include actual make-up
 -- participants, even when provider cancellation already reconciled their booking.
 INSERT INTO session_notifications(organization_id,event_id,session_id,guardian_id,account_id,recipient,kind,payload)
 SELECT NEW.organization_id,NEW.id,NEW.session_id,g.id,gr.account_id,lower(g.email),NEW.kind,
 NEW.payload||jsonb_build_object('students',jsonb_agg(DISTINCT concat_ws(' ',st.first_name,st.last_name)),'studentIds',jsonb_agg(DISTINCT st.id))
 FROM (
  SELECT student_id FROM regular_participation(NEW.organization_id,(NEW.previous_values->>'class_group_id')::uuid,(NEW.previous_values->>'attendance_section_id')::uuid,(NEW.previous_values->>'starts_at')::timestamptz)
  UNION SELECT student_id FROM attendance_records WHERE organization_id=NEW.organization_id AND class_session_id=NEW.session_id
  UNION SELECT b.student_id FROM make_up_bookings b WHERE b.organization_id=NEW.organization_id
   AND b.occurrence_root_session_id=make_up_root_session(NEW.session_id,NEW.organization_id,(NEW.previous_values->>'class_group_id')::uuid)
   AND (b.status='CONFIRMED' OR EXISTS(SELECT FROM make_up_booking_events e WHERE e.booking_id=b.id AND e.event_type='PROVIDER_CANCELLED' AND e.xmin::text::bigint=txid_current()%4294967296))
 ) audience JOIN students st ON st.id=audience.student_id AND st.organization_id=NEW.organization_id
 JOIN guardian_students gs ON gs.student_id=st.id AND gs.organization_id=NEW.organization_id AND gs.login_enabled
 JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=NEW.organization_id
 JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=NEW.organization_id
 JOIN parent_preferences p ON p.account_id=gr.account_id AND p.schedule_changes
 WHERE g.email IS NOT NULL AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.organization_id=g.organization_id AND gi.guardian_id=g.id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email)
 GROUP BY g.id,gr.account_id,lower(g.email) ON CONFLICT(event_id,recipient) DO NOTHING;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER session_notification_queue AFTER INSERT ON session_change_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION queue_session_notifications();
CREATE FUNCTION protect_session_mail_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='session_change_events' OR TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Class change email history is immutable' USING ERRCODE='55000';END IF;
 IF (NEW.organization_id,NEW.event_id,NEW.session_id,NEW.guardian_id,NEW.account_id,NEW.recipient,NEW.kind,NEW.payload,NEW.created_at) IS DISTINCT FROM (OLD.organization_id,OLD.event_id,OLD.session_id,OLD.guardian_id,OLD.account_id,OLD.recipient,OLD.kind,OLD.payload,OLD.created_at) THEN RAISE EXCEPTION 'Class change email evidence is immutable' USING ERRCODE='55000';END IF;RETURN NEW;
END $$;
CREATE TRIGGER session_change_immutable BEFORE UPDATE OR DELETE ON session_change_events FOR EACH ROW EXECUTE FUNCTION protect_session_mail_evidence();
CREATE TRIGGER session_change_no_truncate BEFORE TRUNCATE ON session_change_events FOR EACH STATEMENT EXECUTE FUNCTION protect_session_mail_evidence();
CREATE TRIGGER session_notification_immutable BEFORE UPDATE OR DELETE ON session_notifications FOR EACH ROW EXECUTE FUNCTION protect_session_mail_evidence();
CREATE TRIGGER session_notification_no_truncate BEFORE TRUNCATE ON session_notifications FOR EACH STATEMENT EXECUTE FUNCTION protect_session_mail_evidence();
CREATE FUNCTION session_notification_recipient_allowed(n session_notifications) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM parent_preferences p WHERE p.account_id=n.account_id AND p.schedule_changes)
 AND NOT EXISTS(SELECT FROM jsonb_array_elements_text(n.payload->'studentIds') student WHERE NOT EXISTS(
 SELECT FROM guardian_students gs JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=gs.organization_id
 JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=gs.organization_id
 WHERE gs.organization_id=n.organization_id AND gs.student_id=student::uuid AND gs.guardian_id=n.guardian_id AND gs.login_enabled AND gr.account_id=n.account_id AND lower(g.email)=n.recipient
 AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.guardian_id=g.id AND gi.organization_id=g.organization_id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email)))
$$;
COMMIT;
