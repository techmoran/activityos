-- CreateTable
CREATE TABLE "BillingCreditNote" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "commandId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "effectiveOn" DATE NOT NULL,
    "issuedBy" UUID NOT NULL,

    CONSTRAINT "BillingCreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillingCreditNote_invoiceId_idx" ON "BillingCreditNote"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingCreditNote_organizationId_commandId_key" ON "BillingCreditNote"("organizationId", "commandId");

-- AddForeignKey
ALTER TABLE "BillingCreditNote" ADD CONSTRAINT "BillingCreditNote_invoiceId_organizationId_accountId_fkey" FOREIGN KEY ("invoiceId", "organizationId", "accountId") REFERENCES "BillingInvoice"("id", "organizationId", "accountId") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "BillingCreditNote" ADD CHECK (amount > 0);

CREATE FUNCTION activityos_assert_unique_tuition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM organizations WHERE id=NEW."organizationId" FOR UPDATE;
  IF EXISTS (SELECT FROM "BillingCharge" c WHERE c."organizationId"=NEW."organizationId"
      AND c."studentId"=NEW."studentId" AND c."groupId"=NEW."groupId"
      AND c."startsOn"<=NEW."endsOn" AND c."endsOn">=NEW."startsOn") THEN
    RAISE EXCEPTION 'Tuition for this student, group and period is already reserved' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activityos_unique_tuition BEFORE INSERT ON "BillingCharge"
  FOR EACH ROW EXECUTE FUNCTION activityos_assert_unique_tuition();

CREATE FUNCTION activityos_protect_credit_note() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Issued credit notes are immutable' USING ERRCODE='23514';
END $$;

CREATE TRIGGER activityos_credit_note_immutable BEFORE UPDATE OR DELETE ON "BillingCreditNote"
  FOR EACH ROW EXECUTE FUNCTION activityos_protect_credit_note();
