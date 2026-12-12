-- New events only. Existing bookings, credits, preferences and invitation records are not backfilled.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE organizations ADD COLUMN make_up_booking_confirmation_emails_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN make_up_booking_cancellation_emails_enabled boolean NOT NULL DEFAULT true;
CREATE TABLE booking_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 event_id uuid NOT NULL,booking_id uuid NOT NULL,student_id uuid NOT NULL,credit_id uuid NOT NULL,
 guardian_id uuid NOT NULL,account_id uuid NOT NULL REFERENCES user_accounts(id),recipient text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('CONFIRMATION','CANCELLATION')),payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),first_attempt_at timestamptz,attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),lease_until timestamptz,processed_at timestamptz,failed_at timestamptz,suppressed_at timestamptz,last_error text,provider_message_id text,
 FOREIGN KEY(event_id,organization_id,booking_id,student_id,credit_id) REFERENCES make_up_booking_events(id,organization_id,booking_id,student_id,credit_id),
 FOREIGN KEY(guardian_id,organization_id) REFERENCES guardians(id,organization_id),UNIQUE(event_id,recipient)
);
CREATE INDEX booking_notifications_org_created ON booking_notifications(organization_id,created_at);
CREATE INDEX booking_notifications_pending ON booking_notifications(next_attempt_at);
CREATE FUNCTION queue_booking_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b make_up_bookings;s class_sessions;org organizations;st students;dest class_groups;teacher instructors;outcome text;kind text;body jsonb;
BEGIN
 SELECT * INTO org FROM organizations WHERE id=NEW.organization_id;
 kind:=CASE WHEN NEW.event_type='CONFIRMED' THEN 'CONFIRMATION' ELSE 'CANCELLATION' END;
 IF (kind='CONFIRMATION' AND NOT org.make_up_booking_confirmation_emails_enabled) OR (kind='CANCELLATION' AND NOT org.make_up_booking_cancellation_emails_enabled) THEN RETURN NULL;END IF;
 SELECT * INTO b FROM make_up_bookings WHERE id=NEW.booking_id AND organization_id=NEW.organization_id;
 SELECT * INTO s FROM class_sessions WHERE id=make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id);
 SELECT * INTO st FROM students WHERE id=b.student_id AND organization_id=b.organization_id;
 SELECT * INTO dest FROM class_groups WHERE id=b.destination_class_group_id AND organization_id=b.organization_id;
 SELECT * INTO teacher FROM instructors WHERE id=s.instructor_id AND organization_id=b.organization_id;
 outcome:=CASE WHEN kind='CONFIRMATION' THEN 'One make-up credit was used for this booking.'
 WHEN NEW.event_type='SOURCE_INVALIDATED' THEN 'The credit is no longer available because the original absence was corrected.'
 WHEN NEW.event_type='STUDENT_CANCELLED_FORFEITED' THEN 'The credit was forfeited under the cancellation policy.'
 WHEN EXISTS(SELECT FROM credit_transactions WHERE refund_event_id=NEW.id AND transaction_type::text='DEBT_OFFSET') THEN 'The restored credit was used to settle an outstanding negative make-up balance.'
 WHEN EXISTS(SELECT FROM credit_transactions WHERE booking_event_id=NEW.id AND transaction_type::text='EXPIRE') THEN 'The credit was restored but has expired and cannot be booked.'
 WHEN EXISTS(SELECT FROM credit_source_state WHERE credit_id=b.credit_id AND state='INVALIDATED') THEN 'The restored credit is unavailable because the original absence is no longer eligible.'
 WHEN EXISTS(SELECT FROM credit_transactions WHERE booking_event_id=NEW.id AND transaction_type::text='RESTORE') THEN 'The make-up credit was restored. Its original expiry still applies.'
 ELSE 'Please check the booking history for the credit outcome.' END;
 body:=jsonb_build_object('version',1,'organization',org.name,'student',concat_ws(' ',st.first_name,st.last_name),'className',dest.name,'instructor',concat_ws(' ',teacher.first_name,teacher.last_name),'startsAt',s.starts_at,'endsAt',s.ends_at,'timeZone',s.time_zone,'location',s.location,'reason',NEW.reason,'creditOutcome',outcome,'bookingId',b.id);
 INSERT INTO booking_notifications(organization_id,event_id,booking_id,student_id,credit_id,guardian_id,account_id,recipient,kind,payload)
 SELECT DISTINCT ON(lower(g.email)) b.organization_id,NEW.id,b.id,b.student_id,b.credit_id,g.id,gr.account_id,lower(g.email),kind,body
 FROM guardian_students gs JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=gs.organization_id
 JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=gs.organization_id
 JOIN parent_preferences pref ON pref.account_id=gr.account_id AND pref.booking_notifications
 WHERE gs.organization_id=b.organization_id AND gs.student_id=b.student_id AND gs.login_enabled AND g.email IS NOT NULL
 AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.organization_id=g.organization_id AND gi.guardian_id=g.id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email)
 ORDER BY lower(g.email),gr.granted_at DESC ON CONFLICT(event_id,recipient) DO NOTHING;
 RETURN NULL;
END $$;
-- A deferred event trigger sees final ledger outcomes; failures roll back the booking too.
CREATE CONSTRAINT TRIGGER make_up_booking_notification_queue AFTER INSERT ON make_up_booking_events
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION queue_booking_notifications();
CREATE FUNCTION protect_booking_notification_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Booking notification history is retained' USING ERRCODE='55000';END IF;
 IF (NEW.organization_id,NEW.event_id,NEW.booking_id,NEW.student_id,NEW.credit_id,NEW.guardian_id,NEW.account_id,NEW.recipient,NEW.kind,NEW.payload,NEW.created_at)
 IS DISTINCT FROM (OLD.organization_id,OLD.event_id,OLD.booking_id,OLD.student_id,OLD.credit_id,OLD.guardian_id,OLD.account_id,OLD.recipient,OLD.kind,OLD.payload,OLD.created_at) THEN RAISE EXCEPTION 'Booking email evidence is immutable' USING ERRCODE='55000';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_notification_immutable BEFORE UPDATE OR DELETE ON booking_notifications FOR EACH ROW EXECUTE FUNCTION protect_booking_notification_payload();
CREATE TRIGGER booking_notification_no_truncate BEFORE TRUNCATE ON booking_notifications FOR EACH STATEMENT EXECUTE FUNCTION protect_booking_notification_payload();
COMMIT;
