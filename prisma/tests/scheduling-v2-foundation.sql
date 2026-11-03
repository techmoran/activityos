\set ON_ERROR_STOP on
BEGIN;

-- PostgreSQL constraint smoke tests. All fixtures are inside this transaction;
-- the final ROLLBACK guarantees no test organizations or related rows remain.
DO $$
DECLARE
  org_a UUID := gen_random_uuid();
  org_b UUID := gen_random_uuid();
  instructor_a UUID := gen_random_uuid();
  instructor_b UUID := gen_random_uuid();
  group_a UUID := gen_random_uuid();
  group_b UUID := gen_random_uuid();
  schedule_a UUID := gen_random_uuid();
  schedule_b UUID := gen_random_uuid();
  tz_a UUID := gen_random_uuid();
  tz_b UUID := gen_random_uuid();
  assignment_a UUID := gen_random_uuid();
  assignment_b UUID := gen_random_uuid();
  version_a UUID := gen_random_uuid();
  version_b UUID := gen_random_uuid();
  session_a UUID := gen_random_uuid();
BEGIN
  INSERT INTO organizations (id, name, slug, timezone, updated_at)
  VALUES (org_a, 'Scheduling v2 constraint test A', 'scheduling-v2-test-' || org_a::text, 'America/Los_Angeles', now()),
         (org_b, 'Scheduling v2 constraint test B', 'scheduling-v2-test-' || org_b::text, 'America/Los_Angeles', now());
  INSERT INTO instructors (id, organization_id, first_name, last_name, updated_at)
  VALUES (instructor_a, org_a, 'Test', 'Instructor A', now()),
         (instructor_b, org_b, 'Test', 'Instructor B', now());
  INSERT INTO class_groups (id, organization_id, instructor_id, name, updated_at)
  VALUES (group_a, org_a, instructor_a, 'Scheduling v2 Group A', now()),
         (group_b, org_b, instructor_b, 'Scheduling v2 Group B', now());
  INSERT INTO recurring_schedules (id, organization_id, class_group_id, day_of_week, start_time, end_time, updated_at)
  VALUES (schedule_a, org_a, group_a, 2, '09:00', '10:00', now()),
         (schedule_b, org_b, group_b, 2, '09:00', '10:00', now());
  INSERT INTO organization_timezone_versions (id, organization_id, timezone, effective_from, effective_to)
  VALUES (tz_a, org_a, 'America/Los_Angeles', '2030-01-01T00:00:00Z', '2030-02-01T00:00:00Z'),
         (tz_b, org_b, 'America/Los_Angeles', '2030-01-01T00:00:00Z', NULL);
  INSERT INTO organization_timezone_versions (id, organization_id, timezone, effective_from, effective_to)
  VALUES (gen_random_uuid(), org_a, 'America/Los_Angeles', '2030-02-01T00:00:00Z', '2030-03-01T00:00:00Z');
  BEGIN
    INSERT INTO organization_timezone_versions (id, organization_id, timezone, effective_from, effective_to)
    VALUES (gen_random_uuid(), org_a, 'America/Los_Angeles', '2030-01-15T00:00:00Z', '2030-02-15T00:00:00Z');
    RAISE EXCEPTION 'Expected overlapping timezone version rejection';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  INSERT INTO class_group_instructor_assignments (id, organization_id, class_group_id, instructor_id, effective_from, effective_to)
  VALUES (assignment_a, org_a, group_a, instructor_a, '2030-01-01', '2030-02-01'),
         (assignment_b, org_b, group_b, instructor_b, '2030-01-01', NULL);
  INSERT INTO recurring_schedule_versions (
    id, schedule_id, organization_id, class_group_id, timezone_version_id,
    effective_from, effective_to, anchor_local_date, frequency, interval, pattern,
    weekday_mask, start_time, end_time
  ) VALUES (
    version_a, schedule_a, org_a, group_a, tz_a,
    '2030-01-01', '2030-02-01', '2030-01-01', 'WEEKLY', 2, 'WEEKLY_DAYS', 10, '09:00', '10:00'
  );

  -- Adjacent version ranges are valid; overlapping versions for one schedule are not.
  INSERT INTO recurring_schedule_versions (
    id, schedule_id, organization_id, class_group_id, timezone_version_id,
    effective_from, effective_to, anchor_local_date, frequency, interval, pattern,
    weekday_mask, start_time, end_time
  ) VALUES (
    version_b, schedule_a, org_a, group_a, tz_a,
    '2030-02-01', '2030-03-01', '2030-01-01', 'WEEKLY', 2, 'WEEKLY_DAYS', 10, '10:00', '11:00'
  );
  BEGIN
    INSERT INTO recurring_schedule_versions (
      id, schedule_id, organization_id, class_group_id, timezone_version_id,
      effective_from, effective_to, anchor_local_date, frequency, interval, pattern,
      weekday_mask, start_time, end_time
    ) VALUES (
      gen_random_uuid(), schedule_a, org_a, group_a, tz_a,
      '2030-01-15', '2030-02-15', '2030-01-01', 'WEEKLY', 2, 'WEEKLY_DAYS', 2, '09:00', '10:00'
    );
    RAISE EXCEPTION 'Expected overlapping schedule version rejection';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO recurring_schedule_versions (
      id, schedule_id, organization_id, class_group_id, timezone_version_id,
      effective_from, effective_to, anchor_local_date, frequency, interval, pattern,
      weekday_mask, start_time, end_time
    ) VALUES (
      gen_random_uuid(), schedule_a, org_a, group_a, tz_a,
      '2030-03-01', '2030-02-01', '2030-01-01', 'WEEKLY', 2, 'WEEKLY_DAYS', 2, '09:00', '10:00'
    );
    RAISE EXCEPTION 'Expected reversed schedule version range rejection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Weekly interval/mask and monthly pattern checks reject invalid combinations.
  BEGIN
    INSERT INTO recurring_schedule_versions (
      id, schedule_id, organization_id, class_group_id, timezone_version_id,
      effective_from, anchor_local_date, frequency, interval, pattern, weekday_mask, start_time, end_time
    ) VALUES (
      gen_random_uuid(), schedule_b, org_b, group_b, tz_b,
      '2030-01-01', '2030-01-01', 'WEEKLY', 53, 'WEEKLY_DAYS', 128, '09:00', '10:00'
    );
    RAISE EXCEPTION 'Expected invalid weekly configuration rejection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO recurring_schedule_versions (
    id, schedule_id, organization_id, class_group_id, timezone_version_id,
    effective_from, anchor_local_date, frequency, interval, pattern,
    ordinal, weekday, start_time, end_time
  ) VALUES (
    gen_random_uuid(), schedule_b, org_b, group_b, tz_b,
    '2030-01-01', '2030-01-01', 'MONTHLY', 3, 'MONTHLY_NTH_WEEKDAY', 2, 6, '09:00', '10:00'
  );
  BEGIN
    INSERT INTO recurring_schedule_versions (
      id, schedule_id, organization_id, class_group_id, timezone_version_id,
      effective_from, anchor_local_date, frequency, interval, pattern,
      day_of_month, start_time, end_time
    ) VALUES (
      gen_random_uuid(), schedule_b, org_b, group_b, tz_b,
      '2030-04-01', '2030-01-01', 'MONTHLY', 1, 'MONTHLY_DAY_OF_MONTH', 32, '09:00', '10:00'
    );
    RAISE EXCEPTION 'Expected invalid monthly day rejection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Tenant and group ownership is checked for versions, assignments, and pauses.
  BEGIN
    INSERT INTO recurring_schedule_versions (
      id, schedule_id, organization_id, class_group_id, timezone_version_id,
      effective_from, anchor_local_date, frequency, interval, pattern, weekday_mask, start_time, end_time
    ) VALUES (
      gen_random_uuid(), schedule_a, org_b, group_b, tz_b,
      '2030-04-01', '2030-04-01', 'WEEKLY', 1, 'WEEKLY_DAYS', 2, '09:00', '10:00'
    );
    RAISE EXCEPTION 'Expected cross-organization schedule FK rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO class_group_instructor_assignments (id, organization_id, class_group_id, instructor_id, effective_from)
    VALUES (gen_random_uuid(), org_a, group_a, instructor_b, '2030-04-01');
    RAISE EXCEPTION 'Expected cross-organization instructor FK rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO recurring_schedule_pauses (id, organization_id, schedule_id, class_group_id, starts_on, ends_before)
    VALUES (gen_random_uuid(), org_a, schedule_a, group_b, '2030-04-01', '2030-04-10');
    RAISE EXCEPTION 'Expected cross-group pause FK rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  -- Effective assignment periods and pause periods reject overlap, permit adjacency.
  INSERT INTO class_group_instructor_assignments (id, organization_id, class_group_id, instructor_id, effective_from, effective_to)
  VALUES (gen_random_uuid(), org_a, group_a, instructor_a, '2030-02-01', '2030-03-01');
  BEGIN
    INSERT INTO class_group_instructor_assignments (id, organization_id, class_group_id, instructor_id, effective_from, effective_to)
    VALUES (gen_random_uuid(), org_a, group_a, instructor_a, '2030-02-15', '2030-03-15');
    RAISE EXCEPTION 'Expected overlapping assignment rejection';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  INSERT INTO recurring_schedule_pauses (id, organization_id, schedule_id, class_group_id, starts_on, ends_before)
  VALUES (gen_random_uuid(), org_a, schedule_a, group_a, '2030-01-01', '2030-01-10'),
         (gen_random_uuid(), org_a, schedule_a, group_a, '2030-01-10', '2030-01-20');
  BEGIN
    INSERT INTO recurring_schedule_pauses (id, organization_id, schedule_id, class_group_id, starts_on, ends_before)
    VALUES (gen_random_uuid(), org_a, schedule_a, group_a, '2030-01-05', '2030-01-15');
    RAISE EXCEPTION 'Expected overlapping pause rejection';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO recurring_schedule_pauses (id, organization_id, schedule_id, class_group_id, starts_on, ends_before)
    VALUES (gen_random_uuid(), org_a, schedule_a, group_a, '2030-02-01', '2030-02-01');
    RAISE EXCEPTION 'Expected empty pause range rejection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- A one-time session accepts both nullable recurrence references; a recurring
  -- session requires a matching version and schedule. Unique schedule/date holds.
  INSERT INTO class_sessions (
    id, organization_id, class_group_id, instructor_id, session_date,
    start_time, end_time, time_zone, starts_at, ends_at, updated_at, origin
  ) VALUES (
    session_a, org_a, group_a, instructor_a, '2030-01-15',
    '09:00', '10:00', 'America/Los_Angeles', '2030-01-15T17:00:00Z', '2030-01-15T18:00:00Z', now(), 'MANUAL_ONE_TIME'
  );
  INSERT INTO class_sessions (
    id, organization_id, class_group_id, instructor_id, recurring_schedule_id,
    recurring_schedule_version_id, instructor_assignment_id, session_date,
    start_time, end_time, time_zone, starts_at, ends_at, updated_at, origin
  ) VALUES (
    gen_random_uuid(), org_a, group_a, instructor_a, schedule_a, version_a, assignment_a, '2030-01-08',
    '09:00', '10:00', 'America/Los_Angeles', '2030-01-08T17:00:00Z', '2030-01-08T18:00:00Z', now(), 'GENERATED'
  );
  BEGIN
    INSERT INTO class_sessions (
      id, organization_id, class_group_id, instructor_id, recurring_schedule_id, session_date,
      start_time, end_time, time_zone, starts_at, ends_at, updated_at, origin
    ) VALUES (
      gen_random_uuid(), org_a, group_a, instructor_a, schedule_a, '2030-01-22',
      '09:00', '10:00', 'America/Los_Angeles', '2030-01-22T17:00:00Z', '2030-01-22T18:00:00Z', now(), 'GENERATED'
    );
    RAISE EXCEPTION 'Expected null schedule/version pair rejection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO class_sessions (
      id, organization_id, class_group_id, instructor_id, recurring_schedule_id,
      recurring_schedule_version_id, session_date, start_time, end_time, time_zone,
      starts_at, ends_at, updated_at, origin
    ) VALUES (
      gen_random_uuid(), org_b, group_b, instructor_b, schedule_a, version_a, '2030-01-22',
      '09:00', '10:00', 'America/Los_Angeles', '2030-01-22T17:00:00Z', '2030-01-22T18:00:00Z', now(), 'GENERATED'
    );
    RAISE EXCEPTION 'Expected cross-tenant session/version FK rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO class_sessions (
      id, organization_id, class_group_id, instructor_id, recurring_schedule_id,
      recurring_schedule_version_id, session_date, start_time, end_time, time_zone,
      starts_at, ends_at, updated_at, origin
    ) VALUES (
      gen_random_uuid(), org_a, group_a, instructor_a, schedule_a, version_a, '2030-01-08',
      '09:00', '10:00', 'America/Los_Angeles', '2030-01-08T17:00:00Z', '2030-01-08T18:00:00Z', now(), 'GENERATED'
    );
    RAISE EXCEPTION 'Expected unique schedule/date rejection';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;

ROLLBACK;
