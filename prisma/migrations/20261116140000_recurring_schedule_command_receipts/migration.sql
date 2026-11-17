BEGIN;
CREATE TABLE public.recurring_schedule_creation_commands (
 id UUID PRIMARY KEY, organization_id UUID NOT NULL, operation_type VARCHAR(40) NOT NULL DEFAULT 'CREATE_RECURRING_SCHEDULE',
 idempotency_key UUID NOT NULL, fingerprint_version INTEGER NOT NULL DEFAULT 1,
 request_fingerprint VARCHAR(64) NOT NULL, normalized_request JSONB NOT NULL,
 state VARCHAR(16) NOT NULL DEFAULT 'SUCCEEDED', class_group_id UUID NOT NULL, schedule_id UUID NOT NULL, initial_version_id UUID NOT NULL,
 result_payload JSONB NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT recurring_command_operation_check CHECK(operation_type='CREATE_RECURRING_SCHEDULE'),
 CONSTRAINT recurring_command_state_check CHECK(state='SUCCEEDED'),
 CONSTRAINT recurring_command_fingerprint_check CHECK(fingerprint_version=1 AND request_fingerprint ~ '^[0-9a-f]{64}$'),
 CONSTRAINT recurring_command_json_check CHECK(jsonb_typeof(normalized_request)='object' AND jsonb_typeof(result_payload)='object'),
 CONSTRAINT recurring_command_organization_fkey FOREIGN KEY(organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT,
 CONSTRAINT recurring_command_schedule_fkey FOREIGN KEY(schedule_id,organization_id,class_group_id) REFERENCES public.recurring_schedules(id,organization_id,class_group_id) ON DELETE RESTRICT,
 CONSTRAINT recurring_command_version_fkey FOREIGN KEY(initial_version_id,schedule_id,organization_id,class_group_id) REFERENCES public.recurring_schedule_versions(id,schedule_id,organization_id,class_group_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX recurring_creation_command_key ON public.recurring_schedule_creation_commands(organization_id,operation_type,idempotency_key);
CREATE INDEX recurring_creation_command_history_idx ON public.recurring_schedule_creation_commands(organization_id,created_at,id);
CREATE FUNCTION public.protect_recurring_creation_command() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Successful recurring creation receipts are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER recurring_creation_command_immutable BEFORE UPDATE OR DELETE ON public.recurring_schedule_creation_commands FOR EACH ROW EXECUTE FUNCTION public.protect_recurring_creation_command();
CREATE TRIGGER recurring_creation_command_no_truncate BEFORE TRUNCATE ON public.recurring_schedule_creation_commands FOR EACH STATEMENT EXECUTE FUNCTION public.protect_recurring_creation_command();
COMMIT;
