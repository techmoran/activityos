BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE organizations ADD COLUMN class_reminder_emails_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN class_reminder_hours integer NOT NULL DEFAULT 24 CHECK(class_reminder_hours BETWEEN 1 AND 168),
 ADD COLUMN class_reminder_enabled_at timestamptz;
CREATE TABLE class_reminders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 session_id uuid NOT NULL,occurrence_root_id uuid NOT NULL,starts_at timestamptz NOT NULL,due_at timestamptz NOT NULL,lead_hours integer NOT NULL CHECK(lead_hours BETWEEN 1 AND 168),
 guardian_id uuid NOT NULL,account_id uuid NOT NULL REFERENCES user_accounts(id),recipient text NOT NULL,payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),first_attempt_at timestamptz,attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),lease_until timestamptz,processed_at timestamptz,failed_at timestamptz,suppressed_at timestamptz,last_error text,provider_message_id text,
 FOREIGN KEY(session_id,organization_id) REFERENCES class_sessions(id,organization_id),
 FOREIGN KEY(occurrence_root_id,organization_id) REFERENCES class_sessions(id,organization_id),
 FOREIGN KEY(guardian_id,organization_id) REFERENCES guardians(id,organization_id),
 UNIQUE(organization_id,occurrence_root_id,recipient,starts_at)
);
CREATE INDEX class_reminders_org_created ON class_reminders(organization_id,created_at);
CREATE INDEX class_reminders_pending ON class_reminders(next_attempt_at);
-- Resolve current effective regular and confirmed make-up participation, once per student.
CREATE FUNCTION reminder_participants(org uuid,sid uuid) RETURNS TABLE(student_id uuid,is_make_up boolean) LANGUAGE sql STABLE AS $$
 SELECT p.student_id,bool_or(p.is_make_up) FROM class_sessions s CROSS JOIN LATERAL (
  SELECT r.student_id,false is_make_up FROM section_regular_participants(org,s.id) r
  UNION ALL SELECT b.student_id,true FROM make_up_bookings b WHERE b.organization_id=org AND b.status='CONFIRMED'
   AND b.occurrence_root_session_id=make_up_root_session(s.id,org,s.class_group_id)
 ) p WHERE s.id=sid AND s.organization_id=org AND s.status='SCHEDULED'
 AND NOT EXISTS(SELECT FROM absence_requests a WHERE a.organization_id=org AND a.student_id=p.student_id AND a.state IN ('RECORDED','ACKNOWLEDGED')
  AND (a.root_session_id=make_up_root_session(s.id,org,s.class_group_id) OR a.resolved_session_id=s.id OR (a.recurring_schedule_id=s.recurring_schedule_id AND a.source_occurrence_date=COALESCE(s.source_occurrence_date,s.session_date))))
 AND NOT EXISTS(SELECT FROM parent_participation pp JOIN guardian_student_grants gr ON gr.account_id=pp.account_id AND gr.organization_id=pp.organization_id
  JOIN guardian_students gs ON gs.id=gr.relationship_id AND gs.student_id=pp.student_id AND gs.login_enabled
  WHERE pp.organization_id=org AND pp.student_id=p.student_id AND NOT pp.attending AND pp.occurrence_key IN(s.id::text,make_up_root_session(s.id,org,s.class_group_id)::text,s.recurring_schedule_id::text||':'||COALESCE(s.source_occurrence_date,s.session_date)::text))
 GROUP BY p.student_id
