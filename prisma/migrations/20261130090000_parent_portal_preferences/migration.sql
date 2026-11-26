-- CreateTable
CREATE TABLE "parent_preferences" (
    "account_id" UUID NOT NULL,
    "email_reminders" BOOLEAN NOT NULL DEFAULT false,
    "booking_notifications" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "parent_preferences_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "parent_participation" (
    "account_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "occurrence_key" TEXT NOT NULL,
    "attending" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "parent_participation_pkey" PRIMARY KEY ("organization_id","student_id","occurrence_key","account_id")
);

-- AddForeignKey
ALTER TABLE "parent_preferences" ADD CONSTRAINT "parent_preferences_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_participation" ADD CONSTRAINT "parent_participation_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_participation" ADD CONSTRAINT "parent_participation_student_id_organization_id_fkey" FOREIGN KEY ("student_id", "organization_id") REFERENCES "students"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

