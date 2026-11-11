BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
-- CreateEnum
CREATE TYPE "MakeUpBookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED_RESTORED', 'CANCELLED_FORFEITED', 'PROVIDER_CANCELLED');

-- CreateEnum
CREATE TYPE "MakeUpBookingEventType" AS ENUM ('CONFIRMED', 'STUDENT_CANCELLED_RESTORED', 'STUDENT_CANCELLED_FORFEITED', 'PROVIDER_CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CreditTransactionType" ADD VALUE 'CONSUME';
ALTER TYPE "CreditTransactionType" ADD VALUE 'RESTORE';
ALTER TYPE "CreditTransactionType" ADD VALUE 'FORFEIT';

-- AlterTable
ALTER TABLE "credit_transactions" ADD COLUMN     "booking_event_id" UUID,
ADD COLUMN     "booking_id" UUID,
ADD COLUMN     "consumption_id" UUID;

-- CreateTable
CREATE TABLE "class_group_make_up_compatibilities" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "source_class_group_id" UUID NOT NULL,
    "destination_class_group_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "class_group_make_up_compatibilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "make_up_bookings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "credit_id" UUID NOT NULL,
    "source_class_group_id" UUID NOT NULL,
    "destination_class_group_id" UUID NOT NULL,
    "compatibility_id" UUID NOT NULL,
    "confirmed_session_id" UUID NOT NULL,
    "occurrence_root_session_id" UUID NOT NULL,
    "recurring_schedule_id" UUID,
    "source_occurrence_date" DATE,
    "status" "MakeUpBookingStatus" NOT NULL DEFAULT 'CONFIRMED',
    "confirmed_at" TIMESTAMPTZ(6) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancellation_starts_at" TIMESTAMPTZ(6),
    "cancellation_reason" TEXT,
    "idempotency_key" UUID NOT NULL,
    "command_fingerprint" VARCHAR(64) NOT NULL,

    CONSTRAINT "make_up_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "make_up_booking_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "credit_id" UUID NOT NULL,
    "event_type" "MakeUpBookingEventType" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT,
    "idempotency_key" UUID NOT NULL,
    "command_fingerprint" VARCHAR(64) NOT NULL,
    "evidence" JSONB NOT NULL,
    "actor_id" UUID,

    CONSTRAINT "make_up_booking_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "make_up_compatibility_direction_key" ON "class_group_make_up_compatibilities"("organization_id", "source_class_group_id", "destination_class_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_compatibility_scope_key" ON "class_group_make_up_compatibilities"("id", "organization_id", "source_class_group_id", "destination_class_group_id");

-- CreateIndex
CREATE INDEX "make_up_bookings_organization_id_destination_class_group_id_idx" ON "make_up_bookings"("organization_id", "destination_class_group_id", "status");

-- CreateIndex
CREATE INDEX "make_up_bookings_organization_id_occurrence_root_session_id_idx" ON "make_up_bookings"("organization_id", "occurrence_root_session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_booking_idempotency_key" ON "make_up_bookings"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_booking_credit_scope_key" ON "make_up_bookings"("id", "organization_id", "student_id", "credit_id");

-- CreateIndex
CREATE INDEX "make_up_booking_events_organization_id_booking_id_occurred__idx" ON "make_up_booking_events"("organization_id", "booking_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_booking_event_command_key" ON "make_up_booking_events"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_booking_event_scope_key" ON "make_up_booking_events"("id", "organization_id", "booking_id", "student_id", "credit_id");

-- CreateIndex
CREATE UNIQUE INDEX "make_up_credit_booking_scope_key" ON "make_up_credits"("id", "organization_id", "student_id", "class_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_transaction_booking_scope_key" ON "credit_transactions"("id", "organization_id", "student_id", "credit_id", "booking_id");

-- AddForeignKey
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_booking_id_organization_id_student_id__fkey" FOREIGN KEY ("booking_id", "organization_id", "student_id", "credit_id") REFERENCES "make_up_bookings"("id", "organization_id", "student_id", "credit_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_booking_event_id_organization_id_booki_fkey" FOREIGN KEY ("booking_event_id", "organization_id", "booking_id", "student_id", "credit_id") REFERENCES "make_up_booking_events"("id", "organization_id", "booking_id", "student_id", "credit_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_consumption_id_organization_id_student_fkey" FOREIGN KEY ("consumption_id", "organization_id", "student_id", "credit_id", "booking_id") REFERENCES "credit_transactions"("id", "organization_id", "student_id", "credit_id", "booking_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_compatibilities" ADD CONSTRAINT "class_group_make_up_compatibilities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_compatibilities" ADD CONSTRAINT "class_group_make_up_compatibilities_source_class_group_id__fkey" FOREIGN KEY ("source_class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_group_make_up_compatibilities" ADD CONSTRAINT "class_group_make_up_compatibilities_destination_class_grou_fkey" FOREIGN KEY ("destination_class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_student_id_organization_id_fkey" FOREIGN KEY ("student_id", "organization_id") REFERENCES "students"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_credit_id_organization_id_student_id_sour_fkey" FOREIGN KEY ("credit_id", "organization_id", "student_id", "source_class_group_id") REFERENCES "make_up_credits"("id", "organization_id", "student_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_destination_class_group_id_organization_i_fkey" FOREIGN KEY ("destination_class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_compatibility_id_organization_id_source_c_fkey" FOREIGN KEY ("compatibility_id", "organization_id", "source_class_group_id", "destination_class_group_id") REFERENCES "class_group_make_up_compatibilities"("id", "organization_id", "source_class_group_id", "destination_class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_confirmed_session_id_organization_id_dest_fkey" FOREIGN KEY ("confirmed_session_id", "organization_id", "destination_class_group_id") REFERENCES "class_sessions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_bookings" ADD CONSTRAINT "make_up_bookings_occurrence_root_session_id_organization_i_fkey" FOREIGN KEY ("occurrence_root_session_id", "organization_id", "destination_class_group_id") REFERENCES "class_sessions"("id", "organization_id", "class_group_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_booking_events" ADD CONSTRAINT "make_up_booking_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "make_up_booking_events" ADD CONSTRAINT "make_up_booking_events_booking_id_organization_id_student__fkey" FOREIGN KEY ("booking_id", "organization_id", "student_id", "credit_id") REFERENCES "make_up_bookings"("id", "organization_id", "student_id", "credit_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- All new credit enum comparisons use text until this transaction commits.
CREATE UNIQUE INDEX credit_transaction_reversal_once ON credit_transactions(consumption_id) WHERE consumption_id IS NOT NULL;
CREATE UNIQUE INDEX make_up_booking_active_student_occurrence ON make_up_bookings(organization_id,student_id,occurrence_root_session_id) WHERE status='CONFIRMED';
CREATE UNIQUE INDEX make_up_booking_active_credit ON make_up_bookings(credit_id) WHERE status='CONFIRMED';
ALTER TABLE credit_transactions ADD CONSTRAINT credit_booking_shape_check CHECK (
 (transaction_type::text IN ('ISSUE','REVOKE') AND booking_id IS NULL AND booking_event_id IS NULL AND consumption_id IS NULL)
 OR (transaction_type::text='EXPIRE' AND consumption_id IS NULL AND ((booking_id IS NULL AND booking_event_id IS NULL) OR (booking_id IS NOT NULL AND booking_event_id IS NOT NULL)))
 OR (transaction_type::text='CONSUME' AND booking_id IS NOT NULL AND booking_event_id IS NOT NULL AND consumption_id IS NULL)
 OR (transaction_type::text IN ('RESTORE','FORFEIT') AND booking_id IS NOT NULL AND booking_event_id IS NOT NULL AND consumption_id IS NOT NULL));
ALTER TABLE make_up_bookings ADD CONSTRAINT make_up_booking_metadata_check CHECK (
 command_fingerprint ~ '^[0-9a-f]{64}$' AND
 ((status='CONFIRMED' AND cancelled_at IS NULL AND cancellation_starts_at IS NULL AND cancellation_reason IS NULL)
 OR (status<>'CONFIRMED' AND cancelled_at IS NOT NULL AND cancellation_starts_at IS NOT NULL AND cancellation_reason IS NOT NULL AND length(btrim(cancellation_reason)) BETWEEN 1 AND 1000)));
ALTER TABLE make_up_booking_events ADD CONSTRAINT make_up_booking_event_fingerprint_check CHECK(command_fingerprint ~ '^[0-9a-f]{64}$');

CREATE FUNCTION make_up_root_session(sid uuid, org uuid, grp uuid) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE s class_sessions%ROWTYPE; seen uuid[]:=ARRAY[]::uuid[];
BEGIN
 LOOP
  IF sid=ANY(seen) OR cardinality(seen)>=32 THEN RAISE EXCEPTION 'Invalid reschedule chain' USING ERRCODE='23514'; END IF;
  seen:=array_append(seen,sid);
  SELECT * INTO s FROM class_sessions WHERE id=sid AND organization_id=org AND class_group_id=grp;
  IF NOT FOUND THEN RAISE EXCEPTION 'Destination session scope mismatch' USING ERRCODE='23503'; END IF;
  IF s.rescheduled_from_session_id IS NULL THEN RETURN s.id; END IF;
  sid:=s.rescheduled_from_session_id;
 END LOOP;
END; $$;
CREATE FUNCTION make_up_current_session(root uuid, org uuid, grp uuid) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE sid uuid:=root; next_id uuid; seen uuid[]:=ARRAY[]::uuid[];
BEGIN
 LOOP
  IF sid=ANY(seen) OR cardinality(seen)>=32 THEN RAISE EXCEPTION 'Invalid replacement chain' USING ERRCODE='23514'; END IF;
  seen:=array_append(seen,sid);
  PERFORM id FROM class_sessions WHERE id=sid AND organization_id=org AND class_group_id=grp;
  IF NOT FOUND THEN RAISE EXCEPTION 'Destination session scope mismatch' USING ERRCODE='23503'; END IF;
  SELECT id INTO next_id FROM class_sessions WHERE rescheduled_from_session_id=sid AND organization_id=org AND class_group_id=grp;
  IF NOT FOUND THEN RETURN sid; END IF; sid:=next_id;
 END LOOP;
END; $$;
CREATE FUNCTION make_up_occupied_seats(org uuid, grp uuid, root uuid, starts timestamptz) RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT count(*) FROM (
 SELECT student_id FROM enrollments WHERE organization_id=org AND class_group_id=grp AND enrolled_at<=starts AND (ended_at IS NULL OR ended_at>starts)
 UNION SELECT student_id FROM make_up_bookings WHERE organization_id=org AND destination_class_group_id=grp AND occurrence_root_session_id=root AND status='CONFIRMED'
 ) roster
$$;
CREATE FUNCTION lock_make_up_booking_subject(org uuid, student uuid, source_grp uuid, dest_grp uuid, sid uuid, cid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE g uuid; root uuid; leaf uuid;
BEGIN
 PERFORM id FROM organizations WHERE id=org FOR UPDATE;
 PERFORM id FROM students WHERE id=student AND organization_id=org FOR UPDATE;
 FOR g IN SELECT id FROM class_groups WHERE organization_id=org AND id=ANY(ARRAY[source_grp,dest_grp]) ORDER BY id LOOP
  PERFORM pg_advisory_xact_lock(hashtext(org::text),hashtext('class-group:'||g::text));
  PERFORM id FROM class_groups WHERE id=g AND organization_id=org FOR UPDATE;
 END LOOP;
 root:=make_up_root_session(sid,org,dest_grp);leaf:=make_up_current_session(root,org,dest_grp);
 PERFORM id FROM class_sessions WHERE organization_id=org AND id=ANY(ARRAY[root,leaf,sid]) ORDER BY id FOR UPDATE;
 PERFORM id FROM make_up_credits WHERE id=cid AND organization_id=org AND student_id=student FOR UPDATE;
END; $$;
CREATE FUNCTION prepare_make_up_compatibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'Compatibility history must be retained' USING ERRCODE='55000'; END IF;
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-ARRAY['enabled','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['enabled','updated_at']) THEN RAISE EXCEPTION 'Compatibility direction and ownership are immutable' USING ERRCODE='55000'; END IF;
 IF TG_OP='INSERT' THEN NEW.created_at:=credit_command_now(); END IF;
 NEW.updated_at:=credit_command_now();RETURN NEW;
END; $$;
CREATE TRIGGER prepare_make_up_compatibility BEFORE INSERT OR UPDATE OR DELETE ON class_group_make_up_compatibilities FOR EACH ROW EXECUTE FUNCTION prepare_make_up_compatibility();
CREATE TRIGGER make_up_compatibility_no_truncate BEFORE TRUNCATE ON class_group_make_up_compatibilities FOR EACH STATEMENT EXECUTE FUNCTION prepare_make_up_compatibility();

CREATE FUNCTION prepare_make_up_booking() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c make_up_credits%ROWTYPE; s class_sessions%ROWTYPE; root class_sessions%ROWTYPE; grp class_groups%ROWTYPE; now_at timestamptz; leaf uuid;
BEGIN
 IF TG_OP='DELETE' OR TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'Booking history cannot be deleted' USING ERRCODE='55000'; END IF;
 PERFORM lock_make_up_booking_subject(NEW.organization_id,NEW.student_id,NEW.source_class_group_id,NEW.destination_class_group_id,NEW.confirmed_session_id,NEW.credit_id);
 SELECT * INTO c FROM make_up_credits WHERE id=NEW.credit_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.source_class_group_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credit booking scope mismatch' USING ERRCODE='23503'; END IF;
 leaf:=make_up_current_session(make_up_root_session(NEW.confirmed_session_id,NEW.organization_id,NEW.destination_class_group_id),NEW.organization_id,NEW.destination_class_group_id);
 SELECT * INTO s FROM class_sessions WHERE id=leaf;
 now_at:=credit_command_now();
 IF TG_OP='INSERT' THEN
  IF NEW.confirmed_at IS NOT NULL OR NEW.occurrence_root_session_id IS NOT NULL OR NEW.recurring_schedule_id IS NOT NULL OR NEW.source_occurrence_date IS NOT NULL THEN RAISE EXCEPTION 'Booking identity/time is database-derived' USING ERRCODE='23514'; END IF;
  IF NEW.status<>'CONFIRMED' OR NEW.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Booking must begin confirmed' USING ERRCODE='23514'; END IF;
  IF s.id<>NEW.confirmed_session_id OR s.status<>'SCHEDULED' OR s.starts_at<=now_at THEN RAISE EXCEPTION 'Book a future current scheduled session' USING ERRCODE='23514'; END IF;
  SELECT * INTO grp FROM class_groups WHERE id=NEW.destination_class_group_id AND organization_id=NEW.organization_id;
  IF grp.status<>'ACTIVE' OR NOT EXISTS(SELECT FROM students WHERE id=NEW.student_id AND organization_id=NEW.organization_id AND status='ACTIVE') THEN RAISE EXCEPTION 'Active student and destination group required' USING ERRCODE='23514'; END IF;
  PERFORM id FROM class_group_make_up_compatibilities WHERE id=NEW.compatibility_id AND organization_id=NEW.organization_id AND source_class_group_id=NEW.source_class_group_id AND destination_class_group_id=NEW.destination_class_group_id AND enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'Explicit directional compatibility required' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM enrollments WHERE organization_id=NEW.organization_id AND student_id=NEW.student_id AND class_group_id=NEW.destination_class_group_id AND enrolled_at<=s.starts_at AND (ended_at IS NULL OR ended_at>s.starts_at)) THEN RAISE EXCEPTION 'Student already has a regular seat' USING ERRCODE='23514'; END IF;
  NEW.occurrence_root_session_id:=make_up_root_session(s.id,NEW.organization_id,NEW.destination_class_group_id);
  SELECT * INTO root FROM class_sessions WHERE id=NEW.occurrence_root_session_id;
  IF root.recurring_schedule_id IS NOT NULL AND root.source_occurrence_date IS NULL THEN RAISE EXCEPTION 'Recurring identity is unknown; do not infer legacy dates' USING ERRCODE='23514'; END IF;
  NEW.recurring_schedule_id:=root.recurring_schedule_id;NEW.source_occurrence_date:=root.source_occurrence_date;NEW.confirmed_at:=now_at;
  IF make_up_occupied_seats(NEW.organization_id,NEW.destination_class_group_id,NEW.occurrence_root_session_id,s.starts_at)>=grp.capacity THEN RAISE EXCEPTION 'Destination occurrence is full' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','cancelled_at','cancellation_starts_at','cancellation_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','cancellation_starts_at','cancellation_reason']) OR OLD.status<>'CONFIRMED' OR NEW.status='CONFIRMED' THEN RAISE EXCEPTION 'Invalid booking transition or immutable-field update' USING ERRCODE='55000'; END IF;
  IF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at OR NEW.cancellation_starts_at IS DISTINCT FROM OLD.cancellation_starts_at THEN RAISE EXCEPTION 'Cancellation time is database-derived' USING ERRCODE='23514'; END IF;
  NEW.cancelled_at:=now_at;NEW.cancellation_starts_at:=s.starts_at;NEW.cancellation_reason:=btrim(NEW.cancellation_reason);
  IF NEW.status IN ('CANCELLED_RESTORED','CANCELLED_FORFEITED') THEN NEW.status:=CASE WHEN s.starts_at-now_at>=interval '24 hours' THEN 'CANCELLED_RESTORED'::"MakeUpBookingStatus" ELSE 'CANCELLED_FORFEITED'::"MakeUpBookingStatus" END; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER prepare_make_up_booking BEFORE INSERT OR UPDATE OR DELETE ON make_up_bookings FOR EACH ROW EXECUTE FUNCTION prepare_make_up_booking();
CREATE TRIGGER make_up_booking_no_truncate BEFORE TRUNCATE ON make_up_bookings FOR EACH STATEMENT EXECUTE FUNCTION prepare_make_up_booking();
CREATE FUNCTION prepare_make_up_booking_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b make_up_bookings%ROWTYPE;
BEGIN
 SELECT * INTO b FROM make_up_bookings WHERE id=NEW.booking_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND credit_id=NEW.credit_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Booking event scope mismatch' USING ERRCODE='23503'; END IF;
 IF NEW.occurred_at IS NOT NULL OR NEW.actor_id IS NOT NULL OR NEW.evidence IS NOT NULL THEN RAISE EXCEPTION 'Event time/evidence/actor are server-derived' USING ERRCODE='23514'; END IF;
 IF NEW.event_type='CONFIRMED' THEN
  IF b.status<>'CONFIRMED' OR NEW.idempotency_key<>b.idempotency_key OR NEW.command_fingerprint<>b.command_fingerprint THEN RAISE EXCEPTION 'Confirmation event mismatch' USING ERRCODE='23514'; END IF;
  NEW.occurred_at:=b.confirmed_at;
 ELSE
  IF (NEW.event_type='STUDENT_CANCELLED_RESTORED' AND b.status<>'CANCELLED_RESTORED') OR (NEW.event_type='STUDENT_CANCELLED_FORFEITED' AND b.status<>'CANCELLED_FORFEITED') OR (NEW.event_type='PROVIDER_CANCELLED' AND b.status<>'PROVIDER_CANCELLED') OR b.status='CONFIRMED' THEN RAISE EXCEPTION 'Cancellation event mismatch' USING ERRCODE='23514'; END IF;
  IF NEW.reason IS DISTINCT FROM b.cancellation_reason THEN RAISE EXCEPTION 'Cancellation reason mismatch' USING ERRCODE='23514'; END IF;
  NEW.occurred_at:=b.cancelled_at;
 END IF;
 NEW.evidence:=jsonb_build_object('status',b.status,'occurrenceRootSessionId',b.occurrence_root_session_id,'confirmedSessionId',b.confirmed_session_id,'recurringScheduleId',b.recurring_schedule_id,'sourceOccurrenceDate',b.source_occurrence_date,'evaluatedStartsAt',b.cancellation_starts_at,'originalExpiresAt',(SELECT expires_at FROM make_up_credits WHERE id=b.credit_id));
 RETURN NEW;
END; $$;
CREATE TRIGGER prepare_make_up_booking_event BEFORE INSERT ON make_up_booking_events FOR EACH ROW EXECUTE FUNCTION prepare_make_up_booking_event();
CREATE TRIGGER make_up_booking_event_no_update_delete BEFORE UPDATE OR DELETE ON make_up_booking_events FOR EACH ROW EXECUTE FUNCTION reject_credit_history_mutation();
CREATE TRIGGER make_up_booking_event_no_truncate BEFORE TRUNCATE ON make_up_booking_events FOR EACH STATEMENT EXECUTE FUNCTION reject_credit_history_mutation();

CREATE OR REPLACE FUNCTION prepare_credit_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c make_up_credits%ROWTYPE; as_of timestamptz; typ text:=NEW.transaction_type::text; e make_up_booking_events%ROWTYPE; prior credit_transactions%ROWTYPE; q bigint; outstanding bigint; terminals bigint;
BEGIN
 SELECT * INTO c FROM make_up_credits WHERE id=NEW.credit_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credit not found in student organization' USING ERRCODE='23503'; END IF;
 IF NEW.occurred_at IS NOT NULL THEN RAISE EXCEPTION 'Ledger timestamp is database-derived' USING ERRCODE='23514'; END IF;
 as_of:=CASE WHEN typ='ISSUE' THEN c.issued_at ELSE credit_command_now() END;
 IF NEW.booking_id IS NOT NULL THEN
  SELECT * INTO e FROM make_up_booking_events WHERE id=NEW.booking_event_id AND booking_id=NEW.booking_id AND organization_id=NEW.organization_id AND student_id=NEW.student_id AND credit_id=NEW.credit_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking ledger event mismatch' USING ERRCODE='23503'; END IF;
  as_of:=e.occurred_at;
 END IF;
 IF as_of<c.issued_at THEN RAISE EXCEPTION 'Command clock precedes issuance' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text='FORFEIT' THEN 0 ELSE -quantity END),0),
 count(*) FILTER(WHERE transaction_type::text='CONSUME')-count(*) FILTER(WHERE transaction_type::text IN ('RESTORE','FORFEIT')),
 count(*) FILTER(WHERE transaction_type::text IN ('EXPIRE','REVOKE','FORFEIT')) INTO q,outstanding,terminals FROM credit_transactions WHERE credit_id=c.id;
 IF typ IN ('EXPIRE','REVOKE','CONSUME') AND (q<>1 OR outstanding<>0 OR terminals<>0) THEN RAISE EXCEPTION 'Credit is consumed or terminal' USING ERRCODE='23514'; END IF;
 IF typ='EXPIRE' AND as_of<c.expires_at THEN RAISE EXCEPTION 'Credit is not expired' USING ERRCODE='23514'; END IF;
 IF typ IN ('REVOKE','CONSUME') AND as_of>=c.expires_at THEN RAISE EXCEPTION 'Expired credit cannot be revoked or consumed' USING ERRCODE='23514'; END IF;
 IF typ='CONSUME' AND e.event_type<>'CONFIRMED' THEN RAISE EXCEPTION 'Consumption requires confirmation' USING ERRCODE='23514'; END IF;
 IF typ IN ('RESTORE','FORFEIT') THEN
  SELECT * INTO prior FROM credit_transactions WHERE id=NEW.consumption_id AND credit_id=c.id AND organization_id=c.organization_id AND student_id=c.student_id AND booking_id=NEW.booking_id AND transaction_type::text='CONSUME';
  IF NOT FOUND OR outstanding<>1 OR q<>0 OR terminals<>0 OR EXISTS(SELECT FROM credit_transactions WHERE consumption_id=prior.id) THEN RAISE EXCEPTION 'Matching unrestored consumption required' USING ERRCODE='23514'; END IF;
  IF typ='RESTORE' AND e.event_type NOT IN ('STUDENT_CANCELLED_RESTORED','PROVIDER_CANCELLED') THEN RAISE EXCEPTION 'Restoration requires eligible cancellation' USING ERRCODE='23514'; END IF;
  IF typ='FORFEIT' AND e.event_type<>'STUDENT_CANCELLED_FORFEITED' THEN RAISE EXCEPTION 'Forfeiture requires late student cancellation' USING ERRCODE='23514'; END IF;
 END IF;
 IF typ='EXPIRE' AND NEW.booking_id IS NOT NULL AND NOT EXISTS(SELECT FROM credit_transactions WHERE booking_event_id=e.id AND transaction_type::text='RESTORE') THEN RAISE EXCEPTION 'Booking expiration requires restoration in this command' USING ERRCODE='23514'; END IF;
 NEW.occurred_at:=as_of;RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION validate_credit_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; issues bigint; terminals bigint; q bigint; outstanding bigint;
BEGIN
 IF TG_TABLE_NAME='make_up_credits' THEN cid:=NEW.id; ELSE cid:=NEW.credit_id; END IF;
 PERFORM id FROM make_up_credits WHERE id=cid FOR UPDATE;
 SELECT count(*) FILTER(WHERE transaction_type::text='ISSUE'),count(*) FILTER(WHERE transaction_type::text IN ('EXPIRE','REVOKE','FORFEIT')),
 COALESCE(sum(CASE WHEN transaction_type::text IN ('ISSUE','RESTORE') THEN quantity WHEN transaction_type::text='FORFEIT' THEN 0 ELSE -quantity END),0),
 count(*) FILTER(WHERE transaction_type::text='CONSUME')-count(*) FILTER(WHERE transaction_type::text IN ('RESTORE','FORFEIT')) INTO issues,terminals,q,outstanding FROM credit_transactions WHERE credit_id=cid;
 IF issues<>1 OR terminals>1 OR outstanding NOT IN (0,1) OR q<0 OR q>1 OR (terminals=0 AND q<>1-outstanding) OR (terminals=1 AND (q<>0 OR outstanding<>0)) OR EXISTS(SELECT FROM credit_transactions WHERE credit_id=cid AND quantity<>1) THEN RAISE EXCEPTION 'Credit requires exactly one unit ISSUE and at most one full terminal debit; nonnegative balance required; invalid extended accounting state' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE OR REPLACE FUNCTION make_up_credit_available_quantity(p_credit uuid,p_organization uuid,p_as_of timestamptz DEFAULT clock_timestamp()) RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN p_as_of<c.issued_at OR p_as_of>=c.expires_at THEN 0::bigint ELSE COALESCE((SELECT sum(CASE WHEN t.transaction_type::text IN ('ISSUE','RESTORE') THEN t.quantity::bigint WHEN t.transaction_type::text='FORFEIT' THEN 0::bigint ELSE -t.quantity::bigint END) FROM credit_transactions t WHERE t.credit_id=c.id AND t.occurred_at<=p_as_of),0) END FROM make_up_credits c WHERE c.id=p_credit AND c.organization_id=p_organization
$$;

CREATE FUNCTION validate_make_up_booking_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bid uuid; b make_up_bookings%ROWTYPE; consumes bigint; restores bigint; forfeits bigint; cancels bigint; expired bigint; leaf uuid;
BEGIN
 IF TG_TABLE_NAME='make_up_bookings' THEN bid:=NEW.id; ELSE bid:=NEW.booking_id; END IF;
 IF bid IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO b FROM make_up_bookings WHERE id=bid FOR UPDATE;
 SELECT count(*) FILTER(WHERE transaction_type::text='CONSUME'),count(*) FILTER(WHERE transaction_type::text='RESTORE'),count(*) FILTER(WHERE transaction_type::text='FORFEIT') INTO consumes,restores,forfeits FROM credit_transactions WHERE booking_id=bid;
 IF consumes<>1 OR (SELECT count(*) FROM make_up_booking_events WHERE booking_id=bid AND event_type='CONFIRMED')<>1 THEN RAISE EXCEPTION 'Booking requires one confirmation and consumption' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO cancels FROM make_up_booking_events WHERE booking_id=bid AND event_type<>'CONFIRMED';
 IF b.status='CONFIRMED' THEN
  leaf:=make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id);
  IF restores<>0 OR forfeits<>0 OR cancels<>0 OR (SELECT status FROM class_sessions WHERE id=leaf)='CANCELLED' THEN RAISE EXCEPTION 'Confirmed booking must retain its consumption and valid destination' USING ERRCODE='23514'; END IF;
 ELSE
  IF cancels<>1 THEN RAISE EXCEPTION 'Cancelled booking requires one cancellation event' USING ERRCODE='23514'; END IF;
  IF b.status='CANCELLED_FORFEITED' THEN
   IF restores<>0 OR forfeits<>1 THEN RAISE EXCEPTION 'Late cancellation requires explicit forfeiture' USING ERRCODE='23514'; END IF;
  ELSE
   IF restores<>1 OR forfeits<>0 THEN RAISE EXCEPTION 'Eligible cancellation requires restoration' USING ERRCODE='23514'; END IF;
   IF b.cancelled_at>=(SELECT expires_at FROM make_up_credits WHERE id=b.credit_id) THEN
    SELECT count(*) INTO expired FROM credit_transactions WHERE booking_id=bid AND transaction_type::text='EXPIRE' AND booking_event_id=(SELECT id FROM make_up_booking_events WHERE booking_id=bid AND event_type<>'CONFIRMED');
    IF expired<>1 THEN RAISE EXCEPTION 'Expired restoration requires atomic expiration in the same command' USING ERRCODE='23514'; END IF;
   END IF;
  END IF;
 END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER make_up_booking_history_consistent AFTER INSERT OR UPDATE ON make_up_bookings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_booking_history();
CREATE CONSTRAINT TRIGGER make_up_booking_event_consistent AFTER INSERT ON make_up_booking_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_booking_history();
CREATE CONSTRAINT TRIGGER make_up_booking_ledger_consistent AFTER INSERT ON credit_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_booking_history();

CREATE FUNCTION validate_make_up_occurrence_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org uuid; grp uuid; item record; leaf uuid; s class_sessions%ROWTYPE; cap integer;
BEGIN
 IF TG_TABLE_NAME='class_groups' THEN org:=NEW.organization_id;grp:=NEW.id;
 ELSIF TG_TABLE_NAME='class_sessions' THEN org:=NEW.organization_id;grp:=NEW.class_group_id;
 ELSIF TG_TABLE_NAME='make_up_bookings' THEN org:=NEW.organization_id;grp:=NEW.destination_class_group_id;
 ELSE IF TG_OP='DELETE' THEN org:=OLD.organization_id;grp:=OLD.class_group_id; ELSE org:=NEW.organization_id;grp:=NEW.class_group_id; END IF; END IF;
 IF TG_TABLE_NAME='class_sessions' THEN IF EXISTS(SELECT FROM make_up_bookings b WHERE b.occurrence_root_session_id=NEW.id AND (b.organization_id IS DISTINCT FROM NEW.organization_id OR b.destination_class_group_id IS DISTINCT FROM NEW.class_group_id OR b.recurring_schedule_id IS DISTINCT FROM NEW.recurring_schedule_id OR b.source_occurrence_date IS DISTINCT FROM NEW.source_occurrence_date OR NEW.rescheduled_from_session_id IS NOT NULL)) THEN RAISE EXCEPTION 'Booked occurrence root identity is immutable' USING ERRCODE='23514'; END IF; END IF;
 PERFORM id FROM class_groups WHERE id=grp AND organization_id=org FOR UPDATE;
 SELECT capacity INTO cap FROM class_groups WHERE id=grp AND organization_id=org;
 FOR item IN SELECT DISTINCT occurrence_root_session_id root FROM make_up_bookings WHERE organization_id=org AND destination_class_group_id=grp AND status='CONFIRMED' ORDER BY occurrence_root_session_id LOOP
  leaf:=make_up_current_session(item.root,org,grp);SELECT * INTO s FROM class_sessions WHERE id=leaf;
  IF s.status='CANCELLED' OR (s.ends_at>credit_command_now() AND make_up_occupied_seats(org,grp,item.root,s.starts_at)>cap) THEN RAISE EXCEPTION 'Booked occurrence invalid or over capacity' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER make_up_capacity_booking AFTER INSERT OR UPDATE ON make_up_bookings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_occurrence_capacity();
CREATE CONSTRAINT TRIGGER make_up_capacity_enrollment AFTER INSERT OR UPDATE OR DELETE ON enrollments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_occurrence_capacity();
CREATE CONSTRAINT TRIGGER make_up_capacity_group AFTER UPDATE ON class_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_occurrence_capacity();
CREATE CONSTRAINT TRIGGER make_up_capacity_session AFTER INSERT OR UPDATE ON class_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_make_up_occurrence_capacity();
COMMIT;
