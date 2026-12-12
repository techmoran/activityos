BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE staff_instructor_accounts(
 organization_id uuid NOT NULL REFERENCES organizations(id),account_id uuid NOT NULL REFERENCES user_accounts(id),instructor_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(organization_id,account_id),UNIQUE(organization_id,instructor_id),
 FOREIGN KEY(instructor_id,organization_id) REFERENCES instructors(id,organization_id),
 FOREIGN KEY(organization_id,account_id) REFERENCES organization_memberships(organization_id,account_id)
);
CREATE TABLE staff_invitations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),email text NOT NULL CHECK(email=lower(btrim(email))),
 role text NOT NULL CHECK(role IN('ADMINISTRATOR','INSTRUCTOR')),instructor_id uuid,created_by uuid NOT NULL REFERENCES user_accounts(id),command_key uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,revoked_at timestamptz,accepted_at timestamptz,accepted_by uuid REFERENCES user_accounts(id),
 first_attempt_at timestamptz,attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),lease_until timestamptz,sent_at timestamptz,failed_at timestamptz,last_error text,provider_message_id text,
 FOREIGN KEY(instructor_id,organization_id) REFERENCES instructors(id,organization_id),UNIQUE(organization_id,command_key),
 CHECK((role='INSTRUCTOR' AND instructor_id IS NOT NULL)OR(role='ADMINISTRATOR' AND instructor_id IS NULL)),CHECK((accepted_at IS NULL)=(accepted_by IS NULL))
);
CREATE UNIQUE INDEX staff_invitation_active_email ON staff_invitations(organization_id,email) WHERE revoked_at IS NULL AND accepted_at IS NULL;
CREATE INDEX staff_invitation_org_created ON staff_invitations(organization_id,created_at);
CREATE FUNCTION protect_staff_invitation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Staff invitation history is retained' USING ERRCODE='55000';END IF;
 IF (NEW.id,NEW.organization_id,NEW.email,NEW.role,NEW.instructor_id,NEW.created_by,NEW.command_key,NEW.created_at,NEW.expires_at) IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.email,OLD.role,OLD.instructor_id,OLD.created_by,OLD.command_key,OLD.created_at,OLD.expires_at) THEN RAISE EXCEPTION 'Staff invitation identity is immutable' USING ERRCODE='55000';END IF;
 IF OLD.accepted_at IS NOT NULL AND (NEW.accepted_at,NEW.accepted_by) IS DISTINCT FROM (OLD.accepted_at,OLD.accepted_by) THEN RAISE EXCEPTION 'Accepted staff invitation evidence is immutable' USING ERRCODE='55000';END IF;RETURN NEW;
END $$;
CREATE TRIGGER staff_invitation_immutable BEFORE UPDATE OR DELETE ON staff_invitations FOR EACH ROW EXECUTE FUNCTION protect_staff_invitation();
CREATE TRIGGER staff_invitation_no_truncate BEFORE TRUNCATE ON staff_invitations FOR EACH STATEMENT EXECUTE FUNCTION protect_staff_invitation();
CREATE TABLE organization_setup_reviews(
 organization_id uuid NOT NULL REFERENCES organizations(id),step text NOT NULL CHECK(step IN('PROFILE','TEAM','CLASSES','STUDENTS','POLICY','NOTIFICATIONS','COMPLETE')),
 fingerprint text NOT NULL,evidence jsonb NOT NULL,reviewed_by uuid NOT NULL REFERENCES user_accounts(id),reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(organization_id,step)
);
COMMIT;
