BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

-- CreateEnum
CREATE TYPE "CreditTransactionType" AS ENUM ('ISSUE', 'EXPIRE', 'REVOKE');

-- AlterTable
ALTER TABLE "organization_make_up_policy_versions" ADD COLUMN     "credit_lifetime_days" INTEGER,
ADD COLUMN     "credit_quantity" INTEGER,
ADD COLUMN     "credits_enabled" BOOLEAN;

-- CreateTable
CREATE TABLE "legacy_credit_policy_approvals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "credit_quantity" INTEGER NOT NULL DEFAULT 1,
    "credit_lifetime_days" INTEGER NOT NULL DEFAULT 30,
    "approved_at" TIMESTAMPTZ(6) NOT NULL,
    "created_by_actor_id" UUID,
    "reason" TEXT NOT NULL,

    CONSTRAINT "legacy_credit_policy_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "make_up_credits" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "absence_request_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "class_group_id" UUID NOT NULL,
    "qualifying_attendance_record_id" UUID NOT NULL,
    "qualifying_session_id" UUID NOT NULL,
    "legacy_approval_id" UUID,
    "issued_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "issuance_evidence" JSONB NOT NULL,
    "created_by_actor_id" UUID,

    CONSTRAINT "make_up_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_transactions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "credit_id" UUID NOT NULL,
    "transaction_type" "CreditTransactionType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_by_actor_id" UUID,
    "reason" TEXT,
    "idempotency_key" UUID NOT NULL,
    "command_fingerprint" VARCHAR(64) NOT NULL,

    CONSTRAINT "credit_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "legacy_credit_approval_policy_key" ON "legacy_credit_policy_approvals"("policy_version_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "legacy_credit_approval_scope_key" ON "legacy_credit_policy_approvals"("id", "organization_id", "policy_version_id");

-- CreateIndex
CREATE INDEX "make_up_credit_student_history_idx" ON "make_up_credits"("organization_id", "student_id", "issued_at", "id");

