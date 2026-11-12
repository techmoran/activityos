BEGIN;
-- No backfill or modification of existing attendance, enrollment or credit rows.
ALTER TABLE make_up_bookings ADD CONSTRAINT make_up_booking_attendance_scope_key
 UNIQUE(id,organization_id,student_id,destination_class_group_id);
CREATE TABLE make_up_attendance_records (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, attendance_sheet_id uuid NOT NULL,
 class_session_id uuid NOT NULL, class_group_id uuid NOT NULL, student_id uuid NOT NULL,
 booking_id uuid NOT NULL, status "AttendanceStatus", active boolean NOT NULL DEFAULT true,
 created_at timestamptz(6) NOT NULL DEFAULT now(), updated_at timestamptz(6) NOT NULL DEFAULT now(),
 CONSTRAINT makeup_attendance_sheet_fkey FOREIGN KEY(attendance_sheet_id,organization_id,class_session_id,class_group_id)
 REFERENCES attendance_sheets(id,organization_id,class_session_id,class_group_id) ON DELETE RESTRICT,
 CONSTRAINT makeup_attendance_booking_fkey FOREIGN KEY(booking_id,organization_id,student_id,class_group_id)
 REFERENCES make_up_bookings(id,organization_id,student_id,destination_class_group_id) ON DELETE RESTRICT,
 UNIQUE(attendance_sheet_id,booking_id), UNIQUE(id,organization_id,attendance_sheet_id)
);
CREATE UNIQUE INDEX makeup_attendance_active_student_key ON make_up_attendance_records(organization_id,class_session_id,student_id) WHERE active;
CREATE INDEX makeup_attendance_student_idx ON make_up_attendance_records(organization_id,student_id,class_session_id);
CREATE TABLE make_up_attendance_events (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, attendance_sheet_id uuid NOT NULL,
 attendance_record_id uuid NOT NULL, event_type text NOT NULL CHECK(event_type IN ('INITIALIZED','MARKED','CORRECTED','REMOVED','SUBMITTED')),
 previous_status "AttendanceStatus", new_status "AttendanceStatus", occurred_at timestamptz(6) NOT NULL DEFAULT now(),
 CONSTRAINT makeup_attendance_event_record_fkey FOREIGN KEY(attendance_record_id,organization_id,attendance_sheet_id)
 REFERENCES make_up_attendance_records(id,organization_id,attendance_sheet_id) ON DELETE RESTRICT
);
CREATE INDEX makeup_attendance_event_sheet_idx ON make_up_attendance_events(organization_id,attendance_sheet_id,occurred_at);
CREATE TRIGGER makeup_attendance_events_immutable BEFORE UPDATE OR DELETE ON make_up_attendance_events
 FOR EACH ROW EXECUTE FUNCTION reject_attendance_event_mutation();

CREATE FUNCTION protect_makeup_attendance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sheet_status text; booking_status text; leaf uuid;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Attendance participation cannot be deleted' USING ERRCODE='23514'; END IF;
 SELECT status::text INTO sheet_status FROM attendance_sheets WHERE id=NEW.attendance_sheet_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF sheet_status='SUBMITTED' THEN RAISE EXCEPTION 'Submitted participation is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.organization_id,NEW.attendance_sheet_id,NEW.class_session_id,NEW.class_group_id,NEW.student_id,NEW.booking_id,NEW.created_at)
 IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.attendance_sheet_id,OLD.class_session_id,OLD.class_group_id,OLD.student_id,OLD.booking_id,OLD.created_at)
 THEN RAISE EXCEPTION 'Attendance source identity is immutable' USING ERRCODE='23514'; END IF;
 IF NEW.active THEN
  SELECT b.status::text,make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id)
   INTO booking_status,leaf FROM make_up_bookings b WHERE b.id=NEW.booking_id AND b.organization_id=NEW.organization_id;
  IF booking_status IS DISTINCT FROM 'CONFIRMED' OR leaf IS DISTINCT FROM NEW.class_session_id
   THEN RAISE EXCEPTION 'Attendance requires the confirmed booking current session' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM attendance_records r WHERE r.organization_id=NEW.organization_id AND r.class_session_id=NEW.class_session_id AND r.student_id=NEW.student_id)
   THEN RAISE EXCEPTION 'Duplicate student participation' USING ERRCODE='23505'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER makeup_attendance_guard BEFORE INSERT OR UPDATE OR DELETE ON make_up_attendance_records FOR EACH ROW EXECUTE FUNCTION protect_makeup_attendance();
CREATE FUNCTION prevent_regular_makeup_duplicate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM id FROM attendance_sheets WHERE id=NEW.attendance_sheet_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM make_up_attendance_records m WHERE m.organization_id=NEW.organization_id AND m.class_session_id=NEW.class_session_id AND m.student_id=NEW.student_id AND m.active)
 THEN RAISE EXCEPTION 'Duplicate student participation' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attendance_regular_makeup_duplicate BEFORE INSERT OR UPDATE ON attendance_records FOR EACH ROW EXECUTE FUNCTION prevent_regular_makeup_duplicate();
-- A submitted snapshot is closed to new bookings; retries are handled before insertion.
CREATE FUNCTION protect_submitted_roster_booking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM attendance_sheets a WHERE a.organization_id=NEW.organization_id
 AND a.status='SUBMITTED' AND a.class_session_id=make_up_current_session(make_up_root_session(NEW.confirmed_session_id,NEW.organization_id,NEW.destination_class_group_id),NEW.organization_id,NEW.destination_class_group_id))
 THEN RAISE EXCEPTION 'Submitted attendance roster is closed to new bookings' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER makeup_booking_submitted_roster_guard BEFORE INSERT ON make_up_bookings FOR EACH ROW EXECUTE FUNCTION protect_submitted_roster_booking();
CREATE FUNCTION protect_makeup_attendance_event_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM attendance_sheets a WHERE a.id=NEW.attendance_sheet_id AND a.organization_id=NEW.organization_id AND a.status='DRAFT')
 THEN RAISE EXCEPTION 'Cannot append marks to submitted attendance' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER makeup_attendance_event_insert_guard BEFORE INSERT ON make_up_attendance_events FOR EACH ROW EXECUTE FUNCTION protect_makeup_attendance_event_insert();
COMMIT;
