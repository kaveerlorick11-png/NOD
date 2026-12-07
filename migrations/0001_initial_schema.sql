-- ============================================================================
-- Nicholas O'Dwyer Information Management Application
-- Cloudflare D1 (SQLite) Relational Schema Migration 0001
-- Database: information-management-db (Binding: DB)
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Organisations
CREATE TABLE IF NOT EXISTS organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  primary_domain TEXT NOT NULL DEFAULT 'nodwyer.com',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. Users & Application Permissions
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  org_id TEXT NOT NULL DEFAULT 'org_nod' REFERENCES organisations(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Administrator', 'Project Manager', 'Contributor', 'Viewer')),
  enterprise_role TEXT NOT NULL DEFAULT 'Task Team Member' CHECK (
    enterprise_role IN (
      'System Administrator',
      'Organisation Administrator',
      'Project Administrator',
      'Information Manager',
      'Task Team Member',
      'Reviewer',
      'Read-only User'
    )
  ),
  team TEXT NOT NULL DEFAULT '',
  permissions_json TEXT NOT NULL,
  password_hash TEXT,
  password_salt TEXT,
  email_verified INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  auth_provider TEXT NOT NULL DEFAULT 'cloudflare-access',
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_org_role ON users(org_id, role);

-- 3. User Preferences
CREATE TABLE IF NOT EXISTS user_preferences (
  user_uid TEXT PRIMARY KEY,
  active_environment TEXT NOT NULL DEFAULT 'production' CHECK (active_environment IN ('production', 'testing')),
  active_project_id TEXT,
  favorite_project_ids_json TEXT NOT NULL DEFAULT '[]',
  recent_project_ids_json TEXT NOT NULL DEFAULT '[]',
  backup_settings_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 4. Workspace Backup Snapshots
CREATE TABLE IF NOT EXISTS backup_snapshots (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  label TEXT NOT NULL,
  project_count INTEGER NOT NULL DEFAULT 0,
  deliverable_count INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  r2_key TEXT,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_backup_snapshots_user ON backup_snapshots(user_uid, created_at DESC);

-- 5. Projects
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'org_nod' REFERENCES organisations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'testing')),
  client_name TEXT NOT NULL DEFAULT '',
  information_manager TEXT NOT NULL DEFAULT '',
  standard TEXT NOT NULL DEFAULT 'ISO 19650-2:2018 (National Annex)',
  owner_uid TEXT NOT NULL,
  project_wise_json TEXT NOT NULL DEFAULT '{}',
  deliverable_count INTEGER NOT NULL DEFAULT 0,
  issued_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_projects_env_code ON projects(environment, code);
CREATE INDEX IF NOT EXISTS idx_projects_org ON projects(org_id);

-- 6. Project Member Access & Role Overrides
CREATE TABLE IF NOT EXISTS project_members (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  user_id TEXT,
  role TEXT NOT NULL DEFAULT 'Contributor' CHECK (role IN ('Administrator', 'Project Manager', 'Contributor', 'Viewer')),
  enterprise_role TEXT NOT NULL DEFAULT 'Task Team Member',
  enabled INTEGER NOT NULL DEFAULT 1,
  is_project_manager INTEGER NOT NULL DEFAULT 0,
  permissions_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(project_id, user_email)
);
CREATE INDEX IF NOT EXISTS idx_project_members_project ON project_members(project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_email ON project_members(user_email);

-- 7. Information Delivery Plans (MIDP & TIDP Registry Headers)
CREATE TABLE IF NOT EXISTS information_delivery_plans (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  plan_type TEXT NOT NULL CHECK (plan_type IN ('MIDP', 'TIDP')),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  task_team TEXT NOT NULL DEFAULT '',
  revision TEXT NOT NULL DEFAULT 'P01',
  status TEXT NOT NULL DEFAULT 'Active',
  owner_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_idp_project ON information_delivery_plans(project_id, plan_type);

-- 8. Deliverables
CREATE TABLE IF NOT EXISTS deliverables (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES information_delivery_plans(id) ON DELETE SET NULL,
  owner_uid TEXT NOT NULL,
  package_item_no TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'DR',
  document_number TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Not Started',
  workstage TEXT NOT NULL DEFAULT '',
  package TEXT NOT NULL DEFAULT '',
  package_sequence TEXT NOT NULL DEFAULT '',
  programme_reference TEXT NOT NULL DEFAULT '',
  date_issued TEXT NOT NULL DEFAULT '',
  revision_issued TEXT NOT NULL DEFAULT '',
  cde_document_revision TEXT NOT NULL DEFAULT '',
  cde_document_url TEXT NOT NULL DEFAULT '',
  exchange_formats TEXT NOT NULL DEFAULT '',
  project_code TEXT NOT NULL DEFAULT '',
  phase TEXT NOT NULL DEFAULT '',
  element TEXT NOT NULL DEFAULT '',
  spatial TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT '',
  information_type TEXT NOT NULL DEFAULT '',
  originator TEXT NOT NULL DEFAULT '',
  project_role TEXT NOT NULL DEFAULT '',
  number_code TEXT NOT NULL DEFAULT '',
  purpose_code TEXT NOT NULL DEFAULT '',
  acceptance_code TEXT NOT NULL DEFAULT '',
  revision TEXT NOT NULL DEFAULT '',
  reference_model TEXT NOT NULL DEFAULT '',
  attachment_url TEXT NOT NULL DEFAULT '',
  attachment_path TEXT NOT NULL DEFAULT '',
  attachment_name TEXT NOT NULL DEFAULT '',
  attachment_type TEXT NOT NULL DEFAULT '',
  attachment_size INTEGER,
  attachment_uploaded_at TEXT NOT NULL DEFAULT '',
  task_team TEXT NOT NULL DEFAULT '',
  planned_issue TEXT NOT NULL DEFAULT '',
  sequence INTEGER NOT NULL DEFAULT 0,
  task_sequence INTEGER NOT NULL DEFAULT 0,
  project_wise_id TEXT NOT NULL DEFAULT '',
  cde_verification_status TEXT NOT NULL DEFAULT '',
  cde_last_synced_at TEXT NOT NULL DEFAULT '',
  updated_by_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_deliverables_project_seq ON deliverables(project_id, sequence, created_at);
CREATE INDEX IF NOT EXISTS idx_deliverables_docno ON deliverables(project_id, document_number);
CREATE INDEX IF NOT EXISTS idx_deliverables_originator ON deliverables(project_id, originator);

-- 9. Information Container Naming Conventions
CREATE TABLE IF NOT EXISTS naming_conventions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  container_key TEXT NOT NULL CHECK (
    container_key IN ('project', 'phase', 'element', 'spatial', 'level', 'informationType', 'originator', 'projectRole', 'number')
  ),
  code_values_json TEXT NOT NULL DEFAULT '[]',
  format_template TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(project_id, container_key)
);
CREATE INDEX IF NOT EXISTS idx_naming_conventions_project ON naming_conventions(project_id);

-- 10. Revision & Status Reference Codes
CREATE TABLE IF NOT EXISTS reference_codes (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  code_category TEXT NOT NULL CHECK (code_category IN ('revision', 'status', 'purpose', 'acceptance', 'workstage')),
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_reference_codes_proj_cat ON reference_codes(project_id, code_category, sort_order);

-- 11. Responsibility Matrices
CREATE TABLE IF NOT EXISTS responsibility_matrix (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  deliverable_id TEXT REFERENCES deliverables(id) ON DELETE CASCADE,
  discipline TEXT NOT NULL DEFAULT '',
  originator TEXT NOT NULL DEFAULT '',
  task_team TEXT NOT NULL DEFAULT '',
  responsible_role TEXT NOT NULL DEFAULT '',
  raci_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_resp_matrix_project ON responsibility_matrix(project_id);

-- 12. Information Requirements (OIR/PIR/AIR/EIR)
CREATE TABLE IF NOT EXISTS information_requirements (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  req_type TEXT NOT NULL CHECK (req_type IN ('OIR', 'PIR', 'AIR', 'EIR')),
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_role TEXT NOT NULL DEFAULT '',
  milestone_id TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_info_req_project ON information_requirements(project_id, req_type);

-- 13. Project Milestones
CREATE TABLE IF NOT EXISTS project_milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  workstage TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Planned',
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_milestones_project ON project_milestones(project_id, due_date);

-- 14. BIM Execution Plans (BEP)
CREATE TABLE IF NOT EXISTS bim_execution_plans (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0',
  status TEXT NOT NULL DEFAULT 'Draft',
  eir_reference TEXT NOT NULL DEFAULT '',
  common_data_environment TEXT NOT NULL DEFAULT 'Bentley ProjectWise',
  standards_json TEXT NOT NULL DEFAULT '[]',
  sections_json TEXT NOT NULL DEFAULT '{}',
  author_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_bep_project ON bim_execution_plans(project_id);

-- 15. Risk Registers
CREATE TABLE IF NOT EXISTS risk_registers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  risk_code TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Information Delivery',
  likelihood TEXT NOT NULL DEFAULT 'Medium',
  impact TEXT NOT NULL DEFAULT 'Medium',
  mitigation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Open',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_risk_project ON risk_registers(project_id, status);

-- 16. Application & Workspace Settings
CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'org_nod' REFERENCES organisations(id) ON DELETE CASCADE,
  server_label TEXT NOT NULL DEFAULT 'NOD Cloudflare Workers Cluster',
  environment TEXT NOT NULL DEFAULT 'production',
  realtime_sync_enabled INTEGER NOT NULL DEFAULT 1,
  presence_heartbeat_seconds INTEGER NOT NULL DEFAULT 60,
  enforce_unique_doc_numbers INTEGER NOT NULL DEFAULT 1,
  audit_trail_enabled INTEGER NOT NULL DEFAULT 1,
  auto_backup_policy_enabled INTEGER NOT NULL DEFAULT 1,
  default_backup_format TEXT NOT NULL DEFAULT 'json',
  require_revision_on_shared INTEGER NOT NULL DEFAULT 1,
  webhook_url TEXT NOT NULL DEFAULT '',
  active_cloud_server_id TEXT NOT NULL DEFAULT 'cf-workers-primary',
  custom_cloud_servers_json TEXT NOT NULL DEFAULT '[]',
  updated_by_uid TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 17. Real-Time Project Presence
CREATE TABLE IF NOT EXISTS project_presence (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_uid TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  active_tab TEXT NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_uid)
);
CREATE INDEX IF NOT EXISTS idx_presence_project_ts ON project_presence(project_id, updated_at_ms);

-- 18. External System Integrations & Encrypted Secret Vault
CREATE TABLE IF NOT EXISTS external_integrations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (
    provider IN ('projectwise', 'sharepoint', 'teams', 'acc', 'powerbi', 'gemini')
  ),
  enabled INTEGER NOT NULL DEFAULT 0,
  auth_method TEXT NOT NULL DEFAULT 'oauth2',
  config_json TEXT NOT NULL DEFAULT '{}',
  secret_ref TEXT NOT NULL DEFAULT '',
  has_saved_credentials INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'configuration_required',
  last_sync_at TEXT NOT NULL DEFAULT '',
  next_sync_at TEXT NOT NULL DEFAULT '',
  last_tested_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  updated_by_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(project_id, provider)
);

CREATE TABLE IF NOT EXISTS integration_secrets_vault (
  secret_key TEXT PRIMARY KEY,
  encrypted_payload TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 19. ProjectWise CDE Tables (Retaining full fidelity with Firestore CDE module)
CREATE TABLE IF NOT EXISTS cde_configs (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  server_url TEXT NOT NULL DEFAULT '',
  auth_method TEXT NOT NULL DEFAULT 'basic',
  username_hint TEXT NOT NULL DEFAULT '',
  repository_id TEXT NOT NULL DEFAULT '',
  class_display_label TEXT NOT NULL DEFAULT 'Document',
  environment_name TEXT NOT NULL DEFAULT '',
  root_folder TEXT NOT NULL DEFAULT '',
  root_folder_guid TEXT NOT NULL DEFAULT '',
  sync_frequency TEXT NOT NULL DEFAULT 'manual',
  allow_write_back INTEGER NOT NULL DEFAULT 0,
  allow_template_creation INTEGER NOT NULL DEFAULT 0,
  has_saved_credentials INTEGER NOT NULL DEFAULT 0,
  credential_storage_mode TEXT NOT NULL DEFAULT 'none',
  secret_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'configuration_required',
  wsg_version TEXT NOT NULL DEFAULT '',
  last_sync_at TEXT NOT NULL DEFAULT '',
  next_sync_at TEXT NOT NULL DEFAULT '',
  last_tested_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  updated_by_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS pw_documents (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  document_guid TEXT NOT NULL,
  instance_id TEXT NOT NULL DEFAULT '',
  document_number TEXT NOT NULL DEFAULT '',
  document_name TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  revision TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  suitability_status TEXT NOT NULL DEFAULT '',
  workflow_state TEXT NOT NULL DEFAULT '',
  document_type TEXT NOT NULL DEFAULT '',
  originator TEXT NOT NULL DEFAULT '',
  discipline TEXT NOT NULL DEFAULT '',
  environment TEXT NOT NULL DEFAULT '',
  folder_guid TEXT NOT NULL DEFAULT '',
  folder_location TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_date TEXT NOT NULL DEFAULT '',
  modified_by TEXT NOT NULL DEFAULT '',
  modified_date TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL DEFAULT 0,
  file_availability TEXT NOT NULL DEFAULT 'Missing',
  project_wise_link TEXT NOT NULL DEFAULT '',
  attributes_json TEXT NOT NULL DEFAULT '{}',
  last_synced_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_pw_docs_project_num ON pw_documents(project_id, document_number);

CREATE TABLE IF NOT EXISTS pw_folders (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  instance_id TEXT NOT NULL DEFAULT '',
  folder_guid TEXT NOT NULL,
  folder_name TEXT NOT NULL,
  parent_guid TEXT NOT NULL DEFAULT '',
  full_folder_path TEXT NOT NULL DEFAULT '',
  environment TEXT NOT NULL DEFAULT '',
  last_synced_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_pw_folders_project ON pw_folders(project_id, parent_guid);

CREATE TABLE IF NOT EXISTS pw_environments (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment_name TEXT NOT NULL,
  wsg_class_name TEXT NOT NULL DEFAULT '',
  display_label TEXT NOT NULL DEFAULT '',
  attributes_json TEXT NOT NULL DEFAULT '[]',
  last_synced_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);

CREATE TABLE IF NOT EXISTS pw_attribute_mappings (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  pw_attribute TEXT NOT NULL,
  pw_display_label TEXT NOT NULL DEFAULT '',
  midp_field TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'pw_to_midp',
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);

CREATE TABLE IF NOT EXISTS pw_sync_history (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sync_scope TEXT NOT NULL,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL DEFAULT '',
  documents_processed INTEGER NOT NULL DEFAULT 0,
  folders_processed INTEGER NOT NULL DEFAULT 0,
  environments_processed INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  actor_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_pw_sync_history_proj ON pw_sync_history(project_id, started_at DESC);

CREATE TABLE IF NOT EXISTS pw_placeholder_requests (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL,
  deliverable_id TEXT NOT NULL DEFAULT '',
  document_number TEXT NOT NULL,
  document_name TEXT NOT NULL,
  destination_folder_guid TEXT NOT NULL,
  destination_folder_path TEXT NOT NULL DEFAULT '',
  template_folder_guid TEXT NOT NULL DEFAULT '',
  template_document_guid TEXT NOT NULL DEFAULT '',
  environment_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  resulting_guid TEXT NOT NULL DEFAULT '',
  resulting_url TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,
  actor_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_pw_placeholders_proj ON pw_placeholder_requests(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pw_audit_logs (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  timestamp TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  event_type TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'success',
  error_message TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  actor_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_pw_audit_proj ON pw_audit_logs(project_id, timestamp DESC);

-- 20. Private R2 File Storage Metadata
CREATE TABLE IF NOT EXISTS stored_files (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'org_nod' REFERENCES organisations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  deliverable_id TEXT REFERENCES deliverables(id) ON DELETE SET NULL,
  category TEXT NOT NULL DEFAULT 'attachment' CHECK (
    category IN ('excel', 'word', 'pdf', 'template', 'supporting', 'attachment', 'image')
  ),
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL DEFAULT '',
  uploaded_by_uid TEXT NOT NULL,
  uploaded_by_email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_stored_files_proj ON stored_files(project_id, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stored_files_deliv ON stored_files(deliverable_id);

-- 21. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  timestamp TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('added', 'edited', 'deleted')),
  deliverable_id TEXT NOT NULL DEFAULT '',
  document_number TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  field_name TEXT NOT NULL DEFAULT '',
  old_value TEXT NOT NULL DEFAULT '',
  new_value TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  actor_uid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_proj ON audit_logs(project_id, timestamp DESC);

-- 22. Migration Checkpoints & Verification Log
CREATE TABLE IF NOT EXISTS migration_runs (
  id TEXT PRIMARY KEY,
  source_system TEXT NOT NULL DEFAULT 'firebase',
  status TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at TEXT
);
