-- CreateEnum
CREATE TYPE "OrganizationRole" AS ENUM ('OWNER', 'ADMINISTRATOR', 'INSTRUCTOR', 'FINANCE_MANAGER');

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "business_address" TEXT,
ADD COLUMN     "business_email" TEXT,
ADD COLUMN     "business_phone" TEXT,
ADD COLUMN     "country" CHAR(2),
ADD COLUMN     "currency" CHAR(3),
ADD COLUMN     "organization_type" TEXT;

-- CreateTable
CREATE TABLE "user_accounts" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_identities" (
    "provider" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "account_id" UUID NOT NULL,
    "verified_email" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("provider","issuer","subject")
);

-- CreateTable
CREATE TABLE "organization_memberships" (
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "organization_memberships_pkey" PRIMARY KEY ("organization_id","account_id")
);

-- CreateTable
CREATE TABLE "organization_role_assignments" (
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "role" "OrganizationRole" NOT NULL,

    CONSTRAINT "organization_role_assignments_pkey" PRIMARY KEY ("organization_id","account_id","role")
);

-- CreateTable
CREATE TABLE "organization_registrations" (
    "account_id" UUID NOT NULL,
    "command_key" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "terms_version" TEXT NOT NULL,
    "privacy_version" TEXT NOT NULL,
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_registrations_pkey" PRIMARY KEY ("account_id","command_key")
);

-- CreateIndex
CREATE INDEX "external_identities_account_id_idx" ON "external_identities"("account_id");

-- CreateIndex
CREATE INDEX "organization_memberships_account_id_revoked_at_idx" ON "organization_memberships"("account_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "organization_registrations_organization_id_key" ON "organization_registrations"("organization_id");

-- AddForeignKey
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_role_assignments" ADD CONSTRAINT "organization_role_assignments_organization_id_account_id_fkey" FOREIGN KEY ("organization_id", "account_id") REFERENCES "organization_memberships"("organization_id", "account_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_registrations" ADD CONSTRAINT "organization_registrations_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_registrations" ADD CONSTRAINT "organization_registrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