$$;
CREATE FUNCTION queue_class_reminders(org uuid,at_time timestamptz DEFAULT clock_timestamp()) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE queued integer;
BEGIN
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 INSERT INTO class_reminders(organization_id,session_id,occurrence_root_id,starts_at,due_at,lead_hours,guardian_id,account_id,recipient,payload)
 SELECT org,s.id,make_up_root_session(s.id,org,s.class_group_id),s.starts_at,s.starts_at-make_interval(hours=>o.class_reminder_hours),o.class_reminder_hours,g.id,gr.account_id,lower(g.email),
 jsonb_build_object('version',1,'organization',o.name,'className',cg.name,'students',jsonb_agg(DISTINCT concat_ws(' ',st.first_name,st.last_name)),'studentIds',jsonb_agg(DISTINCT st.id),'makeUpStudents',COALESCE(jsonb_agg(DISTINCT concat_ws(' ',st.first_name,st.last_name))FILTER(WHERE r.is_make_up),'[]'::jsonb),'instructor',concat_ws(' ',i.first_name,i.last_name),'startsAt',s.starts_at,'endsAt',s.ends_at,'timeZone',s.time_zone,'location',s.location,'sessionId',s.id)
 FROM organizations o JOIN class_sessions s ON s.organization_id=o.id
 JOIN class_groups cg ON cg.id=s.class_group_id AND cg.organization_id=org
 JOIN instructors i ON i.id=s.instructor_id AND i.organization_id=org
 CROSS JOIN LATERAL reminder_participants(org,s.id) r
 JOIN students st ON st.id=r.student_id AND st.organization_id=org
 JOIN guardian_students gs ON gs.student_id=st.id AND gs.organization_id=org AND gs.login_enabled
 JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=org
 JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=org
 JOIN parent_preferences p ON p.account_id=gr.account_id AND p.email_reminders
 WHERE o.id=org AND o.class_reminder_emails_enabled AND o.class_reminder_enabled_at IS NOT NULL
 AND s.status='SCHEDULED' AND s.starts_at>at_time
 AND s.starts_at-make_interval(hours=>o.class_reminder_hours) BETWEEN GREATEST(o.class_reminder_enabled_at,at_time-interval '1 hour') AND at_time
 AND g.email IS NOT NULL AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.organization_id=org AND gi.guardian_id=g.id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email)
 -- Never send a second reminder for an occurrence already attempted, even after a reschedule.
 AND NOT EXISTS(SELECT FROM class_reminders n WHERE n.organization_id=org AND n.occurrence_root_id=make_up_root_session(s.id,org,s.class_group_id) AND n.recipient=lower(g.email) AND (n.first_attempt_at IS NOT NULL OR n.starts_at=s.starts_at))
 GROUP BY o.id,s.id,cg.name,i.id,g.id,gr.account_id,lower(g.email)
 ORDER BY s.starts_at,s.id,g.id LIMIT 100
 ON CONFLICT(organization_id,occurrence_root_id,recipient,starts_at) DO NOTHING;
 GET DIAGNOSTICS queued=ROW_COUNT;RETURN queued;
END $$;
CREATE FUNCTION class_reminder_allowed(n class_reminders,at_time timestamptz DEFAULT clock_timestamp()) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM organizations o JOIN class_sessions s ON s.id=n.session_id AND s.organization_id=o.id
 WHERE o.id=n.organization_id AND o.class_reminder_emails_enabled AND o.class_reminder_hours=n.lead_hours
 AND n.due_at>=o.class_reminder_enabled_at AND n.due_at>=at_time-interval '1 hour' AND s.status='SCHEDULED' AND s.starts_at=n.starts_at AND s.starts_at>at_time
 AND s.ends_at=(n.payload->>'endsAt')::timestamptz AND s.time_zone=n.payload->>'timeZone'
 AND COALESCE(s.location,'')=COALESCE(n.payload->>'location','')
 AND concat_ws(' ',(SELECT first_name FROM instructors WHERE id=s.instructor_id),(SELECT last_name FROM instructors WHERE id=s.instructor_id))=n.payload->>'instructor')
 AND EXISTS(SELECT FROM parent_preferences p WHERE p.account_id=n.account_id AND p.email_reminders)
 AND NOT EXISTS(SELECT FROM jsonb_array_elements_text(n.payload->'studentIds') student WHERE NOT EXISTS(
 SELECT FROM reminder_participants(n.organization_id,n.session_id) r
 JOIN guardian_students gs ON gs.student_id=r.student_id AND gs.organization_id=n.organization_id AND gs.login_enabled
 JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=n.organization_id
 JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=n.organization_id
 WHERE r.student_id=student::uuid AND gs.guardian_id=n.guardian_id AND gr.account_id=n.account_id AND lower(g.email)=n.recipient
 AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.organization_id=g.organization_id AND gi.guardian_id=g.id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email)))
$$;
CREATE FUNCTION protect_class_reminder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Reminder history is retained' USING ERRCODE='55000';END IF;
 IF (NEW.organization_id,NEW.session_id,NEW.occurrence_root_id,NEW.starts_at,NEW.due_at,NEW.lead_hours,NEW.guardian_id,NEW.account_id,NEW.recipient,NEW.payload,NEW.created_at) IS DISTINCT FROM (OLD.organization_id,OLD.session_id,OLD.occurrence_root_id,OLD.starts_at,OLD.due_at,OLD.lead_hours,OLD.guardian_id,OLD.account_id,OLD.recipient,OLD.payload,OLD.created_at) THEN RAISE EXCEPTION 'Reminder evidence is immutable' USING ERRCODE='55000';END IF;RETURN NEW;
END $$;
CREATE TRIGGER class_reminder_immutable BEFORE UPDATE OR DELETE ON class_reminders FOR EACH ROW EXECUTE FUNCTION protect_class_reminder();
CREATE TRIGGER class_reminder_no_truncate BEFORE TRUNCATE ON class_reminders FOR EACH STATEMENT EXECUTE FUNCTION protect_class_reminder();
COMMIT;