-- CreateIndex
CREATE INDEX "make_up_credit_expiry_idx" ON "make_up_credits"("organization_id", "expires_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_credit_absence_key" ON "make_up_credits"("organization_id", "absence_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_credit_scope_key" ON "make_up_credits"("id", "organization_id", "student_id");

-- CreateIndex
CREATE INDEX "credit_transaction_history_idx" ON "credit_transactions"("organization_id", "credit_id", "occurred_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_transaction_idempotency_key" ON "credit_transactions"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_credit_source_key" ON "attendance_records"("id", "organization_id", "student_id", "enrollment_id", "class_group_id", "class_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "absence_credit_source_key" ON "absence_requests"("id", "organization_id", "student_id", "policy_version_id", "enrollment_id", "class_group_id");

-- AddForeignKey
ALTER TABLE "legacy_credit_policy_approvals" ADD CONSTRAINT "legacy_credit_policy_approvals_policy_version_id_organizat_fkey" FOREIGN KEY ("policy_version_id", "organization_id") REFERENCES "organization_make_up_policy_versions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_student_id_organization_id_fkey" FOREIGN KEY ("student_id", "organization_id") REFERENCES "students"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_absence_request_id_organization_id_student_fkey" FOREIGN KEY ("absence_request_id", "organization_id", "student_id", "policy_version_id", "enrollment_id", "class_group_id") REFERENCES "absence_requests"("id", "organization_id", "student_id", "policy_version_id", "enrollment_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_policy_version_id_organization_id_fkey" FOREIGN KEY ("policy_version_id", "organization_id") REFERENCES "organization_make_up_policy_versions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_qualifying_attendance_record_id_organizati_fkey" FOREIGN KEY ("qualifying_attendance_record_id", "organization_id", "student_id", "enrollment_id", "class_group_id", "qualifying_session_id") REFERENCES "attendance_records"("id", "organization_id", "student_id", "enrollment_id", "class_group_id", "class_session_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_credits" ADD CONSTRAINT "make_up_credits_legacy_approval_id_organization_id_policy__fkey" FOREIGN KEY ("legacy_approval_id", "organization_id", "policy_version_id") REFERENCES "legacy_credit_policy_approvals"("id", "organization_id", "policy_version_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_credit_id_organization_id_student_id_fkey" FOREIGN KEY ("credit_id", "organization_id", "student_id") REFERENCES "make_up_credits"("id", "organization_id", "student_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- NULL in all three columns means legacy/unconfirmed. Existing rows are not updated.
ALTER TABLE organization_make_up_policy_versions ADD CONSTRAINT credit_policy_configuration_check CHECK (
 (credits_enabled IS NULL AND credit_quantity IS NULL AND credit_lifetime_days IS NULL)
 OR (credits_enabled IS NOT NULL AND credit_quantity IS NOT NULL AND credit_quantity=1 AND credit_lifetime_days IS NOT NULL AND credit_lifetime_days=30)
);
ALTER TABLE legacy_credit_policy_approvals
 ADD CONSTRAINT legacy_credit_approval_rules_check CHECK (credit_quantity=1 AND credit_lifetime_days=30),
 ADD CONSTRAINT legacy_credit_approval_reason_check CHECK (length(btrim(reason)) BETWEEN 1 AND 1000);
ALTER TABLE make_up_credits
 ADD CONSTRAINT make_up_credit_expiry_check CHECK (expires_at=issued_at+interval '720 hours'),
 ADD CONSTRAINT make_up_credit_evidence_check CHECK (jsonb_typeof(issuance_evidence)='object');
ALTER TABLE credit_transactions
 ADD CONSTRAINT credit_transaction_quantity_check CHECK (quantity>0),
 ADD CONSTRAINT credit_transaction_fingerprint_check CHECK (command_fingerprint ~ '^[0-9a-f]{64}$'),
 ADD CONSTRAINT credit_transaction_reason_check CHECK (
  (reason IS NULL AND transaction_type<>'REVOKE') OR (reason IS NOT NULL AND length(btrim(reason)) BETWEEN 1 AND 1000)
 );
CREATE UNIQUE INDEX credit_transaction_one_issue ON credit_transactions(credit_id) WHERE transaction_type='ISSUE';
CREATE UNIQUE INDEX credit_transaction_one_terminal ON credit_transactions(credit_id) WHERE transaction_type IN ('EXPIRE','REVOKE');

-- Central database clock; no request/configuration value can override it.
CREATE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$;
CREATE FUNCTION initialize_new_credit_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.credits_enabled:=COALESCE(NEW.credits_enabled,false);
 NEW.credit_quantity:=COALESCE(NEW.credit_quantity,1);
 NEW.credit_lifetime_days:=COALESCE(NEW.credit_lifetime_days,30);
 RETURN NEW;
END; $$;
CREATE TRIGGER initialize_new_credit_policy BEFORE INSERT ON organization_make_up_policy_versions FOR EACH ROW EXECUTE FUNCTION initialize_new_credit_policy();

CREATE FUNCTION reject_credit_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Credit grants, ledger entries and legacy approvals are immutable' USING ERRCODE='55000'; END; $$;
CREATE TRIGGER credit_grant_no_update_delete BEFORE UPDATE OR DELETE ON make_up_credits FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER credit_grant_no_truncate BEFORE TRUNCATE ON make_up_credits FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER credit_ledger_no_update_delete BEFORE UPDATE OR DELETE ON credit_transactions FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER credit_ledger_no_truncate BEFORE TRUNCATE ON credit_transactions FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER legacy_credit_approval_no_update_delete BEFORE UPDATE OR DELETE ON legacy_credit_policy_approvals FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER legacy_credit_approval_no_truncate BEFORE TRUNCATE ON legacy_credit_policy_approvals FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();

CREATE FUNCTION validate_legacy_credit_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p organization_make_up_policy_versions%ROWTYPE;
BEGIN
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 SELECT * INTO p FROM organization_make_up_policy_versions WHERE id=NEW.policy_version_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Policy not found in organization' USING ERRCODE='23503'; END IF;
 IF p.credits_enabled IS NOT NULL OR p.credit_quantity IS NOT NULL OR p.credit_lifetime_days IS NOT NULL THEN
  RAISE EXCEPTION 'Approval is only for an exact legacy unconfirmed policy' USING ERRCODE='23514';
 END IF;
 IF NEW.approved_at IS NOT NULL THEN RAISE EXCEPTION 'Approval time is database-derived' USING ERRCODE='23514'; END IF;
 NEW.approved_at:=credit_command_now();
 RETURN NEW;
END; $$;
CREATE TRIGGER validate_legacy_credit_approval BEFORE INSERT ON legacy_credit_policy_approvals FOR EACH ROW EXECUTE FUNCTION validate_legacy_credit_approval();

CREATE FUNCTION validate_make_up_credit() RETURNS trigger LANGUAGE plpgsql AS $$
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
 IF a.student_id<>NEW.student_id OR a.policy_version_id<>NEW.policy_version_id OR a.enrollment_id<>NEW.enrollment_id OR a.class_group_id<>NEW.class_group_id
 OR mark.student_id<>NEW.student_id OR mark.enrollment_id<>NEW.enrollment_id OR mark.class_group_id<>NEW.class_group_id OR mark.class_session_id<>session.id OR mark.attendance_sheet_id<>sheet.id THEN
  RAISE EXCEPTION 'Credit source scope mismatch' USING ERRCODE='23503';
 END IF;
 SELECT * INTO p FROM organization_make_up_policy_versions WHERE id=a.policy_version_id AND organization_id=NEW.organization_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Recorded policy missing' USING ERRCODE='23503'; END IF;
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
 NEW.issuance_evidence:=NEW.issuance_evidence||jsonb_build_object('policyVersionId',p.id,'legacyApprovalId',NEW.legacy_approval_id,'attendanceRecordId',mark.id,'attendanceStatus',mark.status,'sheetId',sheet.id,'sheetRevision',sheet.revision,'enrollmentId',enrollment.id,'sourceSessionId',session.id,'startsAt',session.starts_at,'endsAt',session.ends_at,'issuedAt',NEW.issued_at,'expiresAt',NEW.expires_at,'quantity',1,'lifetimeHours',720,'noticeEvaluation',a.notice_evaluation,'noticeOverride',a.override_notice);
 RETURN NEW;
END; $$;
CREATE TRIGGER validate_make_up_credit BEFORE INSERT ON make_up_credits FOR EACH ROW EXECUTE FUNCTION validate_make_up_credit();

CREATE FUNCTION prepare_credit_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c make_up_credits%ROWTYPE; as_of timestamptz;
BEGIN
 SELECT * INTO c FROM make_up_credits WHERE id=NEW.credit_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credit not found in student organization' USING ERRCODE='23503'; END IF;
 IF NEW.occurred_at IS NOT NULL THEN RAISE EXCEPTION 'Ledger timestamp is database-derived' USING ERRCODE='23514'; END IF;
 as_of:=CASE WHEN NEW.transaction_type='ISSUE' THEN c.issued_at ELSE credit_command_now() END;
 IF as_of<c.issued_at THEN RAISE EXCEPTION 'Command clock precedes issuance' USING ERRCODE='23514'; END IF;
 IF NEW.transaction_type='EXPIRE' AND as_of<c.expires_at THEN RAISE EXCEPTION 'Credit is not expired' USING ERRCODE='23514'; END IF;
 IF NEW.transaction_type='REVOKE' AND as_of>=c.expires_at THEN RAISE EXCEPTION 'Expired credit cannot be revoked' USING ERRCODE='23514'; END IF;
 NEW.occurred_at:=CASE WHEN NEW.transaction_type='ISSUE' THEN c.issued_at ELSE as_of END;
 RETURN NEW;
END; $$;
CREATE TRIGGER prepare_credit_transaction BEFORE INSERT ON credit_transactions FOR EACH ROW EXECUTE FUNCTION prepare_credit_transaction();

CREATE FUNCTION validate_credit_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; issues integer; terminals integer; balance bigint; issued_quantity bigint;
BEGIN
 IF TG_TABLE_NAME='make_up_credits' THEN cid:=NEW.id; ELSE cid:=NEW.credit_id; END IF;
 PERFORM id FROM make_up_credits WHERE id=cid FOR UPDATE;
 SELECT count(*) FILTER(WHERE transaction_type='ISSUE'),count(*) FILTER(WHERE transaction_type IN ('EXPIRE','REVOKE')),
 COALESCE(sum(CASE WHEN transaction_type='ISSUE' THEN quantity::bigint ELSE -quantity::bigint END),0),
 COALESCE(sum(quantity::bigint) FILTER(WHERE transaction_type='ISSUE'),0)
 INTO issues,terminals,balance,issued_quantity FROM credit_transactions WHERE credit_id=cid;
 IF issues<>1 OR issued_quantity<>1 OR terminals>1 OR balance<0 OR (terminals=0 AND balance<>1) OR (terminals=1 AND balance<>0) THEN
  RAISE EXCEPTION 'Credit requires exactly one unit ISSUE and at most one full terminal debit; nonnegative balance required' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER credit_grant_requires_issue AFTER INSERT ON make_up_credits DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_credit_ledger();
CREATE CONSTRAINT TRIGGER credit_ledger_consistent AFTER INSERT ON credit_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_credit_ledger();

-- This read-only primitive is not an API. Expiry is effective even without an EXPIRE posting.
CREATE FUNCTION make_up_credit_available_quantity(p_credit uuid,p_organization uuid,p_as_of timestamptz DEFAULT clock_timestamp()) RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN p_as_of<c.issued_at OR p_as_of>=c.expires_at THEN 0::bigint
 ELSE COALESCE((SELECT sum(CASE WHEN t.transaction_type='ISSUE' THEN t.quantity::bigint ELSE -t.quantity::bigint END) FROM credit_transactions t WHERE t.credit_id=c.id AND t.occurred_at<=p_as_of),0) END
 FROM make_up_credits c WHERE c.id=p_credit AND c.organization_id=p_organization
$$;
CREATE FUNCTION guard_credited_absence_withdrawal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='WITHDRAWN' THEN
  PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
  IF EXISTS(SELECT FROM make_up_credits WHERE absence_request_id=NEW.id AND organization_id=NEW.organization_id) THEN
   RAISE EXCEPTION 'Issued credit prevents absence withdrawal, including after expiry or revocation' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER absence_credit_withdrawal_guard BEFORE UPDATE OF state ON absence_requests FOR EACH ROW EXECUTE FUNCTION guard_credited_absence_withdrawal();
COMMIT;
