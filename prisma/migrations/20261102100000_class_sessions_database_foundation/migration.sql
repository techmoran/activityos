BEGIN;

CREATE TYPE "ClassSessionStatus" AS ENUM ('SCHEDULED', 'CANCELLED', 'COMPLETED');
CREATE TYPE "ClassSessionChangeType" AS ENUM ('CREATED', 'UPDATED', 'CANCELLED', 'RESCHEDULED');

-- Keep recurring schedule rows as durable templates once a session references them.
-- API-level archival behavior will be added with the session management endpoints.
ALTER TABLE "recurring_schedules"
  ADD COLUMN "archived_at" TIMESTAMPTZ(6);

-- Candidate keys required for organization/group-scoped session foreign keys.
CREATE UNIQUE INDEX "recurring_schedules_id_organization_class_group_key"
  ON "recurring_schedules" ("id", "organization_id", "class_group_id");

CREATE TABLE "class_sessions" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "class_group_id" UUID NOT NULL,
  "instructor_id" UUID NOT NULL,
  "recurring_schedule_id" UUID,
  "session_date" DATE NOT NULL,
  "start_time" VARCHAR(5) NOT NULL,
  "end_time" VARCHAR(5) NOT NULL,
  "time_zone" VARCHAR(64) NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6) NOT NULL,
  "status" "ClassSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
  "cancellation_reason" TEXT,
  "rescheduled_from_session_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_sessions_local_start_time_format_check"
    CHECK ("start_time" ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "class_sessions_local_end_time_format_check"
    CHECK ("end_time" ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "class_sessions_local_time_order_check"
    CHECK ("end_time" > "start_time"),
  CONSTRAINT "class_sessions_utc_time_order_check"
    CHECK ("ends_at" > "starts_at"),
  CONSTRAINT "class_sessions_timezone_not_empty_check"
    CHECK (length("time_zone") > 0),
  CONSTRAINT "class_sessions_cancellation_metadata_check"
    CHECK ("status" = 'CANCELLED' OR "cancellation_reason" IS NULL),
  CONSTRAINT "class_sessions_not_own_reschedule_check"
    CHECK ("rescheduled_from_session_id" IS NULL OR "rescheduled_from_session_id" <> "id")
);

CREATE UNIQUE INDEX "class_sessions_id_organization_key"
  ON "class_sessions" ("id", "organization_id");
CREATE UNIQUE INDEX "class_sessions_id_organization_class_group_key"
  ON "class_sessions" ("id", "organization_id", "class_group_id");
CREATE UNIQUE INDEX "class_sessions_schedule_date_key"
  ON "class_sessions" ("organization_id", "recurring_schedule_id", "session_date");
CREATE UNIQUE INDEX "class_sessions_rescheduled_from_session_org_group_key"
  ON "class_sessions" ("rescheduled_from_session_id", "organization_id", "class_group_id");

CREATE INDEX "class_sessions_organization_id_starts_at_idx"
  ON "class_sessions" ("organization_id", "starts_at");
CREATE INDEX "class_sessions_organization_id_class_group_id_starts_at_idx"
  ON "class_sessions" ("organization_id", "class_group_id", "starts_at");
CREATE INDEX "class_sessions_organization_id_instructor_id_starts_at_idx"
  ON "class_sessions" ("organization_id", "instructor_id", "starts_at");
CREATE INDEX "class_sessions_recurring_schedule_id_session_date_idx"
  ON "class_sessions" ("recurring_schedule_id", "session_date");
CREATE INDEX "class_sessions_organization_id_status_starts_at_idx"
  ON "class_sessions" ("organization_id", "status", "starts_at");

ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_class_group_id_organization_id_fkey"
  FOREIGN KEY ("class_group_id", "organization_id") REFERENCES "class_groups" ("id", "organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_instructor_id_organization_id_fkey"
  FOREIGN KEY ("instructor_id", "organization_id") REFERENCES "instructors" ("id", "organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_recurring_schedule_id_organization_id_class_group_id_fkey"
  FOREIGN KEY ("recurring_schedule_id", "organization_id", "class_group_id")
  REFERENCES "recurring_schedules" ("id", "organization_id", "class_group_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_rescheduled_from_session_id_organization_id_class_group_id_fkey"
  FOREIGN KEY ("rescheduled_from_session_id", "organization_id", "class_group_id")
  REFERENCES "class_sessions" ("id", "organization_id", "class_group_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "class_session_history" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "class_session_id" UUID NOT NULL,
  "change_type" "ClassSessionChangeType" NOT NULL,
  "previous_values" JSONB,
  "new_values" JSONB,
  "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_id" UUID,
  CONSTRAINT "class_session_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "class_session_history_organization_id_class_session_id_changed_at_idx"
  ON "class_session_history" ("organization_id", "class_session_id", "changed_at");
CREATE INDEX "class_session_history_organization_id_changed_at_idx"
  ON "class_session_history" ("organization_id", "changed_at");

ALTER TABLE "class_session_history"
  ADD CONSTRAINT "class_session_history_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_session_history"
  ADD CONSTRAINT "class_session_history_class_session_id_organization_id_fkey"
  FOREIGN KEY ("class_session_id", "organization_id") REFERENCES "class_sessions" ("id", "organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
