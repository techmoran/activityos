-- Additive recurring-series management; no legacy series activation or backfill.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE recurring_schedules ADD COLUMN managed boolean NOT NULL DEFAULT false, ADD COLUMN generated_through date;
ALTER TABLE recurring_schedule_versions ADD COLUMN session_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE recurring_schedule_versions ADD CONSTRAINT recurring_settings_object CHECK(jsonb_typeof(session_settings)='object');
ALTER TABLE class_sessions ADD COLUMN series_exception boolean NOT NULL DEFAULT false;
COMMIT;
