-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "guardian_policy_url" TEXT,
ADD COLUMN     "guardian_policy_version" TEXT;

-- CreateTable
CREATE TABLE "guardians" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,

    CONSTRAINT "guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_students" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "relationship" TEXT NOT NULL,
    "primary_contact" BOOLEAN NOT NULL DEFAULT false,
    "login_enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "guardian_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_student_grants" (
    "relationship_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guardian_student_grants_pkey" PRIMARY KEY ("relationship_id")
);

-- CreateTable
CREATE TABLE "guardian_invitations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "relationship_ids" UUID[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by_id" UUID,
    "acknowledgment" JSONB,

    CONSTRAINT "guardian_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_notifications" (
    "invitation_id" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "failed_at" TIMESTAMPTZ(6),

    CONSTRAINT "guardian_notifications_pkey" PRIMARY KEY ("invitation_id")
);

-- CreateIndex
CREATE INDEX "guardians_organization_id_last_name_first_name_idx" ON "guardians"("organization_id", "last_name", "first_name");

-- CreateIndex
CREATE UNIQUE INDEX "guardians_id_organization_id_key" ON "guardians"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "guardians_organization_id_email_key" ON "guardians"("organization_id", "email");

-- CreateIndex
CREATE INDEX "guardian_students_organization_id_student_id_idx" ON "guardian_students"("organization_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_students_guardian_id_student_id_key" ON "guardian_students"("guardian_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_students_id_organization_id_key" ON "guardian_students"("id", "organization_id");

-- CreateIndex
CREATE INDEX "guardian_student_grants_account_id_idx" ON "guardian_student_grants"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_student_grants_relationship_id_organization_id_key" ON "guardian_student_grants"("relationship_id", "organization_id");

-- CreateIndex
CREATE INDEX "guardian_invitations_organization_id_guardian_id_created_at_idx" ON "guardian_invitations"("organization_id", "guardian_id", "created_at");

-- CreateIndex
CREATE INDEX "guardian_notifications_next_attempt_at_idx" ON "guardian_notifications"("next_attempt_at");

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_students" ADD CONSTRAINT "guardian_students_guardian_id_organization_id_fkey" FOREIGN KEY ("guardian_id", "organization_id") REFERENCES "guardians"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_students" ADD CONSTRAINT "guardian_students_student_id_organization_id_fkey" FOREIGN KEY ("student_id", "organization_id") REFERENCES "students"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_student_grants" ADD CONSTRAINT "guardian_student_grants_relationship_id_organization_id_fkey" FOREIGN KEY ("relationship_id", "organization_id") REFERENCES "guardian_students"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_student_grants" ADD CONSTRAINT "guardian_student_grants_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_invitations" ADD CONSTRAINT "guardian_invitations_guardian_id_organization_id_fkey" FOREIGN KEY ("guardian_id", "organization_id") REFERENCES "guardians"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_invitations" ADD CONSTRAINT "guardian_invitations_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id") REFERENCES "user_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_notifications" ADD CONSTRAINT "guardian_notifications_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "guardian_invitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

