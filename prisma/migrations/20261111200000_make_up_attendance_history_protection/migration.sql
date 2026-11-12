BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- Forward-only protection. No records, events, source identities or prior guards change.
-- The application has no authorized truncate workflow: reversal is an audited domain
-- operation, never erasure. Owners/superusers capable of disabling/dropping triggers
-- remain a trusted administrative boundary; this is not protection against them.
CREATE FUNCTION reject_make_up_attendance_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Make-up attendance history cannot be truncated'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER make_up_attendance_records_no_truncate
BEFORE TRUNCATE ON make_up_attendance_records
FOR EACH STATEMENT EXECUTE FUNCTION reject_make_up_attendance_truncate();

CREATE TRIGGER make_up_attendance_events_no_truncate
BEFORE TRUNCATE ON make_up_attendance_events
FOR EACH STATEMENT EXECUTE FUNCTION reject_make_up_attendance_truncate();

-- Also enforce during replication-role execution. A privileged administrator can
-- still disable/remove an ALWAYS trigger; non-owner runtime roles must not have DDL.
ALTER TABLE make_up_attendance_records ENABLE ALWAYS TRIGGER make_up_attendance_records_no_truncate;
ALTER TABLE make_up_attendance_events ENABLE ALWAYS TRIGGER make_up_attendance_events_no_truncate;
COMMIT;
