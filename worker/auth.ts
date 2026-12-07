import type { D1Database, WorkerEnv } from './env';
import {
  getRuntimeSecret,
  sha256Hex,
  verifyCloudflareAccessJwt,
  verifySessionToken,
} from './crypto';

export type LegacyUserRole = 'Administrator' | 'Project Manager' | 'Contributor' | 'Viewer';

export type EnterpriseRole =
  | 'System Administrator'
  | 'Organisation Administrator'
  | 'Project Administrator'
  | 'Information Manager'
  | 'Task Team Member'
  | 'Reviewer'
  | 'Read-only User';

export interface UserPermissions {
  canCreateProject: boolean;
  canAddDeliverables: boolean;
  canEditDeliverables: boolean;
  canDeleteDeliverables: boolean;
  canImportExport: boolean;
  canManageSettings: boolean;
}

export interface AuthenticatedUser {
  id: string;
  uid: string;
  orgId: string;
  email: string;
  name: string;
  role: LegacyUserRole;
  enterpriseRole: EnterpriseRole;
  team: string;
  permissions: UserPermissions;
  authProvider: string;
  emailVerified: boolean;
  enabled: boolean;
}

export interface ProjectAccessContext {
  projectExists: boolean;
  authorizedMember: boolean;
  isGlobalAdmin: boolean;
  isOwner: boolean;
  isProjectManager: boolean;
  effectiveRole: LegacyUserRole;
  effectiveEnterpriseRole: EnterpriseRole;
  permissions: UserPermissions;
  canManageCde: boolean;
  canWriteDeliverables: boolean;
  allowWriteBack: boolean;
  allowTemplateCreation: boolean;
}

export const DEFAULT_BOOTSTRAP_ADMIN_EMAIL = 'kaveerlorick11@gmail.com';
export const DEFAULT_ORG_ID = 'org_nod';

export function getBootstrapAdminEmail(env: WorkerEnv): string {
  return String(env.BOOTSTRAP_ADMIN_EMAIL || DEFAULT_BOOTSTRAP_ADMIN_EMAIL)
    .trim()
    .toLowerCase();
}

export function normalizeLegacyRole(raw: unknown): LegacyUserRole {
  if (raw === 'Administrator' || raw === 'Project Manager' || raw === 'Contributor' || raw === 'Viewer') {
    return raw;
  }
  return 'Contributor';
}

export function normalizeEnterpriseRole(raw: unknown, fallbackLegacyRole?: LegacyUserRole): EnterpriseRole {
  if (
    raw === 'System Administrator' ||
    raw === 'Organisation Administrator' ||
    raw === 'Project Administrator' ||
    raw === 'Information Manager' ||
    raw === 'Task Team Member' ||
    raw === 'Reviewer' ||
    raw === 'Read-only User'
  ) {
    return raw;
  }
  switch (fallbackLegacyRole) {
    case 'Administrator':
      return 'System Administrator';
    case 'Project Manager':
      return 'Information Manager';
    case 'Contributor':
      return 'Task Team Member';
    case 'Viewer':
      return 'Read-only User';
    default:
      return 'Task Team Member';
  }
}

export function enterpriseToLegacyRole(enterpriseRole: EnterpriseRole): LegacyUserRole {
  switch (enterpriseRole) {
    case 'System Administrator':
    case 'Organisation Administrator':
      return 'Administrator';
    case 'Project Administrator':
    case 'Information Manager':
      return 'Project Manager';
    case 'Task Team Member':
    case 'Reviewer':
      return 'Contributor';
    case 'Read-only User':
    default:
      return 'Viewer';
  }
}

