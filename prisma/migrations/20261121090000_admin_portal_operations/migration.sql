BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
ALTER TABLE class_sessions ADD COLUMN location text;
ALTER TABLE class_sessions ADD COLUMN capacity_limit integer;
ALTER TABLE class_sessions ADD CONSTRAINT admin_session_location CHECK(location IS NULL OR length(btrim(location)) BETWEEN 1 AND 200);
ALTER TABLE class_sessions ADD CONSTRAINT admin_session_capacity CHECK(capacity_limit IS NULL OR capacity_limit BETWEEN 1 AND 10000);
CREATE TABLE admin_configuration_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 operation text NOT NULL, target_id uuid NOT NULL, command_key uuid NOT NULL,
 operator_name text NOT NULL CHECK(length(btrim(operator_name)) BETWEEN 1 AND 100),
 approval_reference text NOT NULL CHECK(length(btrim(approval_reference)) BETWEEN 1 AND 200),
 fingerprint text NOT NULL, evidence jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,command_key));
CREATE INDEX admin_configuration_history ON admin_configuration_events(organization_id,occurred_at DESC);
CREATE FUNCTION admin_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Administrator approval evidence is immutable' USING ERRCODE='23514';END $$;
CREATE TRIGGER admin_event_immutable BEFORE UPDATE OR DELETE ON admin_configuration_events FOR EACH ROW EXECUTE FUNCTION admin_event_immutable();
CREATE TRIGGER admin_event_no_truncate BEFORE TRUNCATE ON admin_configuration_events FOR EACH STATEMENT EXECUTE FUNCTION admin_event_immutable();
CREATE FUNCTION admin_session_limit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org uuid; s record; n integer;
BEGIN
 org:=COALESCE(NEW.organization_id,OLD.organization_id);
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 FOR s IN SELECT cs.*,g.capacity group_capacity FROM class_sessions cs JOIN class_groups g ON g.id=cs.class_group_id
 WHERE cs.organization_id=org AND cs.capacity_limit IS NOT NULL AND cs.status='SCHEDULED' AND cs.starts_at>=credit_command_now() LOOP
  IF s.capacity_limit>s.group_capacity THEN RAISE EXCEPTION 'Session capacity cannot exceed Class Group capacity' USING ERRCODE='23514';END IF;
  n:=make_up_occupied_seats(org,s.class_group_id,make_up_root_session(s.id,org,s.class_group_id),s.starts_at);
  IF n>s.capacity_limit THEN RAISE EXCEPTION 'Session capacity is below regular and confirmed make-up participation' USING ERRCODE='23514';END IF;
 END LOOP;RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER admin_session_limit_session AFTER INSERT OR UPDATE ON class_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
CREATE CONSTRAINT TRIGGER admin_session_limit_booking AFTER INSERT OR UPDATE ON make_up_bookings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
CREATE CONSTRAINT TRIGGER admin_session_limit_enrollment AFTER INSERT OR UPDATE OR DELETE ON enrollments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
CREATE CONSTRAINT TRIGGER admin_session_limit_plan AFTER INSERT OR UPDATE ON enrollment_participation_plans DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
CREATE CONSTRAINT TRIGGER admin_session_limit_membership AFTER INSERT ON enrollment_section_memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
CREATE CONSTRAINT TRIGGER admin_session_limit_attendance AFTER INSERT OR UPDATE ON attendance_records DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
CREATE CONSTRAINT TRIGGER admin_session_limit_group AFTER UPDATE ON class_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION admin_session_limit_guard();
COMMIT;
