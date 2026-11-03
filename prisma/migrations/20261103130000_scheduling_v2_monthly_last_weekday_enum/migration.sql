-- Distinguish “last weekday of the month” from an actual fifth weekday.
-- The separate migration boundary ensures PostgreSQL commits the enum value
-- before the following migration uses it in a CHECK constraint.
ALTER TYPE "RecurrencePattern" ADD VALUE 'MONTHLY_LAST_WEEKDAY';
