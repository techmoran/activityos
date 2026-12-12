-- Preserve current invitation delivery; provide an organization-scoped pause switch.
ALTER TABLE organizations ADD COLUMN guardian_invitation_emails_enabled boolean NOT NULL DEFAULT true;
