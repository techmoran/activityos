-- PostgreSQL requires a newly added enum label to be committed before it can
-- be used by a later migration. Keep this label addition in its own migration.
ALTER TYPE "TimezoneVersionProvenance" ADD VALUE IF NOT EXISTS 'INITIAL_SNAPSHOT';
