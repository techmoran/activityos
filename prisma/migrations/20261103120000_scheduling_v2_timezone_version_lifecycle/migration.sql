BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organization_timezone_versions_no_overlapping_ranges'
      AND convalidated
  ) THEN
    RAISE EXCEPTION 'Timezone lifecycle preflight failed: effective-range exclusion constraint is missing or unvalidated';
  END IF;

  IF EXISTS (
    SELECT 1 FROM organizations o
    WHERE NOT EXISTS (SELECT 1 FROM pg_timezone_names tz WHERE tz.name = o.timezone)
  ) THEN
    RAISE EXCEPTION 'Timezone lifecycle preflight failed: an organization has an invalid IANA timezone';
  END IF;

  IF EXISTS (
    SELECT 1 FROM organization_timezone_versions v
    WHERE NOT EXISTS (SELECT 1 FROM pg_timezone_names tz WHERE tz.name = v.timezone)
  ) THEN
    RAISE EXCEPTION 'Timezone lifecycle preflight failed: an existing timezone version has an invalid IANA timezone';
  END IF;

  IF EXISTS (
    SELECT 1 FROM organizations o
    WHERE EXISTS (SELECT 1 FROM organization_timezone_versions v WHERE v.organization_id = o.id)
      AND NOT EXISTS (
        SELECT 1 FROM organization_timezone_versions v
        WHERE v.organization_id = o.id AND v.effective_to IS NULL AND v.timezone = o.timezone
      )
  ) THEN
    RAISE EXCEPTION 'Timezone lifecycle preflight failed: existing timezone history has no open version matching the organization mirror';
  END IF;
END $$;

-- Phase 1 created technical cutover baselines with MIGRATION_BASELINE. Re-label
-- those same initial rows as INITIAL_SNAPSHOT without changing their IDs,
-- timezone, or effective instant. This remains a technical baseline, not a
-- claim about historical business-effective dates.
UPDATE organization_timezone_versions v
SET provenance = 'INITIAL_SNAPSHOT'
FROM organizations o
WHERE o.id = v.organization_id
  AND v.effective_to IS NULL
  AND v.timezone = o.timezone
  AND v.provenance = 'MIGRATION_BASELINE';

-- A missing history is initialized at this technical cutover instant. It is
-- explicitly not inferred from organization.created_at or any session dates.
INSERT INTO organization_timezone_versions (
  id, organization_id, timezone, effective_from, provenance
)
SELECT gen_random_uuid(), o.id, o.timezone, clock_timestamp(), 'INITIAL_SNAPSHOT'
FROM organizations o
WHERE NOT EXISTS (
  SELECT 1 FROM organization_timezone_versions v WHERE v.organization_id = o.id
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM organizations o
    WHERE NOT EXISTS (
      SELECT 1 FROM organization_timezone_versions v
      WHERE v.organization_id = o.id AND v.effective_to IS NULL AND v.timezone = o.timezone
    )
  ) THEN
    RAISE EXCEPTION 'Timezone lifecycle backfill failed: every organization must have one open version matching its timezone mirror';
  END IF;
  IF EXISTS (
    SELECT 1 FROM organizations o
    WHERE NOT EXISTS (
      SELECT 1 FROM organization_timezone_versions v
      WHERE v.organization_id = o.id AND v.provenance = 'INITIAL_SNAPSHOT'
    )
  ) THEN
    RAISE EXCEPTION 'Timezone lifecycle backfill failed: every organization must retain an INITIAL_SNAPSHOT baseline';
  END IF;
END $$;

COMMIT;
