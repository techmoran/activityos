BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE organization_make_up_policy_versions ADD COLUMN cancelled_at timestamptz;
ALTER TABLE class_group_make_up_policy_versions ADD COLUMN cancelled_at timestamptz;
ALTER TABLE organization_make_up_policy_versions DROP CONSTRAINT absence_policy_dates_check;
ALTER TABLE organization_make_up_policy_versions ADD CONSTRAINT absence_policy_dates_check CHECK(version>0 AND ((cancelled_at IS NULL AND (effective_to IS NULL OR effective_to>effective_from)) OR (cancelled_at IS NOT NULL AND effective_to IS NOT NULL AND effective_to=effective_from AND cancelled_at<effective_from)));
ALTER TABLE class_group_make_up_policy_versions DROP CONSTRAINT group_policy_dates_check;
ALTER TABLE class_group_make_up_policy_versions ADD CONSTRAINT group_policy_dates_check CHECK(version>0 AND ((cancelled_at IS NULL AND (effective_to IS NULL OR effective_to>effective_from)) OR (cancelled_at IS NOT NULL AND effective_to IS NOT NULL AND effective_to=effective_from AND cancelled_at<effective_from)));
-- Empty [from,from) ranges make cancellation invisible to every existing temporal resolver.
-- Immutable administrator evidence authorizes exact row changes only in its own transaction.
CREATE FUNCTION scheduled_policy_audit_matches(tab text, old_row jsonb, new_row jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM admin_configuration_events e, jsonb_array_elements(e.evidence->'changes') ch
 WHERE e.organization_id=(old_row->>'organization_id')::uuid AND e.operation IN ('UNIFIED_POLICY_EDIT','UNIFIED_POLICY_CANCEL')
 AND e.xmin::text=pg_current_xact_id()::text AND e.evidence->>'transactionId'=txid_current()::text
 AND ch->>'table'=tab AND ch->'before'=old_row AND ch->'after'=new_row)
$$;
CREATE FUNCTION scheduled_policy_unused(org uuid, policy uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM absence_requests WHERE organization_id=org AND (policy_version_id=policy OR class_group_policy_version_id=policy))
 AND NOT EXISTS(SELECT FROM make_up_credits WHERE organization_id=org AND (policy_version_id=policy OR class_group_policy_version_id=policy))
 AND NOT EXISTS(SELECT FROM legacy_credit_policy_approvals WHERE organization_id=org AND policy_version_id=policy)
$$;
-- Preserve the old closure guard for all unaudited writes. Audited edits may only
-- change future unused versions, or the future end boundary of their predecessor.
-- Existing immutable trigger functions delegate the narrow audited exception.
CREATE OR REPLACE FUNCTION protect_absence_policy_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Policy history cannot be deleted' USING ERRCODE='55000'; END IF;
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF scheduled_policy_audit_matches(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW; END IF;
 IF (to_jsonb(NEW)-'effective_to') IS DISTINCT FROM (to_jsonb(OLD)-'effective_to') OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL OR EXISTS(SELECT FROM absence_requests WHERE policy_version_id=OLD.id AND recorded_at>=NEW.effective_to) THEN RAISE EXCEPTION 'Policy history is immutable; create a new version for an effective policy' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION protect_group_policy_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Policy history cannot be deleted' USING ERRCODE='55000'; END IF;
 PERFORM id FROM organizations WHERE id=NEW.organization_id FOR UPDATE;
 IF scheduled_policy_audit_matches(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW; END IF;
 IF (to_jsonb(NEW)-'effective_to') IS DISTINCT FROM (to_jsonb(OLD)-'effective_to') OR OLD.effective_to IS NOT NULL OR NEW.effective_to IS NULL OR EXISTS(SELECT FROM absence_requests WHERE class_group_policy_version_id=OLD.id AND recorded_at>=NEW.effective_to) THEN RAISE EXCEPTION 'Policy history is immutable; create a new version for an effective policy' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $$;
-- Validation runs independently; no audit event can authorize historical edits.
CREATE FUNCTION validate_scheduled_policy_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t timestamptz:=clock_timestamp(); a jsonb:=to_jsonb(OLD); b jsonb:=to_jsonb(NEW);
BEGIN
 IF NOT scheduled_policy_audit_matches(TG_TABLE_NAME,a,b) THEN RETURN NEW; END IF;
 IF OLD.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Cancelled policy is immutable' USING ERRCODE='23514'; END IF;
 IF OLD.effective_from>t AND NEW.effective_from>t AND scheduled_policy_unused(OLD.organization_id,OLD.id)
 AND (a-ARRAY['effective_from','effective_to','cancelled_at','minimum_notice_hours','eligible_absence_statuses','credits_enabled','credit_quantity','credit_lifetime_days'])=(b-ARRAY['effective_from','effective_to','cancelled_at','minimum_notice_hours','eligible_absence_statuses','credits_enabled','credit_quantity','credit_lifetime_days']) THEN RETURN NEW; END IF;
 IF OLD.effective_to>t AND (NEW.effective_to IS NULL OR NEW.effective_to>t) AND (a-'effective_to')=(b-'effective_to')
 AND NOT EXISTS(SELECT FROM absence_requests WHERE organization_id=OLD.organization_id AND (policy_version_id=OLD.id OR class_group_policy_version_id=OLD.id) AND NEW.effective_to IS NOT NULL AND recorded_at>=NEW.effective_to) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Only unused scheduled policies and future timeline boundaries may be corrected' USING ERRCODE='23514';
END $$;
CREATE TRIGGER validate_scheduled_policy_change BEFORE UPDATE ON organization_make_up_policy_versions FOR EACH ROW EXECUTE FUNCTION validate_scheduled_policy_change();
CREATE TRIGGER validate_scheduled_policy_change BEFORE UPDATE ON class_group_make_up_policy_versions FOR EACH ROW EXECUTE FUNCTION validate_scheduled_policy_change();
CREATE FUNCTION protect_scheduled_notice_rule() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; start_at timestamptz;
BEGIN
 IF TG_OP='UPDATE' AND scheduled_policy_audit_matches(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW)) THEN
  pid:=COALESCE(OLD.policy_version_id,OLD.class_group_policy_version_id);
  SELECT effective_from INTO start_at FROM organization_make_up_policy_versions WHERE id=pid AND cancelled_at IS NULL UNION ALL SELECT effective_from FROM class_group_make_up_policy_versions WHERE id=pid AND cancelled_at IS NULL;
  IF start_at>clock_timestamp() AND scheduled_policy_unused(OLD.organization_id,pid) AND (to_jsonb(OLD)-ARRAY['minimum_notice_hours','enabled','advance_allowed','same_instructor','level_mode','cancellation_notice_hours'])=(to_jsonb(NEW)-ARRAY['minimum_notice_hours','enabled','advance_allowed','same_instructor','level_mode','cancellation_notice_hours']) THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Recorded notice rules are immutable; only unused scheduled rules can be corrected' USING ERRCODE='55000';
END $$;
DROP TRIGGER immutable_history ON make_up_policy_rules;
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON make_up_policy_rules FOR EACH ROW EXECUTE FUNCTION protect_scheduled_notice_rule();
COMMIT;
