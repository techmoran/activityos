-- Existing enrollment rows are retained. The partial unique index preserves
-- historical periods while enforcing one active enrollment per pair.

CREATE TYPE "EnrollmentEndReason" AS ENUM ('DEACTIVATED', 'TRANSFERRED');

ALTER TABLE "enrollments"
  ADD COLUMN "ended_at" TIMESTAMPTZ(6),
  ADD COLUMN "end_reason" "EnrollmentEndReason",
  ADD COLUMN "transfer_to_enrollment_id" UUID;

DROP INDEX "enrollments_student_id_class_group_id_key";

CREATE UNIQUE INDEX "enrollments_active_student_class_group_key"
  ON "enrollments"("student_id", "class_group_id")
  WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "enrollments_transfer_to_enrollment_id_key"
  ON "enrollments"("transfer_to_enrollment_id");

CREATE INDEX "enrollments_organization_id_class_group_id_status_idx"
  ON "enrollments"("organization_id", "class_group_id", "status");

CREATE INDEX "enrollments_organization_id_student_id_status_idx"
  ON "enrollments"("organization_id", "student_id", "status");

CREATE INDEX "enrollments_student_id_class_group_id_status_idx"
  ON "enrollments"("student_id", "class_group_id", "status");

ALTER TABLE "enrollments"
  ADD CONSTRAINT "enrollments_transfer_to_enrollment_id_fkey"
  FOREIGN KEY ("transfer_to_enrollment_id") REFERENCES "enrollments"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
