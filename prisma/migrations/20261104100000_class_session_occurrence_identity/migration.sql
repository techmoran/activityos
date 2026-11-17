BEGIN;

ALTER TABLE public.class_sessions
  ADD COLUMN source_occurrence_date DATE;

CREATE TEMPORARY TABLE _occurrence_identity_backfill_candidates
  (session_id UUID NOT NULL, schedule_id UUID NOT NULL, source_date DATE NOT NULL)
  ON COMMIT DROP;

INSERT INTO _occurrence_identity_backfill_candidates (session_id, schedule_id, source_date)
VALUES
  ('190306a1-0927-4abf-8574-8c352ce2d35d', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-12-19'),
  ('38eb6f04-c484-4666-b002-0853e7bbad49', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-12-23'),
  ('3a18a0c2-fd3d-4347-a5cf-4d858c4dd167', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-12-26'),
  ('462c23c5-49c9-4c13-b71f-1b6fd0a0e367', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-11-09'),
  ('530917b5-c86a-4a8b-a514-2be51e734dbf', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-12-02'),
  ('53a74dcc-009f-4b07-b299-f35660d1fb0d', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-11-02'),
  ('582abc92-9673-4a45-a1b8-ae81477b5bdf', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-12-09'),
  ('5b29317b-14e0-42a4-b535-133343483c7b', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-11-25'),
  ('73882480-103b-4aab-851c-1413a2dd93ff', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-12-16'),
  ('796caef1-0749-4bdd-99b2-dbaaa79b3f85', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-12-12'),
  ('7d142ed1-0379-406c-9b6e-f12601228c96', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-11-21'),
  ('826009d6-a258-4af3-95db-a99ea5b16b79', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-11-14'),
  ('85554642-b67e-4c73-aac4-f6ef1d3e976f', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-11-30'),
  ('96c95732-5a47-4be3-b24d-273ebe1d3ea0', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-11-16'),
  ('ac137aaa-56e9-4096-9823-8dd7fd5e4b2e', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-11-04'),
  ('b710b7e8-50d5-41b4-b999-aa2b4b434c08', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-12-21'),
  ('b862a067-01e2-44fa-84df-656f6bf3e80b', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-11-23'),
  ('ba996de2-083d-46a1-855d-1f62077017d1', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-12-05'),
  ('bb03871d-4d90-444f-bd4e-4c2401ab520d', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-12-07'),
  ('c3bc23c1-b0a8-4773-b78e-0e90ea49fc19', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-11-11'),
  ('c9b1865e-ba09-4f0f-b876-10529c05f4b9', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-11-07'),
  ('f73943a3-0917-433f-99f5-094c83ff37fc', '8c05165e-cbd7-417e-b2c7-72d08ce33cff', '2026-11-18'),
  ('f750438d-4dfd-4564-a58d-11d3e1a426e9', '30adc58b-b15b-4a71-ae1e-2462f8280210', '2026-12-14'),
  ('f881ff11-1157-4fde-8ead-6bc37ee56661', '9d137559-bbcd-424d-a5c5-1f05f15ed30f', '2026-11-28');

DO $$
DECLARE
  candidate_count INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.class_sessions
    WHERE organization_id = 'e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid
  ) THEN
    SELECT count(*) INTO candidate_count FROM _occurrence_identity_backfill_candidates;
    IF candidate_count <> 24 THEN
      RAISE EXCEPTION 'Occurrence identity backfill expected 24 candidates, found %', candidate_count;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM _occurrence_identity_backfill_candidates
      GROUP BY schedule_id, source_date
      HAVING count(*) > 1
    ) THEN
      RAISE EXCEPTION 'Occurrence identity backfill candidate keys are not unique';
    END IF;

    IF EXISTS (SELECT 1 FROM public.class_sessions WHERE source_occurrence_date IS NOT NULL) THEN
      RAISE EXCEPTION 'Occurrence identity backfill found a pre-existing populated source occurrence date';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM _occurrence_identity_backfill_candidates c
      WHERE NOT EXISTS (
        SELECT 1
        FROM public.class_sessions s
        WHERE s.id = c.session_id
          AND s.organization_id = 'e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid
          AND s.recurring_schedule_id = c.schedule_id
          AND s.session_date = c.source_date
          AND s.origin = 'LEGACY_UNCLASSIFIED'
      )
    ) THEN
      RAISE EXCEPTION 'Occurrence identity backfill candidate session, organization, schedule, date or origin mismatch';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM _occurrence_identity_backfill_candidates c
      WHERE (
        SELECT count(*)
        FROM public.class_session_history h
        WHERE h.organization_id = 'e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid
          AND h.class_session_id = c.session_id
          AND h.change_type = 'CREATED'
      ) <> 1
      OR (
        SELECT count(*)
        FROM public.class_session_history h
        WHERE h.organization_id = 'e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid
          AND h.class_session_id = c.session_id
          AND h.change_type = 'CREATED'
          AND h.new_values ->> 'recurringScheduleId' = c.schedule_id::text
          AND h.new_values ->> 'sessionDate' = to_char(c.source_date, 'YYYY-MM-DD')
      ) <> 1
    ) THEN
      RAISE EXCEPTION 'Occurrence identity backfill requires exactly one CREATED history row with matching schedule and date for every candidate';
    END IF;
  END IF;
END $$;

DO $$
DECLARE
  updated_count INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.class_sessions
    WHERE organization_id = 'e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid
  ) THEN
    UPDATE public.class_sessions s
    SET source_occurrence_date = c.source_date
    FROM _occurrence_identity_backfill_candidates c
    WHERE s.id = c.session_id
      AND s.organization_id = 'e0fbc43b-b467-4927-9b94-eaf4f8150195'::uuid
      AND s.recurring_schedule_id = c.schedule_id
      AND s.session_date = c.source_date
      AND s.origin = 'LEGACY_UNCLASSIFIED';

    GET DIAGNOSTICS updated_count = ROW_COUNT;
    IF updated_count <> 24 THEN
      RAISE EXCEPTION 'Occurrence identity backfill updated % rows; expected exactly 24', updated_count;
    END IF;
  END IF;
END $$;

CREATE UNIQUE INDEX class_sessions_occurrence_identity_key
  ON public.class_sessions (organization_id, recurring_schedule_id, source_occurrence_date)
  WHERE recurring_schedule_id IS NOT NULL
    AND source_occurrence_date IS NOT NULL;

COMMIT;
