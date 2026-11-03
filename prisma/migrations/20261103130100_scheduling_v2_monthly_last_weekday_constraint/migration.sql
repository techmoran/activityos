ALTER TABLE "recurring_schedule_versions"
  DROP CONSTRAINT "recurring_schedule_versions_pattern_fields_check";

ALTER TABLE "recurring_schedule_versions"
  ADD CONSTRAINT "recurring_schedule_versions_pattern_fields_check" CHECK (
    ("frequency" = 'WEEKLY' AND "pattern" = 'WEEKLY_DAYS'
      AND "weekday_mask" BETWEEN 1 AND 127
      AND "day_of_month" IS NULL AND "ordinal" IS NULL AND "weekday" IS NULL)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_DAY_OF_MONTH'
      AND "weekday_mask" IS NULL AND "day_of_month" BETWEEN 1 AND 31
      AND "ordinal" IS NULL AND "weekday" IS NULL)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_NTH_WEEKDAY'
      AND "weekday_mask" IS NULL AND "day_of_month" IS NULL
      AND "ordinal" BETWEEN 1 AND 5 AND "weekday" BETWEEN 1 AND 7)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_LAST_WEEKDAY'
      AND "weekday_mask" IS NULL AND "day_of_month" IS NULL
      AND "ordinal" IS NULL AND "weekday" BETWEEN 1 AND 7)
    OR
    ("frequency" = 'MONTHLY' AND "pattern" = 'MONTHLY_LAST_DAY'
      AND "weekday_mask" IS NULL AND "day_of_month" IS NULL
      AND "ordinal" IS NULL AND "weekday" IS NULL)
  );
