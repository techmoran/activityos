BEGIN;

CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED');
CREATE TYPE "AttendanceSheetStatus" AS ENUM ('DRAFT', 'SUBMITTED');
CREATE TYPE "AttendanceEventType" AS ENUM ('ROSTER_INITIALIZED', 'MARKED', 'SUBMITTED', 'CORRECTED');

-- Candidate key for a scoped FK from attendance to the exact enrollment period.
CREATE UNIQUE INDEX "enrollments_id_org_student_group_key"
  ON "enrollments" ("id", "organization_id", "student_id", "class_group_id");

CREATE TABLE "attendance_sheets" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "class_session_id" UUID NOT NULL,
  "class_group_id" UUID NOT NULL,
  "status" "AttendanceSheetStatus" NOT NULL DEFAULT 'DRAFT',
  "roster_snapshotted_at" TIMESTAMPTZ(6) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "submitted_at" TIMESTAMPTZ(6),
  "submitted_by_actor_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_sheets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_sheets_submission_metadata_check" CHECK (
    ("status" = 'DRAFT' AND "submitted_at" IS NULL)
    OR ("status" = 'SUBMITTED' AND "submitted_at" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX "attendance_sheets_id_organization_key"
  ON "attendance_sheets" ("id", "organization_id");
CREATE UNIQUE INDEX "attendance_sheets_scope_key"
  ON "attendance_sheets" ("id", "organization_id", "class_session_id", "class_group_id");
CREATE UNIQUE INDEX "attendance_sheets_org_session_key"
  ON "attendance_sheets" ("organization_id", "class_session_id");
CREATE UNIQUE INDEX "attendance_sheets_session_scope_key"
  ON "attendance_sheets" ("class_session_id", "organization_id", "class_group_id");
CREATE INDEX "attendance_sheets_organization_id_status_submitted_at_idx"
  ON "attendance_sheets" ("organization_id", "status", "submitted_at");

ALTER TABLE "attendance_sheets"
  ADD CONSTRAINT "attendance_sheets_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_sheets_session_scope_fkey"
    FOREIGN KEY ("class_session_id", "organization_id", "class_group_id")
    REFERENCES "class_sessions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_sheets_class_group_id_organization_id_fkey"
    FOREIGN KEY ("class_group_id", "organization_id")
    REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance_records" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "attendance_sheet_id" UUID NOT NULL,
  "class_session_id" UUID NOT NULL,
  "class_group_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "enrollment_id" UUID NOT NULL,
  "status" "AttendanceStatus",
  "arrival_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_records_arrival_status_check" CHECK (
    COALESCE("status" = 'LATE', FALSE) OR "arrival_at" IS NULL
  )
);

CREATE UNIQUE INDEX "attendance_records_id_scope_key"
  ON "attendance_records" ("id", "organization_id", "attendance_sheet_id");
CREATE UNIQUE INDEX "attendance_records_org_session_student_key"
  ON "attendance_records" ("organization_id", "class_session_id", "student_id");
CREATE INDEX "attendance_records_attendance_sheet_id_status_idx"
  ON "attendance_records" ("attendance_sheet_id", "status");
CREATE INDEX "attendance_records_organization_id_student_id_class_session_id_idx"
  ON "attendance_records" ("organization_id", "student_id", "class_session_id");
CREATE INDEX "attendance_records_organization_id_enrollment_id_idx"
  ON "attendance_records" ("organization_id", "enrollment_id");

ALTER TABLE "attendance_records"
  ADD CONSTRAINT "attendance_records_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_records_sheet_scope_fkey"
    FOREIGN KEY ("attendance_sheet_id", "organization_id", "class_session_id", "class_group_id")
    REFERENCES "attendance_sheets"("id", "organization_id", "class_session_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_records_session_scope_fkey"
    FOREIGN KEY ("class_session_id", "organization_id", "class_group_id")
    REFERENCES "class_sessions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_records_class_group_id_organization_id_fkey"
    FOREIGN KEY ("class_group_id", "organization_id")
    REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_records_student_id_organization_id_fkey"
    FOREIGN KEY ("student_id", "organization_id")
    REFERENCES "students"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_records_enrollment_scope_fkey"
    FOREIGN KEY ("enrollment_id", "organization_id", "student_id", "class_group_id")
    REFERENCES "enrollments"("id", "organization_id", "student_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance_events" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "attendance_sheet_id" UUID NOT NULL,
  "attendance_record_id" UUID,
  "event_type" "AttendanceEventType" NOT NULL,
  "previous_status" "AttendanceStatus",
  "new_status" "AttendanceStatus",
  "reason" TEXT,
  "actor_id" UUID,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "attendance_events_organization_id_attendance_sheet_id_occurred_at_idx"
  ON "attendance_events" ("organization_id", "attendance_sheet_id", "occurred_at");
CREATE INDEX "attendance_events_organization_id_attendance_record_id_occurred_at_idx"
  ON "attendance_events" ("organization_id", "attendance_record_id", "occurred_at");

ALTER TABLE "attendance_events"
  ADD CONSTRAINT "attendance_events_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_events_sheet_scope_fkey"
    FOREIGN KEY ("attendance_sheet_id", "organization_id")
    REFERENCES "attendance_sheets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "attendance_events_record_scope_fkey"
    FOREIGN KEY ("attendance_record_id", "organization_id", "attendance_sheet_id")
    REFERENCES "attendance_records"("id", "organization_id", "attendance_sheet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Audit rows are append-only. No application-level update/delete path is supported,
-- and this trigger also rejects accidental direct row mutation.
CREATE FUNCTION "reject_attendance_event_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'attendance events are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "attendance_events_no_update_or_delete"
  BEFORE UPDATE OR DELETE ON "attendance_events"
  FOR EACH ROW EXECUTE FUNCTION "reject_attendance_event_mutation"();

CREATE TRIGGER "attendance_events_no_truncate"
  BEFORE TRUNCATE ON "attendance_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_attendance_event_mutation"();

COMMIT;
