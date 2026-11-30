-- CreateTable
CREATE TABLE "HolidayClosure" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "nominalDate" DATE,
    "federalKey" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "HolidayClosure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingSettings" (
    "organizationId" UUID NOT NULL,
    "frequency" INTEGER NOT NULL DEFAULT 1,
    "currency" CHAR(3) NOT NULL,
    "leadDays" INTEGER NOT NULL DEFAULT 0,
    "dueDays" INTEGER NOT NULL DEFAULT 14,
    "siblingBasisPoints" INTEGER NOT NULL DEFAULT 0,
    "siblingPolicy" TEXT NOT NULL DEFAULT 'ADDITIONAL',
    "zelleRecipient" TEXT NOT NULL DEFAULT '',
    "zelleMemo" TEXT NOT NULL DEFAULT '',
    "automaticFrom" DATE,
    "lastGeneratedOn" DATE,

    CONSTRAINT "BillingSettings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "BillingPrice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "frequency" INTEGER,
    "mode" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "BillingPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingRateAdjustment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "BillingRateAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingAccount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "responsibleId" UUID NOT NULL,

    CONSTRAINT "BillingAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingStudent" (
    "organizationId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "accountId" UUID NOT NULL,

    CONSTRAINT "BillingStudent_pkey" PRIMARY KEY ("organizationId","studentId")
);

-- CreateTable
CREATE TABLE "BillingViewer" (
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "guardianId" UUID NOT NULL,

    CONSTRAINT "BillingViewer_pkey" PRIMARY KEY ("accountId","organizationId","guardianId")
);

-- CreateTable
CREATE TABLE "BillingInvoice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "runDate" DATE NOT NULL,
    "generationKey" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "number" INTEGER,
    "issuedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "details" JSONB NOT NULL,
    "manual" JSONB NOT NULL DEFAULT '[]',
    "total" INTEGER NOT NULL,

    CONSTRAINT "BillingInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingCharge" (
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "invoiceId" UUID NOT NULL,

    CONSTRAINT "BillingCharge_pkey" PRIMARY KEY ("organizationId","studentId","groupId","startsOn")
);

-- CreateTable
CREATE TABLE "BillingPayment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "paidOn" DATE NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "recordedBy" UUID NOT NULL,
    "reversedOn" DATE,

    CONSTRAINT "BillingPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingAllocation" (
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "BillingAllocation_pkey" PRIMARY KEY ("paymentId","invoiceId")
);

-- CreateTable
CREATE TABLE "BillingAudit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "subjectId" UUID NOT NULL,
    "evidence" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HolidayClosure_organizationId_startsOn_endsOn_idx" ON "HolidayClosure"("organizationId", "startsOn", "endsOn");

-- CreateIndex
CREATE UNIQUE INDEX "HolidayClosure_organizationId_federalKey_key" ON "HolidayClosure"("organizationId", "federalKey");

-- CreateIndex
CREATE UNIQUE INDEX "HolidayClosure_organizationId_name_startsOn_endsOn_key" ON "HolidayClosure"("organizationId", "name", "startsOn", "endsOn");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPrice_organizationId_groupId_effectiveFrom_key" ON "BillingPrice"("organizationId", "groupId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "BillingRateAdjustment_organizationId_enrollmentId_effective_key" ON "BillingRateAdjustment"("organizationId", "enrollmentId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "BillingAccount_id_organizationId_key" ON "BillingAccount"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingInvoice_id_organizationId_accountId_key" ON "BillingInvoice"("id", "organizationId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingInvoice_organizationId_number_key" ON "BillingInvoice"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "BillingInvoice_organizationId_accountId_generationKey_key" ON "BillingInvoice"("organizationId", "accountId", "generationKey");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPayment_id_organizationId_accountId_key" ON "BillingPayment"("id", "organizationId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPayment_organizationId_method_reference_key" ON "BillingPayment"("organizationId", "method", "reference");

-- CreateIndex
CREATE INDEX "BillingAudit_organizationId_subjectId_createdAt_idx" ON "BillingAudit"("organizationId", "subjectId", "createdAt");

-- AddForeignKey
ALTER TABLE "BillingStudent" ADD CONSTRAINT "BillingStudent_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "BillingAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingViewer" ADD CONSTRAINT "BillingViewer_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "BillingAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingInvoice" ADD CONSTRAINT "BillingInvoice_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "BillingAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingCharge" ADD CONSTRAINT "BillingCharge_invoiceId_organizationId_accountId_fkey" FOREIGN KEY ("invoiceId", "organizationId", "accountId") REFERENCES "BillingInvoice"("id", "organizationId", "accountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingPayment" ADD CONSTRAINT "BillingPayment_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "BillingAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingAllocation" ADD CONSTRAINT "BillingAllocation_paymentId_organizationId_accountId_fkey" FOREIGN KEY ("paymentId", "organizationId", "accountId") REFERENCES "BillingPayment"("id", "organizationId", "accountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingAllocation" ADD CONSTRAINT "BillingAllocation_invoiceId_organizationId_accountId_fkey" FOREIGN KEY ("invoiceId", "organizationId", "accountId") REFERENCES "BillingInvoice"("id", "organizationId", "accountId") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "HolidayClosure"
  ADD CHECK ("startsOn" <= "endsOn"),
  ADD FOREIGN KEY ("organizationId") REFERENCES organizations(id);
ALTER TABLE "BillingSettings"
  ADD CHECK (frequency IN (1,3,6,12) AND "leadDays" BETWEEN 0 AND 60 AND "dueDays" BETWEEN 0 AND 365 AND "siblingBasisPoints" BETWEEN 0 AND 10000 AND "siblingPolicy" IN ('ALL','ADDITIONAL')),
  ADD FOREIGN KEY ("organizationId") REFERENCES organizations(id);
ALTER TABLE "BillingPrice"
  ADD CHECK (frequency IN (1,3,6,12) AND amount >= 0 AND mode IN ('FIXED','PER_CLASS')),
  ADD FOREIGN KEY ("groupId","organizationId") REFERENCES class_groups(id,organization_id);
ALTER TABLE "BillingRateAdjustment" ADD FOREIGN KEY ("organizationId") REFERENCES organizations(id);
ALTER TABLE "BillingAccount" ADD FOREIGN KEY ("responsibleId","organizationId") REFERENCES guardians(id,organization_id);
ALTER TABLE "BillingStudent" ADD FOREIGN KEY ("studentId","organizationId") REFERENCES students(id,organization_id);
ALTER TABLE "BillingViewer" ADD FOREIGN KEY ("guardianId","organizationId") REFERENCES guardians(id,organization_id);
ALTER TABLE "BillingInvoice" ADD CHECK (total >= 0 AND ("number" IS NULL) = ("issuedAt" IS NULL));
ALTER TABLE "BillingCharge"
  ADD CHECK ("startsOn" <= "endsOn"),
  ADD FOREIGN KEY ("groupId","organizationId") REFERENCES class_groups(id,organization_id),
  ADD FOREIGN KEY ("studentId","organizationId") REFERENCES students(id,organization_id);
ALTER TABLE "BillingPayment" ADD CHECK (amount > 0);
ALTER TABLE "BillingAllocation" ADD CHECK (amount > 0);
ALTER TABLE "BillingAudit" ADD FOREIGN KEY ("organizationId") REFERENCES organizations(id);

CREATE FUNCTION activityos_assert_open_date(org uuid, starts timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE local_day date;
BEGIN
  SELECT (starts AT TIME ZONE timezone)::date INTO local_day FROM organizations WHERE id=org FOR UPDATE;
  IF EXISTS (SELECT FROM "HolidayClosure" WHERE "organizationId"=org AND enabled AND local_day BETWEEN "startsOn" AND "endsOn") THEN
    RAISE EXCEPTION 'The organization is closed on %', local_day USING ERRCODE='23514';
  END IF;
END $$;

CREATE FUNCTION activityos_check_session_closure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='SCHEDULED' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.starts_at IS DISTINCT FROM NEW.starts_at) THEN
    PERFORM activityos_assert_open_date(NEW.organization_id,NEW.starts_at);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER activityos_session_closure BEFORE INSERT OR UPDATE OF status,starts_at ON class_sessions
  FOR EACH ROW EXECUTE FUNCTION activityos_check_session_closure();

CREATE FUNCTION activityos_check_booking_closure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='CONFIRMED' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.confirmed_session_id IS DISTINCT FROM NEW.confirmed_session_id) THEN
    PERFORM activityos_assert_open_date(NEW.organization_id,s.starts_at)
      FROM class_sessions s WHERE s.id=NEW.confirmed_session_id AND s.organization_id=NEW.organization_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER activityos_booking_closure BEFORE INSERT OR UPDATE OF status,confirmed_session_id ON make_up_bookings
  FOR EACH ROW EXECUTE FUNCTION activityos_check_booking_closure();

CREATE FUNCTION activityos_check_closure_conflicts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org_zone text;
BEGIN
  SELECT timezone INTO org_zone FROM organizations WHERE id=NEW."organizationId" FOR UPDATE;
  IF NEW.enabled AND EXISTS (
    SELECT FROM class_sessions s WHERE s.organization_id=NEW."organizationId" AND s.status='SCHEDULED'
    AND s.starts_at >= clock_timestamp() AND (s.starts_at AT TIME ZONE org_zone)::date BETWEEN NEW."startsOn" AND NEW."endsOn"
  ) THEN
    RAISE EXCEPTION 'Resolve scheduled sessions before enabling this closure' USING ERRCODE='23514';
  END IF;
  IF NEW.enabled AND EXISTS (
    SELECT FROM "HolidayClosure" h WHERE h."organizationId"=NEW."organizationId" AND h.id<>NEW.id AND h.enabled
    AND h."startsOn"<=NEW."endsOn" AND h."endsOn">=NEW."startsOn"
  ) THEN
    RAISE EXCEPTION 'An enabled closure already covers this date range' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activityos_closure_conflicts BEFORE INSERT OR UPDATE ON "HolidayClosure"
  FOR EACH ROW EXECUTE FUNCTION activityos_check_closure_conflicts();

CREATE FUNCTION activityos_protect_invoice_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."issuedAt" IS NOT NULL AND (
    TG_OP='DELETE' OR (to_jsonb(NEW)-'voidedAt') IS DISTINCT FROM (to_jsonb(OLD)-'voidedAt')
    OR (OLD."voidedAt" IS NOT NULL AND OLD."voidedAt" IS DISTINCT FROM NEW."voidedAt")
  ) THEN
    RAISE EXCEPTION 'Issued invoice snapshots are immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activityos_invoice_snapshot BEFORE UPDATE OR DELETE ON "BillingInvoice"
  FOR EACH ROW EXECUTE FUNCTION activityos_protect_invoice_snapshot();
