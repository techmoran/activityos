-- Separate audit vocabulary for completion of an attendance roster.
-- The existing SUBMITTED value is retained for compatibility.
ALTER TYPE "AttendanceEventType" ADD VALUE 'ROSTER_SUBMITTED';
