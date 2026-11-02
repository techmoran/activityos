ALTER TABLE "organizations"
ADD COLUMN "timezone" VARCHAR(64) NOT NULL DEFAULT 'America/Los_Angeles';

CREATE TABLE "recurring_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "class_group_id" UUID NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "recurring_schedules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recurring_schedules_day_of_week_check" CHECK ("day_of_week" BETWEEN 1 AND 7),
    CONSTRAINT "recurring_schedules_start_time_format_check" CHECK ("start_time" ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT "recurring_schedules_end_time_format_check" CHECK ("end_time" ~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT "recurring_schedules_time_order_check" CHECK ("end_time" > "start_time")
);

CREATE UNIQUE INDEX "recurring_schedules_class_group_day_time_key"
ON "recurring_schedules"("class_group_id", "day_of_week", "start_time", "end_time");

CREATE INDEX "recurring_schedules_organization_id_day_of_week_idx"
ON "recurring_schedules"("organization_id", "day_of_week");

CREATE INDEX "recurring_schedules_class_group_id_day_of_week_idx"
ON "recurring_schedules"("class_group_id", "day_of_week");

ALTER TABLE "recurring_schedules"
ADD CONSTRAINT "recurring_schedules_organization_id_fkey"
FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "recurring_schedules"
ADD CONSTRAINT "recurring_schedules_class_group_id_organization_id_fkey"
FOREIGN KEY ("class_group_id", "organization_id") REFERENCES "class_groups"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
