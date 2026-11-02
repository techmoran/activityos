BEGIN;

-- Refuse to proceed if concurrent/manual writes have invalidated the
-- read-only preflight. Never repair enrollment history in a migration.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "enrollments"
    WHERE ("status" = 'ACTIVE' AND ("ended_at" IS NOT NULL OR "end_reason" IS NOT NULL OR "transfer_to_enrollment_id" IS NOT NULL))
       OR ("status" = 'INACTIVE' AND ("ended_at" IS NULL OR "end_reason" IS NULL))
       OR ("end_reason" = 'TRANSFERRED' AND ("transfer_to_enrollment_id" IS NULL OR "transfer_to_enrollment_id" = "id"))
       OR ("end_reason" IS DISTINCT FROM 'TRANSFERRED' AND "transfer_to_enrollment_id" IS NOT NULL)
       OR ("ended_at" IS NOT NULL AND "ended_at" < "enrolled_at")
  ) THEN
    RAISE EXCEPTION 'Enrollment integrity preflight failed: period metadata is inconsistent';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "enrollments" source
    LEFT JOIN "enrollments" target ON target."id" = source."transfer_to_enrollment_id"
    WHERE source."transfer_to_enrollment_id" IS NOT NULL
      AND (target."id" IS NULL
        OR target."organization_id" <> source."organization_id"
        OR target."student_id" <> source."student_id")
  ) THEN
    RAISE EXCEPTION 'Enrollment integrity preflight failed: transfer target has a different student or organization';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "enrollments"
    WHERE "status" = 'ACTIVE'
    GROUP BY "organization_id", "student_id", "class_group_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Enrollment integrity preflight failed: duplicate active enrollment pairs exist';
  END IF;
END $$;

-- PostgreSQL requires a unique candidate key matching all columns in the FK.
CREATE UNIQUE INDEX "enrollments_id_organization_student_key"
  ON "enrollments" ("id", "organization_id", "student_id");

CREATE UNIQUE INDEX "enrollments_transfer_to_org_student_key"
  ON "enrollments" ("transfer_to_enrollment_id", "organization_id", "student_id");

ALTER TABLE "enrollments"
  DROP CONSTRAINT "enrollments_transfer_to_enrollment_id_fkey";

ALTER TABLE "enrollments"
  ADD CONSTRAINT "enrollments_transfer_to_enrollment_id_fkey"
  FOREIGN KEY ("transfer_to_enrollment_id", "organization_id", "student_id")
  REFERENCES "enrollments" ("id", "organization_id", "student_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "enrollments"
  ADD CONSTRAINT "enrollments_period_metadata_check"
  CHECK (
    ("status" = 'ACTIVE'
      AND "ended_at" IS NULL
      AND "end_reason" IS NULL
      AND "transfer_to_enrollment_id" IS NULL)
    OR
    ("status" = 'INACTIVE'
      AND "ended_at" IS NOT NULL
      AND "end_reason" IS NOT NULL)
  );

ALTER TABLE "enrollments"
  ADD CONSTRAINT "enrollments_transfer_metadata_check"
  CHECK (
    ("end_reason" = 'TRANSFERRED'
      AND "transfer_to_enrollment_id" IS NOT NULL
      AND "transfer_to_enrollment_id" <> "id")
    OR
    ("end_reason" IS DISTINCT FROM 'TRANSFERRED'
      AND "transfer_to_enrollment_id" IS NULL)
  );

ALTER TABLE "enrollments"
  ADD CONSTRAINT "enrollments_ended_at_after_enrolled_at_check"
  CHECK ("ended_at" IS NULL OR "ended_at" >= "enrolled_at");

COMMIT;
