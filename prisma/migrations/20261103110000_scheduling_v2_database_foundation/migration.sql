BEGIN;

-- Required for tenant-scoped range exclusion constraints over UUID keys.
CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
    RAISE EXCEPTION 'Scheduling v2 requires the btree_gist extension';
  END IF;

  IF EXISTS (
    SELECT 1 FROM organizations o
    WHERE NOT EXISTS (SELECT 1 FROM pg_timezone_names tz WHERE tz.name = o.timezone)
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 preflight failed: an organization has an invalid IANA timezone';
  END IF;

  IF EXISTS (
    SELECT 1 FROM recurring_schedules r
    WHERE r.day_of_week NOT BETWEEN 1 AND 7
       OR r.start_time !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
       OR r.end_time !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
       OR r.end_time <= r.start_time
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 preflight failed: a legacy recurring schedule has invalid weekday or local time';
  END IF;

  IF EXISTS (
    SELECT 1 FROM class_groups g
    LEFT JOIN instructors i ON i.id = g.instructor_id AND i.organization_id = g.organization_id
    WHERE i.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 preflight failed: a class group has no same-organization instructor';
  END IF;

  IF EXISTS (
    SELECT 1 FROM class_sessions s
    LEFT JOIN class_groups g ON g.id = s.class_group_id AND g.organization_id = s.organization_id
    LEFT JOIN instructors i ON i.id = s.instructor_id AND i.organization_id = s.organization_id
    LEFT JOIN recurring_schedules r ON r.id = s.recurring_schedule_id
      AND r.organization_id = s.organization_id AND r.class_group_id = s.class_group_id
    WHERE g.id IS NULL OR i.id IS NULL
       OR (s.recurring_schedule_id IS NOT NULL AND r.id IS NULL)
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 preflight failed: a class session has an invalid tenant or group relationship';
  END IF;

  IF EXISTS (
    SELECT 1 FROM class_session_history h
    LEFT JOIN class_sessions s ON s.id = h.class_session_id AND s.organization_id = h.organization_id
    WHERE s.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 preflight failed: a class-session history row has no same-organization session';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = current_schema()
      AND tablename = 'class_sessions'
      AND indexname = 'class_sessions_schedule_date_key'
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 preflight failed: existing unique schedule/date occurrence index is missing';
  END IF;
END $$;

CREATE TYPE "RecurrenceFrequency" AS ENUM ('WEEKLY', 'MONTHLY');
CREATE TYPE "RecurrencePattern" AS ENUM ('WEEKLY_DAYS', 'MONTHLY_DAY_OF_MONTH', 'MONTHLY_NTH_WEEKDAY', 'MONTHLY_LAST_DAY');
CREATE TYPE "RecurrenceAnchorProvenance" AS ENUM ('MIGRATION_INFERRED', 'PROVIDER_CONFIRMED');
CREATE TYPE "RecurrenceVersionProvenance" AS ENUM ('MIGRATION_BASELINE', 'PROVIDER_CREATED');
CREATE TYPE "TimezoneVersionProvenance" AS ENUM ('MIGRATION_BASELINE', 'PROVIDER_CONFIRMED');
CREATE TYPE "AmbiguousTimeResolution" AS ENUM ('EARLIER', 'LATER');
CREATE TYPE "SessionOrigin" AS ENUM ('GENERATED', 'MANUAL_ONE_TIME', 'RESCHEDULE_REPLACEMENT', 'LEGACY_UNCLASSIFIED');

CREATE TEMPORARY TABLE "_scheduling_v2_cutover" ON COMMIT DROP AS
SELECT transaction_timestamp() AS "cutover_at";

ALTER TABLE "class_sessions"
  ADD COLUMN "recurring_schedule_version_id" UUID,
  ADD COLUMN "instructor_assignment_id" UUID,
  ADD COLUMN "origin" "SessionOrigin" NOT NULL DEFAULT 'LEGACY_UNCLASSIFIED',
  ADD COLUMN "manually_modified_at" TIMESTAMPTZ(6);

CREATE TABLE "organization_timezone_versions" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "timezone" VARCHAR(64) NOT NULL,
  "effective_from" TIMESTAMPTZ(6) NOT NULL,
  "effective_to" TIMESTAMPTZ(6),
  "provenance" "TimezoneVersionProvenance" NOT NULL DEFAULT 'MIGRATION_BASELINE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "organization_timezone_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "organization_timezone_versions_timezone_not_empty_check" CHECK (length("timezone") > 0),
  CONSTRAINT "organization_timezone_versions_effective_order_check" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "organization_timezone_versions_id_organization_key" UNIQUE ("id", "organization_id"),
  CONSTRAINT "organization_timezone_versions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "org_timezone_versions_org_effective_from_idx"
  ON "organization_timezone_versions" ("organization_id", "effective_from");
ALTER TABLE "organization_timezone_versions"
  ADD CONSTRAINT "organization_timezone_versions_no_overlapping_ranges"
  EXCLUDE USING gist (
    "organization_id" WITH =,
    tstzrange("effective_from", "effective_to", '[)') WITH &&
  );

CREATE TABLE "recurring_schedule_versions" (
  "id" UUID NOT NULL,
  "schedule_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "class_group_id" UUID NOT NULL,
  "timezone_version_id" UUID NOT NULL,
  "effective_from" DATE NOT NULL,
  "effective_to" DATE,
  "anchor_local_date" DATE NOT NULL,
  "anchor_provenance" "RecurrenceAnchorProvenance" NOT NULL DEFAULT 'MIGRATION_INFERRED',
  "provenance" "RecurrenceVersionProvenance" NOT NULL DEFAULT 'MIGRATION_BASELINE',
  "frequency" "RecurrenceFrequency" NOT NULL,
  "interval" INTEGER NOT NULL,
  "pattern" "RecurrencePattern" NOT NULL,
  "weekday_mask" INTEGER,
  "day_of_month" INTEGER,
  "ordinal" INTEGER,
  "weekday" INTEGER,
  "start_time" VARCHAR(5) NOT NULL,
  "end_time" VARCHAR(5) NOT NULL,
  "ambiguous_time_resolution" "AmbiguousTimeResolution" NOT NULL DEFAULT 'EARLIER',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recurring_schedule_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recurring_schedule_versions_id_scope_key" UNIQUE ("id", "schedule_id", "organization_id", "class_group_id"),
  CONSTRAINT "recurring_schedule_versions_effective_order_check" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "recurring_schedule_versions_interval_check" CHECK (
    ("frequency" = 'WEEKLY' AND "interval" BETWEEN 1 AND 52)
    OR ("frequency" = 'MONTHLY' AND "interval" BETWEEN 1 AND 12)
  ),
  CONSTRAINT "recurring_schedule_versions_pattern_fields_check" CHECK (
    ("frequency" = 'WEEKLY' AND "pattern" = 'WEEKLY_DAYS'
      AND "weekday_mask" BETWEEN 1 AND 127
      AND "day_of_month" IS NULL AND "ordinal" IS NULL AND "weekday" IS NULL)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_DAY_OF_MONTH'
      AND "weekday_mask" IS NULL AND "day_of_month" BETWEEN 1 AND 31
      AND "ordinal" IS NULL AND "weekday" IS NULL)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_NTH_WEEKDAY'
      AND "weekday_mask" IS NULL AND "day_of_month" IS NULL
      AND "ordinal" BETWEEN 1 AND 5 AND "weekday" BETWEEN 1 AND 7)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_LAST_DAY'
      AND "weekday_mask" IS NULL AND "day_of_month" IS NULL
      AND "ordinal" IS NULL AND "weekday" IS NULL)
  ),
  CONSTRAINT "recurring_schedule_versions_start_time_format_check"
    CHECK ("start_time" ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "recurring_schedule_versions_end_time_format_check"
    CHECK ("end_time" ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT "recurring_schedule_versions_time_order_check" CHECK ("end_time" > "start_time"),
  CONSTRAINT "recurring_schedule_versions_schedule_scope_fkey"
    FOREIGN KEY ("schedule_id", "organization_id", "class_group_id")
    REFERENCES "recurring_schedules" ("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_schedule_versions_timezone_scope_fkey"
    FOREIGN KEY ("timezone_version_id", "organization_id")
    REFERENCES "organization_timezone_versions" ("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "recurring_schedule_versions_schedule_id_effective_from_idx"
  ON "recurring_schedule_versions" ("schedule_id", "effective_from");
CREATE INDEX "recurring_schedule_versions_org_group_effective_from_idx"
  ON "recurring_schedule_versions" ("organization_id", "class_group_id", "effective_from");
ALTER TABLE "recurring_schedule_versions"
  ADD CONSTRAINT "recurring_schedule_versions_no_overlapping_ranges"
  EXCLUDE USING gist (
    "schedule_id" WITH =,
    daterange("effective_from", "effective_to", '[)') WITH &&
  );

CREATE TABLE "class_group_instructor_assignments" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "class_group_id" UUID NOT NULL,
  "instructor_id" UUID NOT NULL,
  "effective_from" DATE NOT NULL,
  "effective_to" DATE,
  "provenance" "RecurrenceVersionProvenance" NOT NULL DEFAULT 'MIGRATION_BASELINE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "class_group_instructor_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_group_instructor_assignments_scope_key" UNIQUE ("id", "organization_id", "class_group_id", "instructor_id"),
  CONSTRAINT "class_group_instructor_assignments_effective_order_check" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "class_group_instructor_assignments_group_scope_fkey"
    FOREIGN KEY ("class_group_id", "organization_id")
    REFERENCES "class_groups" ("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "class_group_instructor_assignments_instructor_scope_fkey"
    FOREIGN KEY ("instructor_id", "organization_id")
    REFERENCES "instructors" ("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "instructor_assignments_org_group_effective_from_idx"
  ON "class_group_instructor_assignments" ("organization_id", "class_group_id", "effective_from");
CREATE INDEX "instructor_assignments_org_instructor_effective_from_idx"
  ON "class_group_instructor_assignments" ("organization_id", "instructor_id", "effective_from");
ALTER TABLE "class_group_instructor_assignments"
  ADD CONSTRAINT "class_group_instructor_assignments_no_overlapping_ranges"
  EXCLUDE USING gist (
    "class_group_id" WITH =,
    daterange("effective_from", "effective_to", '[)') WITH &&
  );

CREATE TABLE "recurring_schedule_pauses" (
  "id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "schedule_id" UUID NOT NULL,
  "class_group_id" UUID NOT NULL,
  "starts_on" DATE NOT NULL,
  "ends_before" DATE,
  "cancelled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recurring_schedule_pauses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recurring_schedule_pauses_date_order_check" CHECK ("ends_before" IS NULL OR "ends_before" > "starts_on"),
  CONSTRAINT "recurring_schedule_pauses_schedule_scope_fkey"
    FOREIGN KEY ("schedule_id", "organization_id", "class_group_id")
    REFERENCES "recurring_schedules" ("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "schedule_pauses_org_schedule_group_start_idx"
  ON "recurring_schedule_pauses" ("organization_id", "schedule_id", "class_group_id", "starts_on");
ALTER TABLE "recurring_schedule_pauses"
  ADD CONSTRAINT "recurring_schedule_pauses_no_overlapping_ranges"
  EXCLUDE USING gist (
    "schedule_id" WITH =,
    daterange("starts_on", "ends_before", '[)') WITH &&
  ) WHERE ("cancelled_at" IS NULL);

-- One UTC cutover instant is used for all baseline rows. Local date anchors are
-- derived in each organization's existing timezone and marked as inferred.
INSERT INTO "organization_timezone_versions" (
  "id", "organization_id", "timezone", "effective_from", "provenance"
)
SELECT gen_random_uuid(), o."id", o."timezone", c."cutover_at", 'MIGRATION_BASELINE'
FROM "organizations" o CROSS JOIN "_scheduling_v2_cutover" c;

INSERT INTO "class_group_instructor_assignments" (
  "id", "organization_id", "class_group_id", "instructor_id", "effective_from", "provenance"
)
SELECT gen_random_uuid(), g."organization_id", g."id", g."instructor_id",
       (c."cutover_at" AT TIME ZONE o."timezone")::date, 'MIGRATION_BASELINE'
FROM "class_groups" g
JOIN "organizations" o ON o."id" = g."organization_id"
CROSS JOIN "_scheduling_v2_cutover" c;

INSERT INTO "recurring_schedule_versions" (
  "id", "schedule_id", "organization_id", "class_group_id", "timezone_version_id",
  "effective_from", "anchor_local_date", "anchor_provenance", "provenance",
  "frequency", "interval", "pattern", "weekday_mask", "start_time", "end_time"
)
SELECT gen_random_uuid(), r."id", r."organization_id", r."class_group_id", tzv."id",
       (c."cutover_at" AT TIME ZONE o."timezone")::date,
       (c."cutover_at" AT TIME ZONE o."timezone")::date,
       'MIGRATION_INFERRED', 'MIGRATION_BASELINE',
       'WEEKLY', 1, 'WEEKLY_DAYS', (1 << (r."day_of_week" - 1)), r."start_time", r."end_time"
FROM "recurring_schedules" r
JOIN "organizations" o ON o."id" = r."organization_id"
JOIN "organization_timezone_versions" tzv ON tzv."organization_id" = r."organization_id"
CROSS JOIN "_scheduling_v2_cutover" c;

DO $$
BEGIN
  IF (SELECT count(*) FROM "organization_timezone_versions") <> (SELECT count(*) FROM "organizations") THEN
    RAISE EXCEPTION 'Scheduling v2 backfill failed: timezone baseline count mismatch';
  END IF;
  IF (SELECT count(*) FROM "class_group_instructor_assignments") <> (SELECT count(*) FROM "class_groups") THEN
    RAISE EXCEPTION 'Scheduling v2 backfill failed: instructor assignment count mismatch';
  END IF;
  IF (SELECT count(*) FROM "recurring_schedule_versions") <> (SELECT count(*) FROM "recurring_schedules") THEN
    RAISE EXCEPTION 'Scheduling v2 backfill failed: schedule version count mismatch';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "class_sessions"
    WHERE "recurring_schedule_version_id" IS NOT NULL
       OR "instructor_assignment_id" IS NOT NULL
       OR "origin" <> 'LEGACY_UNCLASSIFIED'
       OR "manually_modified_at" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Scheduling v2 backfill failed: legacy session provenance was unexpectedly assigned';
  END IF;
END $$;

ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_schedule_version_pair_check"
    CHECK (
      ("origin" = 'LEGACY_UNCLASSIFIED' AND "recurring_schedule_version_id" IS NULL)
      OR
      ("origin" <> 'LEGACY_UNCLASSIFIED'
        AND (("recurring_schedule_id" IS NULL) = ("recurring_schedule_version_id" IS NULL)))
    ),
  ADD CONSTRAINT "class_sessions_origin_shape_check"
    CHECK (
      ("origin" = 'GENERATED' AND "recurring_schedule_id" IS NOT NULL AND "recurring_schedule_version_id" IS NOT NULL)
      OR ("origin" = 'MANUAL_ONE_TIME' AND "recurring_schedule_id" IS NULL AND "recurring_schedule_version_id" IS NULL AND "rescheduled_from_session_id" IS NULL)
      OR ("origin" = 'RESCHEDULE_REPLACEMENT' AND "recurring_schedule_id" IS NULL AND "recurring_schedule_version_id" IS NULL AND "rescheduled_from_session_id" IS NOT NULL)
      OR ("origin" = 'LEGACY_UNCLASSIFIED' AND "recurring_schedule_version_id" IS NULL)
    ),
  ADD CONSTRAINT "class_sessions_schedule_version_scope_fkey"
    FOREIGN KEY ("recurring_schedule_version_id", "recurring_schedule_id", "organization_id", "class_group_id")
    REFERENCES "recurring_schedule_versions" ("id", "schedule_id", "organization_id", "class_group_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "class_sessions_instructor_assignment_scope_fkey"
    FOREIGN KEY ("instructor_assignment_id", "organization_id", "class_group_id", "instructor_id")
    REFERENCES "class_group_instructor_assignments" ("id", "organization_id", "class_group_id", "instructor_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "class_sessions_recurring_schedule_version_id_idx"
  ON "class_sessions" ("recurring_schedule_version_id");
CREATE INDEX "class_sessions_instructor_assignment_id_idx"
  ON "class_sessions" ("instructor_assignment_id");

COMMIT;
