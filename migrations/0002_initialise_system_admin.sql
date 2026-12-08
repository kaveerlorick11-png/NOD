-- ============================================================================
-- Nicholas O'Dwyer Information Management Application
-- Cloudflare D1 (SQLite) Migration 0002: Default Organisation & System Admin
-- Database: information-management-db (Binding: DB)
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Seed / reconcile default organisation (org_nod)
INSERT INTO organisations (id, name, slug, primary_domain)
VALUES ('org_nod', 'Nicholas O''Dwyer Ltd', 'nod', 'nodwyer.com')
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  slug = excluded.slug,
  primary_domain = excluded.primary_domain,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- 2. Initialise verified application owner as System Administrator
--    Password hash/salt remain NULL so the owner claims their password securely
--    on first sign-in or authenticates directly via Cloudflare Access SSO.
INSERT INTO users (
  id,
  uid,
  org_id,
  email,
  name,
  role,
  enterprise_role,
  team,
  permissions_json,
  email_verified,
  enabled,
  auth_provider
)
VALUES (
  'kaveerlorick11_gmail_com',
  'usr_416de0efa6fa225a2f483dab',
  'org_nod',
  'kaveerlorick11@gmail.com',
  'Kaveer Lorick',
  'Administrator',
  'System Administrator',
  'Information Management',
  '{"canCreateProject":true,"canAddDeliverables":true,"canEditDeliverables":true,"canDeleteDeliverables":true,"canImportExport":true,"canManageSettings":true}',
  1,
  1,
  'cloudflare-access'
)
ON CONFLICT(email) DO UPDATE SET
  org_id = 'org_nod',
  name = CASE
    WHEN users.name IN ('', 'Workspace Administrator') THEN 'Kaveer Lorick'
    ELSE users.name
  END,
  role = 'Administrator',
  enterprise_role = 'System Administrator',
  team = CASE
    WHEN users.team = '' THEN 'Information Management'
    ELSE users.team
  END,
  permissions_json = '{"canCreateProject":true,"canAddDeliverables":true,"canEditDeliverables":true,"canDeleteDeliverables":true,"canImportExport":true,"canManageSettings":true}',
  email_verified = 1,
  enabled = 1,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- 3. Ensure default workspace settings row exists for org_nod
INSERT OR IGNORE INTO app_settings (
  id,
  org_id,
  server_label,
  environment,
  realtime_sync_enabled,
  presence_heartbeat_seconds,
  enforce_unique_doc_numbers,
  audit_trail_enabled,
  auto_backup_policy_enabled,
  default_backup_format,
  require_revision_on_shared,
  webhook_url,
  active_cloud_server_id,
  custom_cloud_servers_json,
  updated_by_uid
)
VALUES (
  'default',
  'org_nod',
  'NOD Cloudflare Workers Cluster',
  'production',
  1,
  60,
  1,
  1,
  1,
  'json',
  1,
  '',
  'cf-workers-primary',
  '[]',
  'usr_416de0efa6fa225a2f483dab'
);
