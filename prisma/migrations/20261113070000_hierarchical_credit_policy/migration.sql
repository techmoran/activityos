BEGIN;
SET LOCAL lock_timeout = '5s';
-- CreateEnum
CREATE TYPE "ClassGroupPolicyMode" AS ENUM ('OVERRIDE', 'INHERIT');

-- AlterTable
ALTER TABLE "absence_requests" ADD COLUMN     "class_group_policy_version_id" UUID,
ALTER COLUMN "policy_version_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "make_up_credits" ADD COLUMN     "class_group_policy_version_id" UUID,
ALTER COLUMN "policy_version_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "class_group_make_up_policy_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "class_group_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "mode" "ClassGroupPolicyMode" NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "minimum_notice_hours" INTEGER,
    "eligible_absence_statuses" "AttendanceStatus"[] DEFAULT ARRAY[]::"AttendanceStatus"[],
    "credits_enabled" BOOLEAN,
    "credit_quantity" INTEGER,
    "credit_lifetime_days" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_actor_id" UUID,
    "command_key" UUID NOT NULL,
    "command_fingerprint" VARCHAR(64) NOT NULL,

    CONSTRAINT "class_group_make_up_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_group_make_up_policy_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "class_group_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "prior_version_id" UUID,
    "event_type" "ClassGroupPolicyMode" NOT NULL,
    "command_key" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "actor_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_group_make_up_policy_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "group_policy_effective_idx" ON "class_group_make_up_policy_versions"("organization_id", "class_group_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "group_policy_scope_key" ON "class_group_make_up_policy_versions"("id", "organization_id", "class_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_policy_version_key" ON "class_group_make_up_policy_versions"("organization_id", "class_group_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "group_policy_command_key" ON "class_group_make_up_policy_versions"("organization_id", "command_key");

-- CreateIndex
CREATE INDEX "group_policy_event_history_idx" ON "class_group_make_up_policy_events"("organization_id", "class_group_id", "occurred_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "group_policy_event_command_key" ON "class_group_make_up_policy_events"("organization_id", "command_key");

-- CreateIndex
CREATE UNIQUE INDEX "absence_group_credit_source_key" ON "absence_requests"("id", "organization_id", "student_id", "class_group_policy_version_id", "enrollment_id", "class_group_id");

-- AddForeignKey
ALTER TABLE "absence_requests" ADD CONSTRAINT "absence_requests_class_group_policy_version_id_organizatio_fkey" FOREIGN KEY ("class_group_policy_version_id", "organization_id", "class_group_id") REFERENCES "class_group_make_up_policy_versions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_class_group_policy_version_id_organization_fkey" FOREIGN KEY ("class_group_policy_version_id", "organization_id", "class_group_id") REFERENCES "class_group_make_up_policy_versions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "credit_group_policy_absence_fkey" FOREIGN KEY ("absence_request_id", "organization_id", "student_id", "class_group_policy_version_id", "enrollment_id", "class_group_id") REFERENCES "absence_requests"("id", "organization_id", "student_id", "class_group_policy_version_id", "enrollment_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_policy_versions" ADD CONSTRAINT "class_group_make_up_policy_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_policy_versions" ADD CONSTRAINT "class_group_make_up_policy_versions_class_group_id_organiz_fkey" FOREIGN KEY ("class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_policy_events" ADD CONSTRAINT "class_group_make_up_policy_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_policy_events" ADD CONSTRAINT "class_group_make_up_policy_events_class_group_id_organizat_fkey" FOREIGN KEY ("class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_policy_events" ADD CONSTRAINT "class_group_make_up_policy_events_policy_version_id_organi_fkey" FOREIGN KEY ("policy_version_id", "organization_id", "class_group_id") REFERENCES "class_group_make_up_policy_versions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_policy_events" ADD CONSTRAINT "class_group_make_up_policy_events_prior_version_id_organiz_fkey" FOREIGN KEY ("prior_version_id", "organization_id", "class_group_id") REFERENCES "class_group_make_up_policy_versions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- No existing application row is updated or backfilled.
ALTER TABLE class_group_make_up_policy_versions
 ALTER COLUMN eligible_absence_statuses SET NOT NULL,
 ADD CONSTRAINT group_policy_dates_check CHECK (version>0 AND (effective_to IS NULL OR effective_to>effective_from)),
 ADD CONSTRAINT group_policy_rules_check CHECK (
  (mode='INHERIT' AND minimum_notice_hours IS NULL AND credits_enabled IS NULL AND credit_quantity IS NULL AND credit_lifetime_days IS NULL AND cardinality(eligible_absence_statuses)=0)
  OR (mode='OVERRIDE' AND minimum_notice_hours IS NOT NULL AND minimum_notice_hours BETWEEN 0 AND 8760 AND credits_enabled IS NOT NULL AND credit_quantity IS NOT NULL AND credit_quantity=1 AND credit_lifetime_days IS NOT NULL AND credit_lifetime_days=30 AND cardinality(eligible_absence_statuses) BETWEEN 1 AND 2 AND eligible_absence_statuses <@ ARRAY['ABSENT','EXCUSED']::"AttendanceStatus"[] AND array_position(eligible_absence_statuses,NULL) IS NULL AND (cardinality(eligible_absence_statuses)=1 OR eligible_absence_statuses[1]<>eligible_absence_statuses[2]))),
 ADD CONSTRAINT group_policy_fingerprint_check CHECK (command_fingerprint ~ '^[0-9a-f]{64}$'),
 ADD CONSTRAINT group_policy_no_overlap EXCLUDE USING gist (organization_id WITH =,class_group_id WITH =,tstzrange(effective_from,effective_to,'[)') WITH &&);
ALTER TABLE absence_requests ADD CONSTRAINT absence_policy_scope_check CHECK ((policy_version_id IS NOT NULL)<>(class_group_policy_version_id IS NOT NULL));
ALTER TABLE make_up_credits ADD CONSTRAINT credit_policy_scope_check CHECK ((policy_version_id IS NOT NULL)<>(class_group_policy_version_id IS NOT NULL)),
 ADD CONSTRAINT credit_group_no_legacy_check CHECK (class_group_policy_version_id IS NULL OR legacy_approval_id IS NULL);
ALTER TABLE class_group_make_up_policy_events ADD CONSTRAINT group_policy_event_reason_check CHECK (length(btrim(reason)) BETWEEN 1 AND 1000);

CREATE FUNCTION protect_group_policy_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Policy history cannot be deleted' USING ERRCODE='55000'; END IF;
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF (to_jsonb(NEW)-'effective_to') IS DISTINCT FROM (to_jsonb(OLD)-'effective_to') OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL
 OR EXISTS(SELECT FROM absence_requests WHERE class_group_policy_version_id=OLD.id AND recorded_at>=NEW.effective_to) THEN
  RAISE EXCEPTION 'Policy configuration is immutable or closure invalidates bound notice' USING ERRCODE='55000';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER group_policy_immutable BEFORE UPDATE OR DELETE ON class_group_make_up_policy_versions FOR EACH ROW EXECUTE FUNCTION protect_group_policy_version();
CREATE TRIGGER group_policy_no_truncate BEFORE TRUNCATE ON class_group_make_up_policy_versions FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER group_policy_event_no_update_delete BEFORE UPDATE OR DELETE ON class_group_make_up_policy_events FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER group_policy_event_no_truncate BEFORE TRUNCATE ON class_group_make_up_policy_events FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();

CREATE FUNCTION validate_absence_group_policy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p class_group_make_up_policy_versions%ROWTYPE;
BEGIN
 IF NEW.class_group_policy_version_id IS NOT NULL THEN
  PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
  SELECT * INTO p FROM class_group_make_up_policy_versions WHERE id=NEW.class_group_policy_version_id AND organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id;
  IF NOT FOUND OR p.mode<>'OVERRIDE' OR NOT(tstzrange(p.effective_from,p.effective_to,'[)') @> NEW.recorded_at) THEN
   RAISE EXCEPTION 'Invalid recorded class-group policy' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER absence_group_policy_valid BEFORE INSERT ON absence_requests FOR EACH ROW EXECUTE FUNCTION validate_absence_group_policy();

-- Keep organization closure immutable and prevent invalidating previously bound notices.
CREATE OR REPLACE FUNCTION protect_absence_policy_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Policy history cannot be deleted' USING ERRCODE='55000'; END IF;
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF (to_jsonb(NEW)-'effective_to') IS DISTINCT FROM (to_jsonb(OLD)-'effective_to') OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL
 OR EXISTS(SELECT FROM absence_requests WHERE policy_version_id=OLD.id AND recorded_at>=NEW.effective_to) THEN
  RAISE EXCEPTION 'Policy configuration is immutable or closure invalidates bound notice' USING ERRCODE='55000';
 END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION validate_make_up_credit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a absence_requests%ROWTYPE; p organization_make_up_policy_versions%ROWTYPE;
 mark attendance_records%ROWTYPE; sheet attendance_sheets%ROWTYPE;
 session class_sessions%ROWTYPE; root class_sessions%ROWTYPE; enrollment enrollments%ROWTYPE;
 approval legacy_credit_policy_approvals%ROWTYPE; visited uuid[]:=ARRAY[]::uuid[]; periods integer;
BEGIN
 -- Shared supported-writer protocol: org -> student -> group advisory/row -> session -> absence -> attendance.
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 PERFORM id FROM students WHERE id=NEW.student_id AND organization_id=NEW.organization_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text),hashtext('class-group:'||NEW.class_group_id::text));
 PERFORM id FROM class_groups WHERE id=NEW.class_group_id AND organization_id=NEW.organization_id FOR UPDATE;
 SELECT * INTO session FROM class_sessions WHERE id=NEW.qualifying_session_id AND organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Source session not found' USING ERRCODE='23503'; END IF;
 SELECT * INTO a FROM absence_requests WHERE id=NEW.absence_request_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Source absence not found' USING ERRCODE='23503'; END IF;
 SELECT * INTO sheet FROM attendance_sheets WHERE class_session_id=session.id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Submitted attendance required' USING ERRCODE='23514'; END IF;
 SELECT * INTO mark FROM attendance_records WHERE id=NEW.qualifying_attendance_record_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Qualifying attendance not found' USING ERRCODE='23503'; END IF;
 IF a.student_id<>NEW.student_id OR a.policy_version_id IS DISTINCT FROM NEW.policy_version_id OR a.class_group_policy_version_id IS DISTINCT FROM NEW.class_group_policy_version_id OR a.enrollment_id<>NEW.enrollment_id OR a.class_group_id<>NEW.class_group_id
 OR mark.student_id<>NEW.student_id OR mark.enrollment_id<>NEW.enrollment_id OR mark.class_group_id<>NEW.class_group_id OR mark.class_session_id<>session.id OR mark.attendance_sheet_id<>sheet.id THEN
  RAISE EXCEPTION 'Credit source scope mismatch' USING ERRCODE='23503';
 END IF;
 IF a.class_group_policy_version_id IS NOT NULL THEN
  SELECT g.id,g.organization_id,g.version,g.effective_from,g.effective_to,g.minimum_notice_hours,g.eligible_absence_statuses,g.credit_lifetime_days,g.credit_quantity,g.credits_enabled
    INTO p.id,p.organization_id,p.version,p.effective_from,p.effective_to,p.minimum_notice_hours,p.eligible_absence_statuses,p.credit_lifetime_days,p.credit_quantity,p.credits_enabled FROM class_group_make_up_policy_versions g WHERE g.id=a.class_group_policy_version_id AND g.organization_id=NEW.organization_id AND g.class_group_id=a.class_group_id AND g.mode='OVERRIDE';
 ELSE
  SELECT * INTO p FROM organization_make_up_policy_versions WHERE id=a.policy_version_id AND organization_id=NEW.organization_id;
 END IF;
 IF p.id IS NULL OR NOT(tstzrange(p.effective_from,p.effective_to,'[)') @> a.recorded_at) THEN RAISE EXCEPTION 'Recorded policy missing or outside effective interval' USING ERRCODE='23503'; END IF;
 IF p.credits_enabled IS NULL THEN
  SELECT * INTO approval FROM legacy_credit_policy_approvals WHERE id=NEW.legacy_approval_id AND organization_id=NEW.organization_id AND policy_version_id=p.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Legacy credit policy approval required' USING ERRCODE='23514'; END IF;
 ELSIF NOT p.credits_enabled OR NEW.legacy_approval_id IS NOT NULL THEN
  RAISE EXCEPTION 'Policy does not permit this credit approval' USING ERRCODE='23514';
 END IF;
 IF a.state<>'ACKNOWLEDGED' OR sheet.status<>'SUBMITTED' OR mark.status IS NULL OR NOT(mark.status=ANY(p.eligible_absence_statuses)) THEN
  RAISE EXCEPTION 'Acknowledged absence and qualifying submitted attendance required' USING ERRCODE='23514';
 END IF;
 IF NOT a.override_notice AND a.recorded_at>a.starts_at-p.minimum_notice_hours*interval '1 hour' THEN
  RAISE EXCEPTION 'Late notice needs a recorded notice override' USING ERRCODE='23514';
 END IF;
 IF a.starts_at<>session.starts_at OR a.ends_at<>session.ends_at OR session.status='CANCELLED'
 OR EXISTS(SELECT FROM class_sessions WHERE organization_id=NEW.organization_id AND rescheduled_from_session_id=session.id) THEN
  RAISE EXCEPTION 'Source occurrence changed or is not the current noncancelled session' USING ERRCODE='23514';
 END IF;
 root:=session;
 WHILE root.rescheduled_from_session_id IS NOT NULL LOOP
  IF root.id=ANY(visited) OR cardinality(visited)>=32 THEN RAISE EXCEPTION 'Ambiguous source chain' USING ERRCODE='23514'; END IF;
  visited:=array_append(visited,root.id);
  SELECT * INTO root FROM class_sessions WHERE id=root.rescheduled_from_session_id AND organization_id=NEW.organization_id AND class_group_id=NEW.class_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Source chain missing' USING ERRCODE='23503'; END IF;
 END LOOP;
 IF (a.source_kind='SESSION' AND (root.id IS DISTINCT FROM a.root_session_id OR root.recurring_schedule_id IS NOT NULL))
 OR (a.source_kind='RECURRING' AND (root.recurring_schedule_id IS DISTINCT FROM a.recurring_schedule_id OR root.source_occurrence_date IS DISTINCT FROM a.source_occurrence_date)) THEN
  RAISE EXCEPTION 'Canonical source identity mismatch' USING ERRCODE='23514';
 END IF;
 SELECT * INTO enrollment FROM enrollments WHERE id=NEW.enrollment_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.class_group_id;
 SELECT count(*) INTO periods FROM enrollments WHERE organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.class_group_id AND enrolled_at<=session.starts_at AND (ended_at IS NULL OR ended_at>session.starts_at);
 IF enrollment.id IS NULL OR enrollment.enrolled_at>session.starts_at OR (enrollment.ended_at IS NOT NULL AND enrollment.ended_at<=session.starts_at) OR periods<>1 THEN
  RAISE EXCEPTION 'Historical enrollment invalid or ambiguous' USING ERRCODE='23514';
 END IF;
 IF NEW.issued_at IS NOT NULL OR NEW.expires_at IS NOT NULL THEN RAISE EXCEPTION 'Credit timestamps are database-derived' USING ERRCODE='23514'; END IF;
 NEW.issued_at:=credit_command_now();
 IF session.ends_at>NEW.issued_at THEN RAISE EXCEPTION 'Source session has not ended' USING ERRCODE='23514'; END IF;
 NEW.expires_at:=NEW.issued_at+interval '720 hours';
 NEW.issuance_evidence:=NEW.issuance_evidence||jsonb_build_object('policyVersionId',NEW.policy_version_id,'classGroupPolicyVersionId',NEW.class_group_policy_version_id,'policyScope',CASE WHEN NEW.class_group_policy_version_id IS NULL THEN 'ORGANIZATION' ELSE 'CLASS_GROUP' END,'legacyApprovalId',NEW.legacy_approval_id,'attendanceRecordId',mark.id,'attendanceStatus',mark.status,'sheetId',sheet.id,'sheetRevision',sheet.revision,'enrollmentId',enrollment.id,'sourceSessionId',session.id,'startsAt',session.starts_at,'endsAt',session.ends_at,'issuedAt',NEW.issued_at,'expiresAt',NEW.expires_at,'quantity',1,'lifetimeHours',720,'noticeEvaluation',a.notice_evaluation,'noticeOverride',a.override_notice);
 RETURN NEW;
END; $$;

COMMIT;