export function defaultPermissionsForRole(role: LegacyUserRole, enterpriseRole?: EnterpriseRole): UserPermissions {
  if (enterpriseRole === 'System Administrator' || enterpriseRole === 'Organisation Administrator' || role === 'Administrator') {
    return {
      canCreateProject: true,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: true,
      canImportExport: true,
      canManageSettings: true,
    };
  }
  if (enterpriseRole === 'Project Administrator' || enterpriseRole === 'Information Manager' || role === 'Project Manager') {
    return {
      canCreateProject: true,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: true,
      canImportExport: true,
      canManageSettings: true,
    };
  }
  if (enterpriseRole === 'Reviewer') {
    return {
      canCreateProject: false,
      canAddDeliverables: false,
      canEditDeliverables: true,
      canDeleteDeliverables: false,
      canImportExport: true,
      canManageSettings: false,
    };
  }
  if (role === 'Contributor' || enterpriseRole === 'Task Team Member') {
    return {
      canCreateProject: false,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: false,
      canImportExport: true,
      canManageSettings: false,
    };
  }
  return {
    canCreateProject: false,
    canAddDeliverables: false,
    canEditDeliverables: false,
    canDeleteDeliverables: false,
    canImportExport: false,
    canManageSettings: false,
  };
}

export function sanitizePermissions(raw: unknown, fallbackRole: LegacyUserRole, fallbackEnterprise?: EnterpriseRole): UserPermissions {
  const base = defaultPermissionsForRole(fallbackRole, fallbackEnterprise);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  return {
    canCreateProject: typeof r.canCreateProject === 'boolean' ? r.canCreateProject : base.canCreateProject,
    canAddDeliverables: typeof r.canAddDeliverables === 'boolean' ? r.canAddDeliverables : base.canAddDeliverables,
    canEditDeliverables: typeof r.canEditDeliverables === 'boolean' ? r.canEditDeliverables : base.canEditDeliverables,
    canDeleteDeliverables: typeof r.canDeleteDeliverables === 'boolean' ? r.canDeleteDeliverables : base.canDeleteDeliverables,
    canImportExport: typeof r.canImportExport === 'boolean' ? r.canImportExport : base.canImportExport,
    canManageSettings: typeof r.canManageSettings === 'boolean' ? r.canManageSettings : base.canManageSettings,
  };
}

