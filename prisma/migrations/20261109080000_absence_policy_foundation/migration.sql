BEGIN;

-- CreateEnum
CREATE TYPE "AbsenceSourceKind" AS ENUM ('RECURRING', 'SESSION');

-- CreateEnum
CREATE TYPE "AbsenceWorkflowState" AS ENUM ('RECORDED', 'ACKNOWLEDGED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "AbsenceEligibilityState" AS ENUM ('PENDING_REVIEW', 'INELIGIBLE', 'ELIGIBLE_PENDING_ATTENDANCE', 'ELIGIBLE');

-- CreateEnum
CREATE TYPE "AbsenceEventType" AS ENUM ('RECORDED', 'ACKNOWLEDGED', 'REJECTED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "organization_make_up_policy_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "minimum_notice_hours" INTEGER NOT NULL DEFAULT 24,
    "eligible_absence_statuses" "AttendanceStatus"[] DEFAULT ARRAY['ABSENT', 'EXCUSED']::"AttendanceStatus"[],
    "future_rules" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_actor_id" UUID,

    CONSTRAINT "organization_make_up_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "absence_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "class_group_id" UUID NOT NULL,
    "source_kind" "AbsenceSourceKind" NOT NULL,
    "recurring_schedule_id" UUID,
    "source_occurrence_date" DATE,
    "root_session_id" UUID,
    "resolved_session_id" UUID,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL,
    "instructor_id" UUID NOT NULL,
    "schedule_version_id" UUID,
    "timezone_version_id" UUID,
    "instructor_assignment_id" UUID,
    "policy_version_id" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "claimed_notice_at" TIMESTAMPTZ(6),
    "notice_evaluation" JSONB NOT NULL,
    "state" "AbsenceWorkflowState" NOT NULL DEFAULT 'RECORDED',
    "eligibility" "AbsenceEligibilityState" NOT NULL,
    "reason" TEXT NOT NULL,
    "review_reason" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "override_notice" BOOLEAN NOT NULL DEFAULT false,
    "withdrawal_reason" TEXT,
    "withdrawn_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "absence_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "absence_make_up_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "absence_request_id" UUID NOT NULL,
    "event_type" "AbsenceEventType" NOT NULL,
    "previous_state" "AbsenceWorkflowState",
    "new_state" "AbsenceWorkflowState" NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "actor_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "absence_make_up_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "organization_make_up_policy_versions_organization_id_effect_idx" ON "organization_make_up_policy_versions"("organization_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "absence_policy_id_org_key" ON "organization_make_up_policy_versions"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "absence_policy_org_version_key" ON "organization_make_up_policy_versions"("organization_id", "version");

-- CreateIndex
CREATE INDEX "absence_requests_organization_id_starts_at_id_idx" ON "absence_requests"("organization_id", "starts_at", "id");

-- CreateIndex
CREATE INDEX "absence_requests_organization_id_student_id_starts_at_idx" ON "absence_requests"("organization_id", "student_id", "starts_at");

-- CreateIndex
CREATE INDEX "absence_requests_organization_id_class_group_id_state_start_idx" ON "absence_requests"("organization_id", "class_group_id", "state", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "absence_request_id_org_key" ON "absence_requests"("id", "organization_id");

-- CreateIndex
CREATE INDEX "absence_make_up_events_organization_id_absence_request_id_o_idx" ON "absence_make_up_events"("organization_id", "absence_request_id", "occurred_at", "id");

-- AddForeignKey
ALTER TABLE "organization_make_up_policy_versions" ADD CONSTRAINT "organization_make_up_policy_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_student_id_organization_id_fkey" FOREIGN KEY ("student_id", "organization_id") REFERENCES "students"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_enrollment_id_organization_id_student_id__fkey" FOREIGN KEY ("enrollment_id", "organization_id", "student_id", "class_group_id") REFERENCES "enrollments"("id", "organization_id", "student_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_class_group_id_organization_id_fkey" FOREIGN KEY ("class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_instructor_id_organization_id_fkey" FOREIGN KEY ("instructor_id", "organization_id") REFERENCES "instructors"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_recurring_schedule_id_organization_id_cla_fkey" FOREIGN KEY ("recurring_schedule_id", "organization_id", "class_group_id") REFERENCES "recurring_schedules"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_schedule_version_id_recurring_schedule_id_fkey" FOREIGN KEY ("schedule_version_id", "recurring_schedule_id", "organization_id", "class_group_id") REFERENCES "recurring_schedule_versions"("id", "schedule_id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_timezone_version_id_organization_id_fkey" FOREIGN KEY ("timezone_version_id", "organization_id") REFERENCES "organization_timezone_versions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_instructor_assignment_id_organization_id__fkey" FOREIGN KEY ("instructor_assignment_id", "organization_id", "class_group_id", "instructor_id") REFERENCES "class_group_instructor_assignments"("id", "organization_id", "class_group_id", "instructor_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_root_session_id_organization_id_class_gro_fkey" FOREIGN KEY ("root_session_id", "organization_id", "class_group_id") REFERENCES "class_sessions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_resolved_session_id_organization_id_class_fkey" FOREIGN KEY ("resolved_session_id", "organization_id", "class_group_id") REFERENCES "class_sessions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_policy_version_id_organization_id_fkey" FOREIGN KEY ("policy_version_id", "organization_id") REFERENCES "organization_make_up_policy_versions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_make_up_events" ADD CONSTRAINT "absence_make_up_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "absence_make_up_events" ADD CONSTRAINT "absence_make_up_events_absence_request_id_organization_id_fkey" FOREIGN KEY ("absence_request_id", "organization_id") REFERENCES "absence_requests"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE organization_make_up_policy_versions
 ADD CONSTRAINT absence_policy_dates_check CHECK (effective_to IS NULL OR effective_to>effective_from),
 ADD CONSTRAINT absence_policy_notice_check CHECK (minimum_notice_hours BETWEEN 0 AND 8760 AND version>0),
 ADD CONSTRAINT absence_policy_statuses_check CHECK (eligible_absence_statuses IS NOT NULL AND cardinality(eligible_absence_statuses) BETWEEN 1 AND 2 AND eligible_absence_statuses <@ ARRAY['ABSENT','EXCUSED']::"AttendanceStatus"[] AND array_position(eligible_absence_statuses,NULL) IS NULL AND (cardinality(eligible_absence_statuses)=1 OR eligible_absence_statuses[1]<>eligible_absence_statuses[2])),
 ADD CONSTRAINT absence_policy_future_rules_check CHECK (jsonb_typeof(future_rules)='object'),
 ADD CONSTRAINT absence_policy_no_overlap EXCLUDE USING gist (organization_id WITH =,tstzrange(effective_from,effective_to,'[)') WITH &&);

ALTER TABLE absence_requests
 ADD CONSTRAINT absence_identity_branch_check CHECK (
  (source_kind='RECURRING' AND recurring_schedule_id IS NOT NULL AND source_occurrence_date IS NOT NULL AND root_session_id IS NULL)
  OR (source_kind='SESSION' AND root_session_id IS NOT NULL AND recurring_schedule_id IS NULL AND source_occurrence_date IS NULL AND schedule_version_id IS NULL)
 ),
 ADD CONSTRAINT absence_time_check CHECK (ends_at>starts_at AND length(time_zone)>0),
 ADD CONSTRAINT absence_reason_check CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
 ADD CONSTRAINT absence_review_check CHECK ((state IN ('ACKNOWLEDGED','REJECTED') AND reviewed_at IS NOT NULL AND review_reason IS NOT NULL AND length(btrim(review_reason))>0) OR (state IN ('RECORDED','WITHDRAWN'))),
 ADD CONSTRAINT absence_withdrawal_check CHECK ((state='WITHDRAWN' AND withdrawn_at IS NOT NULL AND withdrawal_reason IS NOT NULL AND length(btrim(withdrawal_reason))>0) OR (state<>'WITHDRAWN' AND withdrawn_at IS NULL AND withdrawal_reason IS NULL));
CREATE UNIQUE INDEX absence_recurring_student_key ON absence_requests(organization_id,student_id,recurring_schedule_id,source_occurrence_date) WHERE source_kind='RECURRING';
CREATE UNIQUE INDEX absence_session_student_key ON absence_requests(organization_id,student_id,root_session_id) WHERE source_kind='SESSION';

CREATE FUNCTION protect_absence_policy_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-'effective_to') IS DISTINCT FROM (to_jsonb(OLD)-'effective_to') OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL THEN
  RAISE EXCEPTION 'Absence policy configuration is immutable; append a new version' USING ERRCODE='55000';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER absence_policy_immutable BEFORE UPDATE OR DELETE ON organization_make_up_policy_versions FOR EACH ROW EXECUTE FUNCTION protect_absence_policy_version();

CREATE FUNCTION protect_absence_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Absence history cannot be deleted' USING ERRCODE='55000'; END IF;
 IF (to_jsonb(NEW)-ARRAY['state','eligibility','review_reason','reviewed_at','override_notice','withdrawal_reason','withdrawn_at','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','eligibility','review_reason','reviewed_at','override_notice','withdrawal_reason','withdrawn_at','updated_at']) THEN
  RAISE EXCEPTION 'Absence source and original notice evidence are immutable' USING ERRCODE='55000';
 END IF;
 IF NOT ((OLD.state='RECORDED' AND NEW.state IN ('ACKNOWLEDGED','REJECTED','WITHDRAWN')) OR (OLD.state='ACKNOWLEDGED' AND NEW.state='WITHDRAWN')) THEN
  RAISE EXCEPTION 'Illegal absence state transition' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER absence_request_immutable BEFORE UPDATE OR DELETE ON absence_requests FOR EACH ROW EXECUTE FUNCTION protect_absence_request();

CREATE FUNCTION reject_absence_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Absence events are append-only' USING ERRCODE='55000'; END; $$;
CREATE TRIGGER absence_events_no_update_delete BEFORE UPDATE OR DELETE ON absence_make_up_events FOR EACH ROW EXECUTE FUNCTION reject_absence_audit_mutation();
CREATE TRIGGER absence_events_no_truncate BEFORE TRUNCATE ON absence_make_up_events FOR EACH STATEMENT EXECUTE FUNCTION reject_absence_audit_mutation();
ALTER TABLE absence_make_up_events ADD CONSTRAINT absence_event_state_check CHECK (
 (event_type='RECORDED' AND previous_state IS NULL AND new_state='RECORDED') OR
 (event_type='ACKNOWLEDGED' AND previous_state='RECORDED' AND new_state='ACKNOWLEDGED') OR
 (event_type='REJECTED' AND previous_state='RECORDED' AND new_state='REJECTED') OR
 (event_type='WITHDRAWN' AND previous_state IN ('RECORDED','ACKNOWLEDGED') AND new_state='WITHDRAWN')
);
ALTER TABLE absence_requests ADD CONSTRAINT absence_rejection_eligibility_check CHECK (state<>'REJECTED' OR eligibility='INELIGIBLE');
CREATE TRIGGER absence_policy_no_truncate BEFORE TRUNCATE ON organization_make_up_policy_versions FOR EACH STATEMENT EXECUTE FUNCTION reject_absence_audit_mutation();
CREATE TRIGGER absence_requests_no_truncate BEFORE TRUNCATE ON absence_requests FOR EACH STATEMENT EXECUTE FUNCTION reject_absence_audit_mutation();
COMMIT;