export function emailToKey(email: string): string {
  return String(email || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_');
}

export async function deterministicUidForEmail(email: string): Promise<string> {
  const digest = await sha256Hex(`nod-midp:${email.trim().toLowerCase()}`);
  return `usr_${digest.slice(0, 24)}`;
}

let seededPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(env: WorkerEnv): Promise<void> {
  if (!seededPromise) {
    seededPromise = (async () => {
      const now = new Date().toISOString();
      const adminEmail = getBootstrapAdminEmail(env);
      const adminUid = await deterministicUidForEmail(adminEmail);
      const adminKey = emailToKey(adminEmail);
      const adminPerms = JSON.stringify(defaultPermissionsForRole('Administrator', 'System Administrator'));

      await env.DB.prepare(
        `INSERT OR IGNORE INTO organisations (id, name, slug, primary_domain, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(DEFAULT_ORG_ID, "Nicholas O'Dwyer", 'nicholas-odwyer', 'nodwyer.com', now, now)
        .run();

      await env.DB.prepare(
        `INSERT OR IGNORE INTO app_settings (
           id, org_id, server_label, environment, realtime_sync_enabled,
           presence_heartbeat_seconds, enforce_unique_doc_numbers, audit_trail_enabled,
           auto_backup_policy_enabled, default_backup_format, require_revision_on_shared,
           webhook_url, active_cloud_server_id, custom_cloud_servers_json, updated_by_uid, updated_at
         ) VALUES (?, ?, ?, ?, 1, 60, 1, 1, 1, 'json', 1, '', 'cf-workers-primary', '[]', ?, ?)`
      )
        .bind('default', DEFAULT_ORG_ID, 'NOD Cloudflare Workers Cluster', 'production', adminUid, now)
        .run();

      await env.DB.prepare(
        `INSERT OR IGNORE INTO users (
           id, uid, org_id, email, name, role, enterprise_role, team, permissions_json,
           email_verified, enabled, auth_provider, added_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'Administrator', 'System Administrator', 'Management', ?, 1, 1, 'cloudflare-access', ?, ?)`
      )
        .bind(
          adminKey,
          adminUid,
          DEFAULT_ORG_ID,
          adminEmail,
          'Workspace Administrator',
          adminPerms,
          now,
          now
        )
        .run();
    })().catch((err) => {
      seededPromise = null;
      throw err;
    });
  }
  await seededPromise;
}

interface UserRow {
  id: string;
  uid: string;
  org_id: string;
  email: string;
  name: string;
  role: string;
  enterprise_role: string;
  team: string;
  permissions_json: string;
  email_verified: number;
  enabled: number;
  auth_provider: string;
}

function rowToAuthUser(row: UserRow): AuthenticatedUser {
  const role = normalizeLegacyRole(row.role);
  const enterpriseRole = normalizeEnterpriseRole(row.enterprise_role, role);
  let parsedPerms: unknown = null;
  try {
    parsedPerms = JSON.parse(row.permissions_json);
  } catch {
    parsedPerms = null;
  }
  return {
    id: row.id,
    uid: row.uid,
    orgId: row.org_id || DEFAULT_ORG_ID,
    email: row.email.toLowerCase(),
    name: row.name,
    role,
    enterpriseRole,
    team: row.team || '',
    permissions: sanitizePermissions(parsedPerms, role, enterpriseRole),
    authProvider: row.auth_provider || 'cloudflare-access',
    emailVerified: Boolean(row.email_verified),
    enabled: Boolean(row.enabled),
  };
}

function readCookie(request: Request, cookieName: string): string {
  const raw = request.headers.get('cookie') || '';
  if (!raw) return '';
  const parts = raw.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === cookieName) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return '';
}

export interface AuthAttemptResult {
  user: AuthenticatedUser | null;
  unprovisionedEmail?: string;
  authSource?: 'cloudflare-access' | 'bearer-session';
}

export async function authenticateRequest(
  request: Request,
  env: WorkerEnv
): Promise<AuthAttemptResult> {
  await ensureDatabaseSeeded(env);

  // 1. Cloudflare Access JWT (Header or CF_Authorization Cookie)
  const cfToken =
    request.headers.get('cf-access-jwt-assertion') ||
    request.headers.get('Cf-Access-Jwt-Assertion') ||
    readCookie(request, 'CF_Authorization');

  if (cfToken && env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD) {
    const claims = await verifyCloudflareAccessJwt(
      cfToken,
      env.CF_ACCESS_TEAM_DOMAIN,
      env.CF_ACCESS_AUD
    );
    if (claims?.email) {
      const cleanEmail = claims.email.toLowerCase();
      const existing = await env.DB.prepare(
        `SELECT id, uid, org_id, email, name, role, enterprise_role, team, permissions_json, email_verified, enabled, auth_provider
         FROM users WHERE email = ? LIMIT 1`
      )
        .bind(cleanEmail)
        .first<UserRow>();

      if (existing) {
        if (!existing.enabled) {
          return { user: null, unprovisionedEmail: cleanEmail };
        }
        return { user: rowToAuthUser(existing), authSource: 'cloudflare-access' };
      }
      return { user: null, unprovisionedEmail: cleanEmail };
    }
  }

  // 2. Application Bearer Session Token (HMAC-SHA256 verified)
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { user: null };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return { user: null };
  }

  const sessionSecret = getRuntimeSecret(env.CF_SESSION_SECRET);
  const verified = await verifySessionToken(token, sessionSecret);
  if (!verified?.email) {
    return { user: null };
  }

  const cleanEmail = verified.email.toLowerCase();
  const row = await env.DB.prepare(
    `SELECT id, uid, org_id, email, name, role, enterprise_role, team, permissions_json, email_verified, enabled, auth_provider
     FROM users WHERE email = ? LIMIT 1`
  )
    .bind(cleanEmail)
    .first<UserRow>();

  if (!row || !row.enabled) {
    return { user: null, unprovisionedEmail: cleanEmail };
  }

  return { user: rowToAuthUser(row), authSource: 'bearer-session' };
}

export function isGlobalAdminUser(user: AuthenticatedUser): boolean {
  return (
    user.role === 'Administrator' ||
    user.enterpriseRole === 'System Administrator' ||
    user.enterpriseRole === 'Organisation Administrator'
  );
}

export async function getProjectAccess(
  db: D1Database,
  user: AuthenticatedUser,
  projectId: string
): Promise<ProjectAccessContext> {
  const project = await db
    .prepare('SELECT id, org_id, owner_uid FROM projects WHERE id = ? LIMIT 1')
    .bind(projectId)
    .first<{ id: string; org_id: string; owner_uid: string }>();

  if (!project) {
    return {
      projectExists: false,
      authorizedMember: false,
      isGlobalAdmin: false,
      isOwner: false,
      isProjectManager: false,
      effectiveRole: user.role,
      effectiveEnterpriseRole: user.enterpriseRole,
      permissions: user.permissions,
      canManageCde: false,
      canWriteDeliverables: false,
      allowWriteBack: false,
      allowTemplateCreation: false,
    };
  }

  const memberRow = await db
    .prepare(
      `SELECT role, enterprise_role, enabled, is_project_manager, permissions_json
       FROM project_members WHERE project_id = ? AND user_email = ? LIMIT 1`
    )
    .bind(projectId, user.email)
    .first<{
      role: string;
      enterprise_role: string;
      enabled: number;
      is_project_manager: number;
      permissions_json: string;
    }>();

  const cdeRow = await db
    .prepare('SELECT allow_write_back, allow_template_creation FROM cde_configs WHERE project_id = ? LIMIT 1')
    .bind(projectId)
    .first<{ allow_write_back: number; allow_template_creation: number }>();

  const isGlobalAdmin = isGlobalAdminUser(user);
  const isOwner = project.owner_uid === user.uid;
  const overrideEnabled = !memberRow || memberRow.enabled !== 0;

  const effectiveRole = memberRow
    ? normalizeLegacyRole(memberRow.role)
    : user.role;
  const effectiveEnterpriseRole = memberRow
    ? normalizeEnterpriseRole(memberRow.enterprise_role, effectiveRole)
    : user.enterpriseRole;

  let overridePerms: unknown = null;
  if (memberRow?.permissions_json) {
    try {
      overridePerms = JSON.parse(memberRow.permissions_json);
    } catch {
      overridePerms = null;
    }
  }

  const permissions = isGlobalAdmin || isOwner
    ? defaultPermissionsForRole('Administrator', 'System Administrator')
    : memberRow
    ? sanitizePermissions(overridePerms, effectiveRole, effectiveEnterpriseRole)
    : user.permissions;

  const isProjectManager =
    isGlobalAdmin ||
    isOwner ||
    Boolean(memberRow?.is_project_manager) ||
    effectiveRole === 'Project Manager' ||
    effectiveEnterpriseRole === 'Project Administrator' ||
    effectiveEnterpriseRole === 'Information Manager';

  const authorizedMember =
    isGlobalAdmin ||
    isOwner ||
    (overrideEnabled && Boolean(memberRow));

  const canManageCde =
    isGlobalAdmin ||
    isOwner ||
    (authorizedMember && (isProjectManager || permissions.canManageSettings));

  const canWriteDeliverables =
    isGlobalAdmin ||
    isOwner ||
    canManageCde ||
    (authorizedMember && (permissions.canAddDeliverables || permissions.canEditDeliverables));

  return {
    projectExists: true,
    authorizedMember,
    isGlobalAdmin,
    isOwner,
    isProjectManager,
    effectiveRole,
    effectiveEnterpriseRole,
    permissions,
    canManageCde,
    canWriteDeliverables,
    allowWriteBack: Boolean(cdeRow?.allow_write_back),
    allowTemplateCreation: Boolean(cdeRow?.allow_template_creation),
  };
}
