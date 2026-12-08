import type { D1Database, D1PreparedStatement, WorkerEnv } from './env';
import {
  authenticateRequest,
  DEFAULT_ORG_ID,
  defaultPermissionsForRole,
  deterministicUidForEmail,
  emailToKey,
  enterpriseToLegacyRole,
  ensureDatabaseSeeded,
  getBootstrapAdminEmail,
  getProjectAccess,
  isGlobalAdminUser,
  normalizeEnterpriseRole,
  normalizeLegacyRole,
  sanitizePermissions,
  SESSION_COOKIE_NAME,
  type AuthenticatedUser,
  type EnterpriseRole,
  type LegacyUserRole,
  type ProjectAccessContext,
  type UserPermissions,
} from './auth';
import {
  decryptSecretJson,
  encryptSecretJson,
  getRuntimeSecret,
  hashPasswordPbkdf2,
  randomIdHex,
  sha256Hex,
  signSessionToken,
  verifyPasswordPbkdf2,
} from './crypto';
import {
  createProjectWiseFromTemplate,
  createProjectWisePlaceholder,
  syncProjectWiseDocuments,
  syncProjectWiseEnvironments,
  syncProjectWiseFolders,
  testProjectWiseWsgConnection,
  validateExternalHttpUrl,
  validateWsgUrl,
  type ProjectWiseAuthMethod,
  type ProjectWiseCredentials,
  type WsgAttributeMappingRule,
  type WsgConnectionInput,
} from './wsg';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  'pdf', 'dwg', 'dxf', 'ifc', 'rvt', 'rfa', 'nwd', 'nwc', 'dgn',
  'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt', 'png', 'jpg', 'jpeg', 'webp', 'zip',
]);
const ALLOWED_FILE_CATEGORIES = new Set([
  'excel', 'word', 'pdf', 'template', 'supporting', 'attachment', 'image',
]);
const NAMING_KEYS = [
  'project', 'phase', 'element', 'spatial', 'level',
  'informationType', 'originator', 'projectRole', 'number',
] as const;
const EXTERNAL_PROVIDERS = new Set([
  'projectwise', 'sharepoint', 'teams', 'acc', 'powerbi', 'gemini',
]);

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders || {}),
    },
  });
}

function isHttpsRequest(request: Request): boolean {
  try {
    const parsed = new URL(request.url);
    if (parsed.protocol === 'https:') return true;
  } catch {
    // ignore URL parse failure
  }
  const forwarded = request.headers.get('x-forwarded-proto') || '';
  return forwarded.split(',')[0].trim().toLowerCase() === 'https';
}

function buildSessionCookieHeader(token: string, request: Request): string {
  const secureFlags = isHttpsRequest(request)
    ? 'Secure; SameSite=None; Partitioned'
    : 'SameSite=Lax';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=43200; HttpOnly; ${secureFlags}`;
}

function clearSessionCookieHeader(request: Request): string {
  const secureFlags = isHttpsRequest(request)
    ? 'Secure; SameSite=None; Partitioned'
    : 'SameSite=Lax';
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; ${secureFlags}`;
}

function passesCookieCsrfCheck(request: Request): boolean {
  if (request.headers.get('x-requested-with')) return true;
  const origin = request.headers.get('origin');
  const expectedHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!origin || !expectedHost) return false;
  try {
    return new URL(origin).host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

function errorResponse(error: string, status = 400, code?: string, extra?: Record<string, unknown>): Response {
  const resolvedCode =
    code ||
    (status === 401
      ? 'unauthenticated'
      : status === 403
      ? 'permission-denied'
      : status === 404
      ? 'not-found'
      : status >= 500
      ? 'internal-error'
      : 'invalid-argument');
  return jsonResponse({ ok: false, code: resolvedCode, error, ...(extra || {}) }, status);
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(value);
}

function sanitizeFileName(raw: unknown): string {
  const cleaned = String(raw ?? 'document')
    .replace(/[^a-zA-Z0-9._\-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 140);
  return cleaned || 'document';
}

function sanitizeCategory(raw: unknown, fileName: string): string {
  const c = String(raw || '').trim().toLowerCase();
  if (ALLOWED_FILE_CATEGORIES.has(c)) return c;
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return 'excel';
  if (ext === 'doc' || ext === 'docx') return 'word';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') return 'image';
  return 'attachment';
}

function getSecretEncryptionSeed(env: WorkerEnv): string {
  return getRuntimeSecret(env.CF_SECRET_ENCRYPTION_KEY || env.PW_CREDENTIAL_ENCRYPTION_KEY || env.CF_SESSION_SECRET);
}

async function runD1BatchChunked(db: D1Database, statements: D1PreparedStatement[], chunkSize = 75): Promise<void> {
  for (let i = 0; i < statements.length; i += chunkSize) {
    const slice = statements.slice(i, i + chunkSize);
    if (slice.length > 0) {
      await db.batch(slice);
    }
  }
}

async function parseJsonBody<T = Record<string, unknown>>(request: Request): Promise<T> {
  const text = await request.text();
  if (!text.trim()) return {} as T;
  return JSON.parse(text) as T;
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatStr(val: unknown, maxLen = 500): string {
  if (val === null || val === undefined) return '';
  return String(val).slice(0, maxLen);
}

function formatDeliverableRow(row: Record<string, unknown>) {
  return {
    _id: String(row.id),
    packageItemNo: row.package_item_no ?? '',
    type: String(row.type || 'DR'),
    documentNumber: String(row.document_number || ''),
    description: String(row.description || ''),
    status: String(row.status || 'Not Started'),
    workstage: String(row.workstage || ''),
    package: String(row.package || ''),
    packageSequence: row.package_sequence ?? '',
    programmeReference: String(row.programme_reference || ''),
    dateIssued: String(row.date_issued || ''),
    revisionIssued: String(row.revision_issued || ''),
    cdeDocumentRevision: row.cde_document_revision ? String(row.cde_document_revision) : undefined,
    cdeDocumentUrl: row.cde_document_url ? String(row.cde_document_url) : undefined,
    exchangeFormats: String(row.exchange_formats || ''),
    project: String(row.project_code || ''),
    phase: String(row.phase || ''),
    element: String(row.element || ''),
    spatial: String(row.spatial || ''),
    level: String(row.level || ''),
    informationType: String(row.information_type || ''),
    originator: String(row.originator || ''),
    projectRole: String(row.project_role || ''),
    number: String(row.number_code || ''),
    purposeCode: String(row.purpose_code || ''),
    acceptanceCode: String(row.acceptance_code || ''),
    revision: String(row.revision || ''),
    referenceModel: String(row.reference_model || ''),
    attachmentUrl: row.attachment_url ? String(row.attachment_url) : undefined,
    attachmentPath: row.attachment_path ? String(row.attachment_path) : undefined,
    attachmentName: row.attachment_name ? String(row.attachment_name) : undefined,
    attachmentType: row.attachment_type ? String(row.attachment_type) : undefined,
    attachmentSize: typeof row.attachment_size === 'number' ? row.attachment_size : undefined,
    attachmentUploadedAt: row.attachment_uploaded_at ? String(row.attachment_uploaded_at) : undefined,
    taskTeam: row.task_team ? String(row.task_team) : undefined,
    plannedIssue: row.planned_issue ? String(row.planned_issue) : undefined,
    sequence: typeof row.sequence === 'number' ? row.sequence : Number(row.sequence || 0),
    taskSequence: typeof row.task_sequence === 'number' ? row.task_sequence : Number(row.task_sequence || 0),
    projectWiseId: row.project_wise_id ? String(row.project_wise_id) : undefined,
    cdeVerificationStatus: row.cde_verification_status ? String(row.cde_verification_status) : undefined,
    cdeLastSyncedAt: row.cde_last_synced_at ? String(row.cde_last_synced_at) : undefined,
  };
}

function buildDeliverableInsertStmt(
  db: D1Database,
  projectId: string,
  ownerUid: string,
  d: Record<string, unknown>,
  now: string
): D1PreparedStatement {
  const id = isValidId(d._id) ? d._id : randomIdHex(12);
  const seq = Number.isFinite(Number(d.sequence)) ? Number(d.sequence) : 0;
  const taskSeq = Number.isFinite(Number(d.taskSequence)) ? Number(d.taskSequence) : 0;
  const attSize = d.attachmentSize !== undefined && d.attachmentSize !== null && Number.isFinite(Number(d.attachmentSize))
    ? Number(d.attachmentSize)
    : null;

  return db.prepare(
    `INSERT OR REPLACE INTO deliverables (
       id, project_id, owner_uid, package_item_no, type, document_number, description,
       status, workstage, package, package_sequence, programme_reference, date_issued,
       revision_issued, cde_document_revision, cde_document_url, exchange_formats,
       project_code, phase, element, spatial, level, information_type, originator,
       project_role, number_code, purpose_code, acceptance_code, revision, reference_model,
       attachment_url, attachment_path, attachment_name, attachment_type, attachment_size,
       attachment_uploaded_at, task_team, planned_issue, sequence, task_sequence,
       project_wise_id, cde_verification_status, cde_last_synced_at, updated_by_uid,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    projectId,
    ownerUid,
    formatStr(d.packageItemNo, 64),
    formatStr(d.type || 'DR', 32),
    formatStr(d.documentNumber, 160),
    formatStr(d.description, 1000),
    formatStr(d.status || 'Not Started', 64),
    formatStr(d.workstage, 120),
    formatStr(d.package, 120),
    formatStr(d.packageSequence, 64),
    formatStr(d.programmeReference, 160),
    formatStr(d.dateIssued, 64),
    formatStr(d.revisionIssued, 64),
    formatStr(d.cdeDocumentRevision, 64),
    formatStr(d.cdeDocumentUrl, 800),
    formatStr(d.exchangeFormats, 240),
    formatStr(d.project, 64),
    formatStr(d.phase, 64),
    formatStr(d.element, 64),
    formatStr(d.spatial, 64),
    formatStr(d.level, 64),
    formatStr(d.informationType, 64),
    formatStr(d.originator, 64),
    formatStr(d.projectRole, 64),
    formatStr(d.number, 64),
    formatStr(d.purposeCode, 64),
    formatStr(d.acceptanceCode, 64),
    formatStr(d.revision, 64),
    formatStr(d.referenceModel, 240),
    formatStr(d.attachmentUrl, 800),
    formatStr(d.attachmentPath, 400),
    formatStr(d.attachmentName, 200),
    formatStr(d.attachmentType, 140),
    attSize,
    formatStr(d.attachmentUploadedAt, 64),
    formatStr(d.taskTeam, 120),
    formatStr(d.plannedIssue, 64),
    seq,
    taskSeq,
    formatStr(d.projectWiseId, 160),
    formatStr(d.cdeVerificationStatus, 64),
    formatStr(d.cdeLastSyncedAt, 64),
    ownerUid,
    now,
    now
  );
}

async function recalculateProjectCounters(db: D1Database, projectId: string): Promise<void> {
  const counts = await db
    .prepare(
      `SELECT
         COUNT(*) AS total_count,
         SUM(CASE WHEN LOWER(status) IN ('shared', 'published', 'accepted') THEN 1 ELSE 0 END) AS issued_count
       FROM deliverables WHERE project_id = ?`
    )
    .bind(projectId)
    .first<{ total_count: number; issued_count: number | null }>();

  const total = Number(counts?.total_count || 0);
  const issued = Number(counts?.issued_count || 0);
  await db
    .prepare('UPDATE projects SET deliverable_count = ?, issued_count = ?, updated_at = ? WHERE id = ?')
    .bind(total, issued, new Date().toISOString(), projectId)
    .run();
}

function buildAuditInsertStmt(
  db: D1Database,
  projectId: string,
  actorUid: string,
  entry: Record<string, unknown>,
  fallbackUserName: string,
  fallbackRole: LegacyUserRole
): D1PreparedStatement {
  const id = isValidId(entry.id) ? entry.id : randomIdHex(12);
  const action =
    entry.action === 'added' || entry.action === 'edited' || entry.action === 'deleted'
      ? entry.action
      : 'edited';
  const ts = typeof entry.timestamp === 'string' && entry.timestamp ? entry.timestamp : new Date().toISOString();
  return db.prepare(
    `INSERT OR REPLACE INTO audit_logs (
       id, project_id, timestamp, user_name, user_role, action, deliverable_id,
       document_number, description, field_name, old_value, new_value, summary, actor_uid, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    projectId,
    ts,
    formatStr(entry.user || fallbackUserName, 120),
    formatStr(entry.userRole || fallbackRole, 40),
    action,
    formatStr(entry.deliverableId, 128),
    formatStr(entry.documentNumber, 160),
    formatStr(entry.description, 400),
    formatStr(entry.field, 80),
    formatStr(entry.oldValue, 400),
    formatStr(entry.newValue, 400),
    formatStr(entry.summary, 600),
    actorUid,
    ts
  );
}

async function hydrateProjectsForUser(db: D1Database, user: AuthenticatedUser) {
  const isAdmin = isGlobalAdminUser(user);
  const projRows = isAdmin
    ? await db
        .prepare('SELECT * FROM projects WHERE org_id = ? ORDER BY created_at ASC')
        .bind(user.orgId)
        .all<Record<string, unknown>>()
    : await db
        .prepare(
          `SELECT DISTINCT p.* FROM projects p
           LEFT JOIN project_members pm ON pm.project_id = p.id AND LOWER(pm.user_email) = ?
           WHERE p.org_id = ? AND (p.owner_uid = ? OR (LOWER(pm.user_email) = ? AND pm.enabled = 1))
           ORDER BY p.created_at ASC`
        )
        .bind(user.email.toLowerCase(), user.orgId, user.uid, user.email.toLowerCase())
        .all<Record<string, unknown>>();

  const projects = projRows.results || [];
  if (projects.length === 0) return [];

  const [membersRes, namingRes] = await Promise.all([
    db.prepare('SELECT * FROM project_members').all<Record<string, unknown>>(),
    db.prepare('SELECT project_id, container_key, code_values_json FROM naming_conventions').all<Record<string, unknown>>(),
  ]);

  const membersByProj = new Map<string, Array<Record<string, unknown>>>();
  for (const m of membersRes.results || []) {
    const pid = String(m.project_id);
    if (!membersByProj.has(pid)) membersByProj.set(pid, []);
    membersByProj.get(pid)!.push(m);
  }

  const codesByProj = new Map<string, Record<string, string[]>>();
  for (const nc of namingRes.results || []) {
    const pid = String(nc.project_id);
    if (!codesByProj.has(pid)) codesByProj.set(pid, {});
    const arr = parseJsonSafe<unknown[]>(nc.code_values_json, []);
    codesByProj.get(pid)![String(nc.container_key)] = Array.isArray(arr) ? arr.map((x) => String(x)) : [];
  }

  return projects.map((p) => {
    const pid = String(p.id);
    const pMembers = membersByProj.get(pid) || [];
    const memberEmails: string[] = [];
    const projectManagerEmails: string[] = [];
    const memberPermissions: Record<string, { enabled: boolean; role: LegacyUserRole; enterpriseRole?: EnterpriseRole; permissions: UserPermissions }> = {};

    for (const m of pMembers) {
      const email = String(m.user_email || '').toLowerCase();
      if (!email) continue;
      const role = normalizeLegacyRole(m.role);
      const enterpriseRole = normalizeEnterpriseRole(m.enterprise_role, role);
      const enabled = m.enabled !== 0;
      const perms = sanitizePermissions(parseJsonSafe(m.permissions_json, null), role, enterpriseRole);
      memberPermissions[emailToKey(email)] = {
        enabled,
        role,
        enterpriseRole,
        permissions: perms,
      };
      if (enabled) {
        memberEmails.push(email);
        if (Boolean(m.is_project_manager) || role === 'Project Manager') {
          projectManagerEmails.push(email);
        }
      }
    }

    const pw = parseJsonSafe<Record<string, unknown> | undefined>(p.project_wise_json, undefined);
    const codeLists = codesByProj.get(pid);

    return {
      id: pid,
      name: String(p.name),
      code: String(p.code),
      environment: p.environment === 'testing' ? 'testing' : 'production',
      clientName: String(p.client_name || ''),
      informationManager: String(p.information_manager || ''),
      standard: String(p.standard || 'ISO 19650-2:2018 (National Annex)'),
      ownerUid: String(p.owner_uid || ''),
      memberEmails,
      projectManagerEmails,
      memberPermissions,
      codeLists: codeLists && Object.keys(codeLists).length > 0 ? codeLists : undefined,
      projectWise: pw && Object.keys(pw).length > 0 ? pw : undefined,
      deliverableCount: Number(p.deliverable_count || 0),
      issuedCount: Number(p.issued_count || 0),
      rows: [],
      auditLog: [],
    };
  });
}

function mapAppSettingsRow(row: Record<string, unknown> | null) {
  if (!row) {
    return {
      serverLabel: 'NOD Cloudflare Workers Cluster',
      environment: 'production',
      realtimeSyncEnabled: true,
      presenceHeartbeatSeconds: 60,
      enforceUniqueDocNumbers: true,
      auditTrailEnabled: true,
      autoBackupPolicyEnabled: true,
      defaultBackupFormat: 'json',
      requireRevisionOnShared: true,
      webhookUrl: '',
      activeCloudServerId: 'cf-workers-primary',
      customCloudServers: [],
    };
  }
  return {
    serverLabel: String(row.server_label || 'NOD Cloudflare Workers Cluster'),
    environment: String(row.environment || 'production'),
    realtimeSyncEnabled: Boolean(row.realtime_sync_enabled),
    presenceHeartbeatSeconds: Number(row.presence_heartbeat_seconds || 60),
    enforceUniqueDocNumbers: Boolean(row.enforce_unique_doc_numbers),
    auditTrailEnabled: Boolean(row.audit_trail_enabled),
    autoBackupPolicyEnabled: Boolean(row.auto_backup_policy_enabled),
    defaultBackupFormat: String(row.default_backup_format || 'json'),
    requireRevisionOnShared: Boolean(row.require_revision_on_shared),
    webhookUrl: String(row.webhook_url || ''),
    activeCloudServerId: String(row.active_cloud_server_id || 'cf-workers-primary'),
    customCloudServers: parseJsonSafe<unknown[]>(row.custom_cloud_servers_json, []),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapCdeConfigRow(projectId: string, row: Record<string, unknown> | null) {
  if (!row) {
    return {
      id: 'projectwise',
      projectId,
      enabled: false,
      serverUrl: '',
      authMethod: 'basic',
      usernameHint: '',
      repositoryId: '',
      classDisplayLabel: 'Document',
      environmentName: '',
      rootFolder: '',
      rootFolderGuid: '',
      syncFrequency: 'manual',
      allowWriteBack: false,
      allowTemplateCreation: false,
      hasSavedCredentials: false,
      credentialStorageMode: 'none',
      secretName: '',
      status: 'configuration_required',
      wsgVersion: '',
      lastSyncAt: '',
      nextSyncAt: '',
      lastTestedAt: '',
      lastError: '',
    };
  }
  return {
    id: 'projectwise',
    projectId,
    enabled: Boolean(row.enabled),
    serverUrl: String(row.server_url || ''),
    authMethod: String(row.auth_method || 'basic'),
    usernameHint: String(row.username_hint || ''),
    repositoryId: String(row.repository_id || ''),
    classDisplayLabel: String(row.class_display_label || 'Document'),
    environmentName: String(row.environment_name || ''),
    rootFolder: String(row.root_folder || ''),
    rootFolderGuid: String(row.root_folder_guid || ''),
    syncFrequency: String(row.sync_frequency || 'manual'),
    allowWriteBack: Boolean(row.allow_write_back),
    allowTemplateCreation: Boolean(row.allow_template_creation),
    hasSavedCredentials: Boolean(row.has_saved_credentials),
    credentialStorageMode: String(row.credential_storage_mode || 'none'),
    secretName: String(row.secret_name || ''),
    status: String(row.status || 'configuration_required'),
    wsgVersion: String(row.wsg_version || ''),
    lastSyncAt: String(row.last_sync_at || ''),
    nextSyncAt: String(row.next_sync_at || ''),
    lastTestedAt: String(row.last_tested_at || ''),
    lastError: String(row.last_error || ''),
  };
}

function computeNextSyncAt(frequency: string, baseIso = new Date().toISOString()): string {
  const baseMs = Date.parse(baseIso) || Date.now();
  const minutesMap: Record<string, number> = {
    '15m': 15,
    '30m': 30,
    hourly: 60,
    daily: 60 * 24,
    weekly: 60 * 24 * 7,
  };
  const mins = minutesMap[frequency];
  if (!mins) return '';
  return new Date(baseMs + mins * 60_000).toISOString();
}

function normalizeWsgAuthMethod(raw: unknown): ProjectWiseAuthMethod {
  if (raw === 'basic' || raw === 'ims_oauth' || raw === 'windows_sso' || raw === 'wsg_token') {
    return raw;
  }
  return 'basic';
}

function sanitizeWsgConnection(raw: Record<string, unknown> | undefined): WsgConnectionInput {
  return {
    serverUrl: String(raw?.serverUrl || '').trim().slice(0, 400),
    repositoryId: String(raw?.repositoryId || '').trim().slice(0, 200),
    classDisplayLabel: String(raw?.classDisplayLabel || '').trim().slice(0, 160),
    environmentName: String(raw?.environmentName || '').trim().slice(0, 160),
    rootFolder: String(raw?.rootFolder || '').trim().slice(0, 400),
    rootFolderGuid: String(raw?.rootFolderGuid || '').trim().slice(0, 128),
  };
}

function extractPwCredentials(raw: Record<string, unknown> | undefined): ProjectWiseCredentials | null {
  if (!raw) return null;
  const authMethod = normalizeWsgAuthMethod(raw.authMethod);
  const username = String(raw.username || '').trim().slice(0, 200);
  const password = String(raw.password || '').slice(0, 500);
  const oauthToken = String(raw.oauthToken || '').trim().slice(0, 4000);
  const clientId = String(raw.clientId || '').trim().slice(0, 200);
  const clientSecret = String(raw.clientSecret || '').trim().slice(0, 500);
  const tokenUrl = String(raw.tokenUrl || '').trim().slice(0, 400);
  const scope = String(raw.scope || '').trim().slice(0, 200);
  if (!((username && password) || oauthToken || (tokenUrl && clientId && clientSecret))) {
    return null;
  }
  return {
    authMethod,
    username: username || undefined,
    password: password || undefined,
    oauthToken: oauthToken || undefined,
    clientId: clientId || undefined,
    clientSecret: clientSecret || undefined,
    tokenUrl: tokenUrl || undefined,
    scope: scope || undefined,
    updatedAt: new Date().toISOString(),
  };
}

async function saveVaultSecret(env: WorkerEnv, secretKey: string, payload: unknown): Promise<void> {
  const encrypted = await encryptSecretJson(payload, getSecretEncryptionSeed(env));
  await env.DB.prepare(
    `INSERT OR REPLACE INTO integration_secrets_vault (secret_key, encrypted_payload, updated_at)
     VALUES (?, ?, ?)`
  )
    .bind(secretKey, encrypted, new Date().toISOString())
    .run();
}

async function loadVaultSecret<T>(env: WorkerEnv, secretKey: string): Promise<T | null> {
  const row = await env.DB.prepare(
    'SELECT encrypted_payload FROM integration_secrets_vault WHERE secret_key = ? LIMIT 1'
  )
    .bind(secretKey)
    .first<{ encrypted_payload: string }>();
  if (!row?.encrypted_payload) return null;
  return decryptSecretJson<T>(row.encrypted_payload, getSecretEncryptionSeed(env));
}

async function deleteVaultSecret(env: WorkerEnv, secretKey: string): Promise<void> {
  await env.DB.prepare('DELETE FROM integration_secrets_vault WHERE secret_key = ?').bind(secretKey).run();
}

async function requireMemberAccess(
  env: WorkerEnv,
  user: AuthenticatedUser,
  projectId: string
): Promise<{ access?: ProjectAccessContext; error?: Response }> {
  if (!isValidId(projectId)) {
    return { error: errorResponse('Invalid project ID.', 400) };
  }
  const access = await getProjectAccess(env.DB, user, projectId);
  if (!access.projectExists) {
    return { error: errorResponse('Project not found.', 404) };
  }
  if (!access.authorizedMember) {
    return { error: errorResponse('Missing or insufficient permissions for this project.', 403) };
  }
  return { access };
}

export async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  try {
    await ensureDatabaseSeeded(env);
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();
    const parts = pathname.split('/').filter(Boolean); // ['api', ...]

    // -----------------------------------------------------------------------
    // 1. Public Health & Auth Endpoints
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        server: "Nicholas O'Dwyer Cloudflare MIDP Server",
        persistence: 'cloudflare-d1',
        storage: 'cloudflare-r2',
        databaseName: 'information-management-db',
        bucketName: 'information-management-files',
        environment: env.APP_ENV || 'production',
        cfAccessConfigured: Boolean(env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD),
        geminiConfigured: Boolean(env.GEMINI_API_KEY),
        timestamp: new Date().toISOString(),
      });
    }

    if (method === 'GET' && pathname === '/api/auth/session') {
      const auth = await authenticateRequest(request, env);
      if (auth.unprovisionedEmail) {
        return errorResponse(
          `Your email (${auth.unprovisionedEmail}) has not been provisioned in this workspace yet.`,
          403,
          'permission-denied',
          { unprovisionedEmail: auth.unprovisionedEmail }
        );
      }
      if (!auth.user) {
        return jsonResponse({
          ok: true,
          authenticated: false,
          user: null,
          cfAccessConfigured: Boolean(env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD),
        });
      }
      await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE uid = ?')
        .bind(new Date().toISOString(), auth.user.uid)
        .run();
      return jsonResponse({
        ok: true,
        authenticated: true,
        authSource: auth.authSource,
        user: {
          id: auth.user.id,
          uid: auth.user.uid,
          email: auth.user.email,
          displayName: auth.user.name,
          emailVerified: auth.user.emailVerified,
          role: auth.user.role,
          enterpriseRole: auth.user.enterpriseRole,
          permissions: auth.user.permissions,
          orgId: auth.user.orgId,
        },
      });
    }

    if (method === 'POST' && pathname === '/api/auth/check-email') {
      const body = await parseJsonBody<{ email?: string }>(request);
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return errorResponse('Enter a valid email address.', 400);
      }
      const row = await env.DB.prepare(
        'SELECT enabled, password_hash FROM users WHERE LOWER(email) = ? LIMIT 1'
      )
        .bind(cleanEmail)
        .first<{ enabled: number; password_hash: string | null }>();

      return jsonResponse({
        ok: true,
        provisioned: Boolean(row && row.enabled),
        needsPasswordSetup: Boolean(row && row.enabled && !row.password_hash),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await parseJsonBody<{ email?: string; password?: string; displayName?: string }>(request);
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return errorResponse('Enter a valid email address.', 400);
      }
      if (password.length < 6) {
        return errorResponse('Choose a password with at least 6 characters.', 400, 'weak-password');
      }

      const row = await env.DB.prepare(
        `SELECT id, uid, org_id, email, name, role, enterprise_role, permissions_json, password_hash, enabled
         FROM users WHERE LOWER(email) = ? LIMIT 1`
      )
        .bind(cleanEmail)
        .first<Record<string, unknown>>();

      if (!row || !row.enabled) {
        return errorResponse(
          'This email has not been invited to the workspace yet. Ask an Administrator to invite you first.',
          403,
          'permission-denied'
        );
      }
      if (row.password_hash) {
        return errorResponse(
          'An account password has already been set for this email. Switch to Sign In and enter your password.',
          409,
          'email-already-in-use'
        );
      }

      const { hashHex, saltHex } = await hashPasswordPbkdf2(password);
      const now = new Date().toISOString();
      const nextName = body.displayName ? String(body.displayName).trim().slice(0, 120) : String(row.name);
      const orgId = String(row.org_id || DEFAULT_ORG_ID);
      const rawRole = normalizeLegacyRole(row.role);
      const enterpriseRole = normalizeEnterpriseRole(row.enterprise_role, rawRole);
      const role: LegacyUserRole =
        enterpriseRole === 'System Administrator' || enterpriseRole === 'Organisation Administrator'
          ? 'Administrator'
          : rawRole;
      const permissions = sanitizePermissions(parseJsonSafe(row.permissions_json, null), role, enterpriseRole);

      await env.DB.prepare(
        `UPDATE users
         SET password_hash = ?, password_salt = ?, name = ?, email_verified = 1,
             auth_provider = 'password', last_login_at = ?, updated_at = ?
         WHERE LOWER(email) = ?`
      )
        .bind(hashHex, saltHex, nextName, now, now, cleanEmail)
        .run();

      const token = await signSessionToken(
        {
          uid: String(row.uid),
          email: cleanEmail,
          orgId,
        },
        getRuntimeSecret(env.CF_SESSION_SECRET)
      );

      return jsonResponse(
        {
          ok: true,
          token,
          user: {
            id: String(row.id),
            uid: String(row.uid),
            orgId,
            email: cleanEmail,
            displayName: nextName,
            emailVerified: true,
            role,
            enterpriseRole,
            permissions,
          },
        },
        200,
        { 'Set-Cookie': buildSessionCookieHeader(token, request) }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await parseJsonBody<{ email?: string; password?: string }>(request);
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!cleanEmail || !password) {
        return errorResponse('Email and password are required.', 400);
      }

      const row = await env.DB.prepare(
        `SELECT id, uid, org_id, email, name, role, enterprise_role, permissions_json, password_hash, password_salt, enabled
         FROM users WHERE LOWER(email) = ? LIMIT 1`
      )
        .bind(cleanEmail)
        .first<Record<string, unknown>>();

      if (!row || !row.enabled) {
        return errorResponse('Invalid email or password, or account not provisioned.', 401, 'invalid-credential');
      }
      if (!row.password_hash || !row.password_salt) {
        return errorResponse(
          'No password has been set for this email yet. Click "First time signing in? Create password" below.',
          400,
          'user-not-found'
        );
      }

      const valid = await verifyPasswordPbkdf2(
        password,
        String(row.password_hash),
        String(row.password_salt)
      );
      if (!valid) {
        return errorResponse('Incorrect password for this account.', 401, 'invalid-credential');
      }

      const now = new Date().toISOString();
      await env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE uid = ?')
        .bind(now, now, String(row.uid))
        .run();

      const orgId = String(row.org_id || DEFAULT_ORG_ID);
      const rawRole = normalizeLegacyRole(row.role);
      const enterpriseRole = normalizeEnterpriseRole(row.enterprise_role, rawRole);
      const role: LegacyUserRole =
        enterpriseRole === 'System Administrator' || enterpriseRole === 'Organisation Administrator'
          ? 'Administrator'
          : rawRole;
      const permissions = sanitizePermissions(parseJsonSafe(row.permissions_json, null), role, enterpriseRole);

      const token = await signSessionToken(
        {
          uid: String(row.uid),
          email: cleanEmail,
          orgId,
        },
        getRuntimeSecret(env.CF_SESSION_SECRET)
      );

      return jsonResponse(
        {
          ok: true,
          token,
          user: {
            id: String(row.id),
            uid: String(row.uid),
            orgId,
            email: cleanEmail,
            displayName: String(row.name),
            emailVerified: true,
            role,
            enterpriseRole,
            permissions,
          },
        },
        200,
        { 'Set-Cookie': buildSessionCookieHeader(token, request) }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      return jsonResponse({ ok: true }, 200, { 'Set-Cookie': clearSessionCookieHeader(request) });
    }

    // -----------------------------------------------------------------------
    // All routes below require an authenticated & provisioned workspace user
    // -----------------------------------------------------------------------
    const authAttempt = await authenticateRequest(request, env);
    if (authAttempt.unprovisionedEmail) {
      return errorResponse(
        `Your account (${authAttempt.unprovisionedEmail}) is not provisioned in this workspace.`,
        403,
        'permission-denied'
      );
    }
    const currentUser = authAttempt.user;
    if (!currentUser) {
      return errorResponse('Authentication required.', 401, 'unauthenticated');
    }
    if (
      authAttempt.authSource === 'session-cookie' &&
      method !== 'GET' &&
      method !== 'HEAD' &&
      !passesCookieCsrfCheck(request)
    ) {
      return errorResponse('Invalid request origin for cookie-authenticated mutation.', 403);
    }

    if (method === 'POST' && pathname === '/api/auth/change-password') {
      const body = await parseJsonBody<{ currentPassword?: string; newPassword?: string }>(request);
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return errorResponse('New password must be at least 6 characters.', 400);
      }
      const userRow = await env.DB.prepare('SELECT password_hash, password_salt FROM users WHERE uid = ? LIMIT 1')
        .bind(currentUser.uid)
        .first<{ password_hash: string | null; password_salt: string | null }>();
      if (userRow?.password_hash && userRow?.password_salt) {
        const ok = await verifyPasswordPbkdf2(
          String(body.currentPassword || ''),
          userRow.password_hash,
          userRow.password_salt
        );
        if (!ok) {
          return errorResponse('Current password is incorrect.', 401);
        }
      }
      const { hashHex, saltHex } = await hashPasswordPbkdf2(newPassword);
      await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE uid = ?')
        .bind(hashHex, saltHex, new Date().toISOString(), currentUser.uid)
        .run();
      return jsonResponse({ ok: true });
    }

    // -----------------------------------------------------------------------
    // 2. Workspace Bootstrap, Members, Settings, Preferences
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/workspace/bootstrap') {
      const [membersRes, settingsRow, prefRow, projects] = await Promise.all([
        env.DB.prepare(
          `SELECT id, uid, org_id, email, name, role, enterprise_role, team, permissions_json, enabled, added_at
           FROM users WHERE org_id = ? ORDER BY added_at ASC`
        )
          .bind(currentUser.orgId)
          .all<Record<string, unknown>>(),
        env.DB.prepare('SELECT * FROM app_settings WHERE id = ? LIMIT 1').bind('default').first<Record<string, unknown>>(),
        env.DB.prepare('SELECT * FROM user_preferences WHERE user_uid = ? LIMIT 1').bind(currentUser.uid).first<Record<string, unknown>>(),
        hydrateProjectsForUser(env.DB, currentUser),
      ]);

      const members = (membersRes.results || []).map((m) => {
        const rawRole = normalizeLegacyRole(m.role);
        const enterpriseRole = normalizeEnterpriseRole(m.enterprise_role, rawRole);
        const role: LegacyUserRole =
          enterpriseRole === 'System Administrator' || enterpriseRole === 'Organisation Administrator'
            ? 'Administrator'
            : rawRole;
        return {
          id: String(m.id),
          uid: String(m.uid),
          orgId: String(m.org_id || DEFAULT_ORG_ID),
          email: String(m.email).toLowerCase(),
          name: String(m.name),
          role,
          enterpriseRole,
          team: String(m.team || ''),
          permissions: sanitizePermissions(parseJsonSafe(m.permissions_json, null), role, enterpriseRole),
          addedAt: String(m.added_at || new Date().toISOString()),
        };
      });

      const preferences = prefRow
        ? {
            activeEnvironment: prefRow.active_environment === 'testing' ? 'testing' : 'production',
            activeProjectId: prefRow.active_project_id ? String(prefRow.active_project_id) : '',
            favoriteProjectIds: parseJsonSafe<string[]>(prefRow.favorite_project_ids_json, []),
            recentProjectIds: parseJsonSafe<string[]>(prefRow.recent_project_ids_json, []),
            backupSettings: parseJsonSafe<Record<string, unknown>>(prefRow.backup_settings_json, {}),
          }
        : {
            activeEnvironment: 'production',
            activeProjectId: '',
            favoriteProjectIds: [],
            recentProjectIds: [],
            backupSettings: {},
          };

      return jsonResponse({
        ok: true,
        user: currentUser,
        members,
        settings: mapAppSettingsRow(settingsRow),
        preferences,
        projects,
      });
    }

    if (method === 'GET' && pathname === '/api/workspace/members') {
      const membersRes = await env.DB.prepare(
        `SELECT id, uid, org_id, email, name, role, enterprise_role, team, permissions_json, enabled, added_at
         FROM users WHERE org_id = ? ORDER BY added_at ASC`
      )
        .bind(currentUser.orgId)
        .all<Record<string, unknown>>();

      const members = (membersRes.results || []).map((m) => {
        const rawRole = normalizeLegacyRole(m.role);
        const enterpriseRole = normalizeEnterpriseRole(m.enterprise_role, rawRole);
        const role: LegacyUserRole =
          enterpriseRole === 'System Administrator' || enterpriseRole === 'Organisation Administrator'
            ? 'Administrator'
            : rawRole;
        return {
          id: String(m.id),
          uid: String(m.uid),
          orgId: String(m.org_id || DEFAULT_ORG_ID),
          email: String(m.email).toLowerCase(),
          name: String(m.name),
          role,
          enterpriseRole,
          team: String(m.team || ''),
          permissions: sanitizePermissions(parseJsonSafe(m.permissions_json, null), role, enterpriseRole),
          addedAt: String(m.added_at || new Date().toISOString()),
        };
      });
      return jsonResponse({ ok: true, members });
    }

    if (method === 'POST' && pathname === '/api/workspace/members') {
      if (!isGlobalAdminUser(currentUser)) {
        return errorResponse('Only Administrators may invite or manage workspace members.', 403);
      }
      const body = await parseJsonBody<{
        email?: string;
        name?: string;
        role?: string;
        enterpriseRole?: string;
        team?: string;
        orgId?: string;
        permissions?: UserPermissions;
        assignedProjectIds?: string[];
      }>(request);

      const cleanEmail = String(body.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return errorResponse('Enter a valid email address.', 400);
      }

      let targetOrgId = currentUser.orgId || DEFAULT_ORG_ID;
      if (body.orgId && typeof body.orgId === 'string' && isValidId(body.orgId.trim())) {
        const requestedOrg = body.orgId.trim();
        if (requestedOrg !== targetOrgId && currentUser.enterpriseRole !== 'System Administrator') {
          return errorResponse('Only System Administrators may assign members to another organisation.', 403);
        }
        const orgRow = await env.DB.prepare('SELECT id FROM organisations WHERE id = ? LIMIT 1')
          .bind(requestedOrg)
          .first<{ id: string }>();
        if (!orgRow) {
          return errorResponse('Specified organisation was not found.', 400);
        }
        targetOrgId = orgRow.id;
      }

      const bootstrapEmail = getBootstrapAdminEmail(env);
      const requestedEnterprise = body.enterpriseRole
        ? normalizeEnterpriseRole(body.enterpriseRole)
        : undefined;
      const role: LegacyUserRole =
        cleanEmail === bootstrapEmail
          ? 'Administrator'
          : requestedEnterprise
          ? enterpriseToLegacyRole(requestedEnterprise)
          : normalizeLegacyRole(body.role);
      const enterpriseRole: EnterpriseRole =
        cleanEmail === bootstrapEmail
          ? 'System Administrator'
          : requestedEnterprise || normalizeEnterpriseRole(undefined, role);
      const perms = sanitizePermissions(body.permissions, role, enterpriseRole);
      const memberId = emailToKey(cleanEmail);
      const memberUid = await deterministicUidForEmail(cleanEmail);
      const cleanName = String(body.name || cleanEmail.split('@')[0]).trim().slice(0, 120);
      const cleanTeam = String(body.team || '').trim().slice(0, 120);
      const now = new Date().toISOString();

      const existing = await env.DB.prepare(
        'SELECT id, uid, added_at FROM users WHERE LOWER(email) = ? OR id = ? LIMIT 1'
      )
        .bind(cleanEmail, memberId)
        .first<{ id: string; uid: string; added_at: string }>();

      const resolvedUid = existing?.uid || memberUid;
      const resolvedId = existing?.id || memberId;
      if (existing) {
        await env.DB.prepare(
          `UPDATE users SET org_id = ?, email = ?, name = ?, role = ?, enterprise_role = ?, team = ?, permissions_json = ?, enabled = 1, updated_at = ?
           WHERE id = ?`
        )
          .bind(targetOrgId, cleanEmail, cleanName, role, enterpriseRole, cleanTeam, JSON.stringify(perms), now, resolvedId)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO users (
             id, uid, org_id, email, name, role, enterprise_role, team, permissions_json,
             email_verified, enabled, auth_provider, added_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'cloudflare-access', ?, ?)`
        )
          .bind(
            resolvedId,
            resolvedUid,
            targetOrgId,
            cleanEmail,
            cleanName,
            role,
            enterpriseRole,
            cleanTeam,
            JSON.stringify(perms),
            now,
            now
          )
          .run();
      }

      // Sync project memberships atomically in D1
      const projRows = await env.DB.prepare('SELECT id FROM projects WHERE org_id = ?')
        .bind(targetOrgId)
        .all<{ id: string }>();
      const orgProjects = projRows.results || [];
      if (orgProjects.length > 0 && (role === 'Administrator' || Array.isArray(body.assignedProjectIds))) {
        const assignedSet = Array.isArray(body.assignedProjectIds)
          ? new Set(body.assignedProjectIds.map((p) => String(p)))
          : null;
        const memberStmts = orgProjects.map((pr) => {
          const isMemberEnabled = role === 'Administrator' ? 1 : assignedSet?.has(pr.id) ? 1 : 0;
          const isPm = isMemberEnabled && (role === 'Administrator' || role === 'Project Manager') ? 1 : 0;
          return env.DB.prepare(
            `INSERT OR REPLACE INTO project_members (
               id, project_id, user_email, user_id, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            `${pr.id}__${memberId}`,
            pr.id,
            cleanEmail,
            resolvedUid,
            role,
            enterpriseRole,
            isMemberEnabled,
            isPm,
            JSON.stringify(perms),
            now,
            now
          );
        });
        await runD1BatchChunked(env.DB, memberStmts);
      }

      return jsonResponse({
        ok: true,
        member: {
          id: resolvedId,
          uid: resolvedUid,
          orgId: targetOrgId,
          email: cleanEmail,
          name: cleanName,
          role,
          enterpriseRole,
          team: cleanTeam,
          permissions: perms,
          addedAt: existing?.added_at || now,
        },
      });
    }

    if (method === 'PATCH' && parts[0] === 'api' && parts[1] === 'workspace' && parts[2] === 'members' && parts[3]) {
      if (!isGlobalAdminUser(currentUser)) {
        return errorResponse('Only Administrators may modify member roles or permissions.', 403);
      }
      const memberRef = parts[3];
      const existing = await env.DB.prepare('SELECT * FROM users WHERE id = ? OR uid = ? LIMIT 1')
        .bind(memberRef, memberRef)
        .first<Record<string, unknown>>();
      if (!existing) {
        return errorResponse('Member not found.', 404);
      }
      if (
        String(existing.org_id || DEFAULT_ORG_ID) !== currentUser.orgId &&
        currentUser.enterpriseRole !== 'System Administrator'
      ) {
        return errorResponse('Cannot modify a member from another organisation.', 403);
      }

      const memberId = String(existing.id);
      const targetEmail = String(existing.email).toLowerCase();
      const bootstrapEmail = getBootstrapAdminEmail(env);
      const body = await parseJsonBody<{
        name?: string;
        role?: string;
        enterpriseRole?: string;
        team?: string;
        permissions?: UserPermissions;
        enabled?: boolean;
      }>(request);

      const requestedEnterprise = body.enterpriseRole
        ? normalizeEnterpriseRole(body.enterpriseRole)
        : undefined;
      const nextRole: LegacyUserRole =
        targetEmail === bootstrapEmail
          ? 'Administrator'
          : requestedEnterprise
          ? enterpriseToLegacyRole(requestedEnterprise)
          : body.role
          ? normalizeLegacyRole(body.role)
          : normalizeLegacyRole(existing.role);
      const nextEnterprise: EnterpriseRole =
        targetEmail === bootstrapEmail
          ? 'System Administrator'
          : requestedEnterprise || normalizeEnterpriseRole(existing.enterprise_role, nextRole);

      const nextPerms =
        body.permissions !== undefined
          ? sanitizePermissions(body.permissions, nextRole, nextEnterprise)
          : body.role || body.enterpriseRole
          ? defaultPermissionsForRole(nextRole, nextEnterprise)
          : sanitizePermissions(parseJsonSafe(existing.permissions_json, null), nextRole, nextEnterprise);

      const nextEnabled = targetEmail === bootstrapEmail ? 1 : body.enabled === false ? 0 : 1;
      const nextName = body.name ? String(body.name).trim().slice(0, 120) : String(existing.name);
      const nextTeam = body.team !== undefined ? String(body.team).trim().slice(0, 120) : String(existing.team || '');
      const now = new Date().toISOString();

      await env.DB.prepare(
        `UPDATE users SET name = ?, role = ?, enterprise_role = ?, team = ?, permissions_json = ?, enabled = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(nextName, nextRole, nextEnterprise, nextTeam, JSON.stringify(nextPerms), nextEnabled, now, memberId)
        .run();

      return jsonResponse({
        ok: true,
        member: {
          id: memberId,
          uid: String(existing.uid),
          orgId: String(existing.org_id || DEFAULT_ORG_ID),
          email: targetEmail,
          name: nextName,
          role: nextRole,
          enterpriseRole: nextEnterprise,
          team: nextTeam,
          permissions: nextPerms,
          addedAt: String(existing.added_at),
        },
      });
    }

    if (method === 'DELETE' && parts[0] === 'api' && parts[1] === 'workspace' && parts[2] === 'members' && parts[3]) {
      if (!isGlobalAdminUser(currentUser)) {
        return errorResponse('Only Administrators may remove workspace members.', 403);
      }
      const memberRef = parts[3];
      const existing = await env.DB.prepare('SELECT id, uid, org_id, email FROM users WHERE id = ? OR uid = ? LIMIT 1')
        .bind(memberRef, memberRef)
        .first<{ id: string; uid: string; org_id: string; email: string }>();
      if (!existing) return errorResponse('Member not found.', 404);
      if (
        String(existing.org_id || DEFAULT_ORG_ID) !== currentUser.orgId &&
        currentUser.enterpriseRole !== 'System Administrator'
      ) {
        return errorResponse('Cannot remove a member from another organisation.', 403);
      }
      if (existing.email.toLowerCase() === getBootstrapAdminEmail(env) || existing.uid === currentUser.uid) {
        return errorResponse('The primary or signed-in Administrator account cannot be removed.', 403);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM project_members WHERE LOWER(user_email) = ?').bind(existing.email.toLowerCase()),
        env.DB.prepare('DELETE FROM users WHERE id = ?').bind(existing.id),
      ]);
      return jsonResponse({ ok: true });
    }

    if (method === 'GET' && pathname === '/api/workspace/settings') {
      const row = await env.DB.prepare('SELECT * FROM app_settings WHERE id = ? LIMIT 1')
        .bind('default')
        .first<Record<string, unknown>>();
      return jsonResponse({ ok: true, settings: mapAppSettingsRow(row) });
    }

    if (method === 'PUT' && pathname === '/api/workspace/settings') {
      if (!isGlobalAdminUser(currentUser) && !currentUser.permissions.canManageSettings) {
        return errorResponse('Only Administrators or Settings Managers may update server settings.', 403);
      }
      const body = await parseJsonBody<Record<string, unknown>>(request);
      const now = new Date().toISOString();
      const heartbeat = Math.max(15, Math.min(300, Number(body.presenceHeartbeatSeconds || 60)));
      const defaultFmt =
        body.defaultBackupFormat === 'csv' || body.defaultBackupFormat === 'xls' ? body.defaultBackupFormat : 'json';
      const customServers = Array.isArray(body.customCloudServers) ? body.customCloudServers.slice(0, 20) : [];

      await env.DB.prepare(
        `INSERT OR REPLACE INTO app_settings (
           id, org_id, server_label, environment, realtime_sync_enabled,
           presence_heartbeat_seconds, enforce_unique_doc_numbers, audit_trail_enabled,
           auto_backup_policy_enabled, default_backup_format, require_revision_on_shared,
           webhook_url, active_cloud_server_id, custom_cloud_servers_json, updated_by_uid, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          'default',
          currentUser.orgId,
          formatStr(body.serverLabel || 'NOD Cloudflare Workers Cluster', 160),
          formatStr(body.environment || 'production', 40),
          body.realtimeSyncEnabled !== false ? 1 : 0,
          heartbeat,
          body.enforceUniqueDocNumbers !== false ? 1 : 0,
          body.auditTrailEnabled !== false ? 1 : 0,
          body.autoBackupPolicyEnabled !== false ? 1 : 0,
          defaultFmt,
          body.requireRevisionOnShared !== false ? 1 : 0,
          formatStr(body.webhookUrl || '', 400),
          formatStr(body.activeCloudServerId || 'cf-workers-primary', 128),
          JSON.stringify(customServers),
          currentUser.uid,
          now
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM app_settings WHERE id = ? LIMIT 1')
        .bind('default')
        .first<Record<string, unknown>>();
      return jsonResponse({ ok: true, settings: mapAppSettingsRow(updated) });
    }

    if (method === 'GET' && pathname === '/api/preferences') {
      const row = await env.DB.prepare('SELECT * FROM user_preferences WHERE user_uid = ? LIMIT 1')
        .bind(currentUser.uid)
        .first<Record<string, unknown>>();
      return jsonResponse({
        ok: true,
        preferences: row
          ? {
              activeEnvironment: row.active_environment === 'testing' ? 'testing' : 'production',
              activeProjectId: row.active_project_id ? String(row.active_project_id) : '',
              favoriteProjectIds: parseJsonSafe<string[]>(row.favorite_project_ids_json, []),
              recentProjectIds: parseJsonSafe<string[]>(row.recent_project_ids_json, []),
              backupSettings: parseJsonSafe<Record<string, unknown>>(row.backup_settings_json, {}),
            }
          : {
              activeEnvironment: 'production',
              activeProjectId: '',
              favoriteProjectIds: [],
              recentProjectIds: [],
              backupSettings: {},
            },
      });
    }

    if (method === 'PUT' && pathname === '/api/preferences') {
      const body = await parseJsonBody<Record<string, unknown>>(request);
      const existing = await env.DB.prepare('SELECT * FROM user_preferences WHERE user_uid = ? LIMIT 1')
        .bind(currentUser.uid)
        .first<Record<string, unknown>>();

      const activeEnv =
        body.activeEnvironment === 'testing' || body.activeEnvironment === 'production'
          ? body.activeEnvironment
          : existing?.active_environment === 'testing'
          ? 'testing'
          : 'production';
      const activeProjectId =
        body.activeProjectId !== undefined
          ? formatStr(body.activeProjectId, 128)
          : String(existing?.active_project_id || '');
      const favIds =
        Array.isArray(body.favoriteProjectIds)
          ? body.favoriteProjectIds.map((x) => String(x)).slice(0, 100)
          : parseJsonSafe<string[]>(existing?.favorite_project_ids_json, []);
      const recIds =
        Array.isArray(body.recentProjectIds)
          ? body.recentProjectIds.map((x) => String(x)).slice(0, 20)
          : parseJsonSafe<string[]>(existing?.recent_project_ids_json, []);
      const backupSettings =
        body.backupSettings && typeof body.backupSettings === 'object'
          ? body.backupSettings
          : parseJsonSafe<Record<string, unknown>>(existing?.backup_settings_json, {});

      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT OR REPLACE INTO user_preferences (
           user_uid, active_environment, active_project_id, favorite_project_ids_json,
           recent_project_ids_json, backup_settings_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          currentUser.uid,
          activeEnv,
          activeProjectId,
          JSON.stringify(favIds),
          JSON.stringify(recIds),
          JSON.stringify(backupSettings),
          now
        )
        .run();

      return jsonResponse({ ok: true });
    }

    // -----------------------------------------------------------------------
    // 3. Backups, Restore & Testing Sandbox
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/backups') {
      const snaps = await env.DB.prepare(
        `SELECT id, label, project_count, deliverable_count, size_bytes, r2_key, data_json, created_at
         FROM backup_snapshots WHERE user_uid = ? ORDER BY created_at DESC LIMIT 25`
      )
        .bind(currentUser.uid)
        .all<Record<string, unknown>>();

      const snapshots = await Promise.all(
        (snaps.results || []).map(async (s) => {
          let dataJson = String(s.data_json || '');
          if (!dataJson && s.r2_key) {
            const obj = await env.STORAGE.get(String(s.r2_key));
            if (obj) dataJson = await obj.text();
          }
          return {
            id: String(s.id),
            createdAt: String(s.created_at),
            label: String(s.label),
            projectCount: Number(s.project_count || 0),
            deliverableCount: Number(s.deliverable_count || 0),
            sizeBytes: Number(s.size_bytes || 0),
            dataJson,
          };
        })
      );
      return jsonResponse({ ok: true, snapshots });
    }

    if (method === 'POST' && pathname === '/api/backups') {
      const body = await parseJsonBody<{
        id?: string;
        label?: string;
        projectCount?: number;
        deliverableCount?: number;
        sizeBytes?: number;
        dataJson?: string;
        maxKeep?: number;
      }>(request);
      const dataJson = String(body.dataJson || '');
      if (!dataJson) return errorResponse('Snapshot payload is required.', 400);
      const snapId = isValidId(body.id) ? body.id : randomIdHex(12);
      const now = new Date().toISOString();
      const bytes = new TextEncoder().encode(dataJson);
      const sizeBytes = bytes.byteLength;
      let r2Key = '';
      let storedInline = dataJson;
      if (sizeBytes > 250_000) {
        r2Key = `${currentUser.orgId}/backups/${currentUser.uid}/${snapId}.json`;
        await env.STORAGE.put(r2Key, bytes, {
          httpMetadata: { contentType: 'application/json' },
          customMetadata: { userUid: currentUser.uid, snapshotId: snapId },
        });
        storedInline = '';
      }

      await env.DB.prepare(
        `INSERT INTO backup_snapshots (id, user_uid, label, project_count, deliverable_count, size_bytes, r2_key, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          snapId,
          currentUser.uid,
          formatStr(body.label || 'Cloud Snapshot', 120),
          Number(body.projectCount || 0),
          Number(body.deliverableCount || 0),
          sizeBytes,
          r2Key,
          storedInline,
          now
        )
        .run();

      const maxKeep = Math.max(1, Math.min(20, Number(body.maxKeep || 5)));
      const allSnaps = await env.DB.prepare(
        'SELECT id, r2_key FROM backup_snapshots WHERE user_uid = ? ORDER BY created_at DESC'
      )
        .bind(currentUser.uid)
        .all<{ id: string; r2_key: string | null }>();
      const excess = (allSnaps.results || []).slice(maxKeep);
      for (const old of excess) {
        if (old.r2_key) await env.STORAGE.delete(old.r2_key).catch(() => undefined);
        await env.DB.prepare('DELETE FROM backup_snapshots WHERE id = ?').bind(old.id).run();
      }

      return jsonResponse({
        ok: true,
        snapshot: {
          id: snapId,
          createdAt: now,
          label: formatStr(body.label || 'Cloud Snapshot', 120),
          projectCount: Number(body.projectCount || 0),
          deliverableCount: Number(body.deliverableCount || 0),
          sizeBytes,
          dataJson,
        },
      });
    }

    if (method === 'DELETE' && parts[0] === 'api' && parts[1] === 'backups' && parts[2]) {
      const snapId = parts[2];
      const existing = await env.DB.prepare(
        'SELECT id, r2_key FROM backup_snapshots WHERE id = ? AND user_uid = ? LIMIT 1'
      )
        .bind(snapId, currentUser.uid)
        .first<{ id: string; r2_key: string | null }>();
      if (!existing) return errorResponse('Snapshot not found.', 404);
      if (existing.r2_key) await env.STORAGE.delete(existing.r2_key).catch(() => undefined);
      await env.DB.prepare('DELETE FROM backup_snapshots WHERE id = ?').bind(snapId).run();
      return jsonResponse({ ok: true });
    }

    if (method === 'DELETE' && pathname === '/api/backups') {
      const all = await env.DB.prepare('SELECT id, r2_key FROM backup_snapshots WHERE user_uid = ?')
        .bind(currentUser.uid)
        .all<{ id: string; r2_key: string | null }>();
      const keys = (all.results || []).map((r) => r.r2_key).filter((k): k is string => Boolean(k));
      if (keys.length > 0) await env.STORAGE.delete(keys).catch(() => undefined);
      await env.DB.prepare('DELETE FROM backup_snapshots WHERE user_uid = ?').bind(currentUser.uid).run();
      return jsonResponse({ ok: true });
    }

    if (method === 'POST' && pathname === '/api/workspace/restore') {
      if (!isGlobalAdminUser(currentUser) && !currentUser.permissions.canCreateProject) {
        return errorResponse('Only Administrators or Project Creators may restore workspace backups.', 403);
      }
      const body = await parseJsonBody<{ projects?: Array<Record<string, unknown>> }>(request);
      const rawProjects = Array.isArray(body.projects) ? body.projects : [];
      if (rawProjects.length === 0) {
        return errorResponse('No projects found in restore payload.', 400);
      }

      const now = new Date().toISOString();
      const stmts: D1PreparedStatement[] = [];
      let totalDeliverables = 0;

      for (const proj of rawProjects) {
        const pid = isValidId(proj.id) ? proj.id : randomIdHex(12);
        const code = formatStr(proj.code || 'PROJ', 32).toUpperCase() || 'PROJ';
        const rows = Array.isArray(proj.rows) ? (proj.rows as Array<Record<string, unknown>>) : [];
        const auditLog = Array.isArray(proj.auditLog) ? (proj.auditLog as Array<Record<string, unknown>>) : [];
        const issued = rows.filter((r) => ['shared', 'published', 'accepted'].includes(String(r.status || '').toLowerCase())).length;
        totalDeliverables += rows.length;

        stmts.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO projects (
               id, org_id, name, code, environment, client_name, information_manager, standard,
               owner_uid, project_wise_json, deliverable_count, issued_count, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            pid,
            currentUser.orgId,
            formatStr(proj.name || code, 200),
            code,
            proj.environment === 'testing' ? 'testing' : 'production',
            formatStr(proj.clientName, 160),
            formatStr(proj.informationManager, 160),
            formatStr(proj.standard || 'ISO 19650-2:2018 (National Annex)', 120),
            currentUser.uid,
            JSON.stringify(proj.projectWise || {}),
            rows.length,
            issued,
            now,
            now
          )
        );

        stmts.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO project_members (
               id, project_id, user_email, user_id, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`
          ).bind(
            `${pid}__${emailToKey(currentUser.email)}`,
            pid,
            currentUser.email,
            currentUser.uid,
            currentUser.role,
            currentUser.enterpriseRole,
            JSON.stringify(currentUser.permissions),
            now,
            now
          )
        );

        const codeLists = (proj.codeLists && typeof proj.codeLists === 'object' ? proj.codeLists : {}) as Record<string, unknown>;
        for (const key of NAMING_KEYS) {
          const vals = Array.isArray(codeLists[key]) ? codeLists[key] : [];
          stmts.push(
            env.DB.prepare(
              `INSERT OR REPLACE INTO naming_conventions (id, project_id, container_key, code_values_json, updated_at)
               VALUES (?, ?, ?, ?, ?)`
            ).bind(`${pid}__${key}`, pid, key, JSON.stringify(vals), now)
          );
        }

        stmts.push(env.DB.prepare('DELETE FROM deliverables WHERE project_id = ?').bind(pid));
        for (const row of rows) {
          stmts.push(buildDeliverableInsertStmt(env.DB, pid, currentUser.uid, row, now));
        }

        for (const entry of auditLog.slice(0, 200)) {
          stmts.push(buildAuditInsertStmt(env.DB, pid, currentUser.uid, entry, currentUser.name, currentUser.role));
        }
      }

      await runD1BatchChunked(env.DB, stmts);
      return jsonResponse({ ok: true, restoredProjects: rawProjects.length, restoredDeliverables: totalDeliverables });
    }

    if (method === 'POST' && pathname === '/api/workspace/testing-demo/seed') {
      if (!isGlobalAdminUser(currentUser) && !currentUser.permissions.canCreateProject) {
        return errorResponse('Only Administrators or Project Creators may seed the Testing Sandbox.', 403);
      }
      const existing = await env.DB.prepare(
        "SELECT id FROM projects WHERE org_id = ? AND environment = 'testing' LIMIT 1"
      )
        .bind(currentUser.orgId)
        .first<{ id: string }>();
      if (existing) {
        return jsonResponse({ ok: true, seeded: false, message: 'Testing Sandbox already contains projects.' });
      }
      const body = await parseJsonBody<{ demoProjects?: Array<Record<string, unknown>> }>(request);
      const demoProjects = Array.isArray(body.demoProjects) ? body.demoProjects : [];
      if (demoProjects.length === 0) {
        return jsonResponse({ ok: true, seeded: false });
      }
      // Reuse restore logic for clean atomic seed
      const now = new Date().toISOString();
      const stmts: D1PreparedStatement[] = [];
      for (const proj of demoProjects) {
        const pid = isValidId(proj.id) ? proj.id : `test_${randomIdHex(8)}`;
        const code = formatStr(proj.code || 'DEMO', 32).toUpperCase();
        const rows = Array.isArray(proj.rows) ? (proj.rows as Array<Record<string, unknown>>) : [];
        stmts.push(
          env.DB.prepare(
            `INSERT INTO projects (
               id, org_id, name, code, environment, client_name, information_manager, standard,
               owner_uid, project_wise_json, deliverable_count, issued_count, created_at, updated_at
             ) VALUES (?, ?, ?, ?, 'testing', ?, ?, ?, ?, '{}', ?, 0, ?, ?)`
          ).bind(
            pid,
            currentUser.orgId,
            formatStr(proj.name || code, 200),
            code,
            formatStr(proj.clientName || "Nicholas O'Dwyer Sandbox", 160),
            formatStr(proj.informationManager || currentUser.name, 160),
            formatStr(proj.standard || 'ISO 19650-2:2018 (National Annex)', 120),
            currentUser.uid,
            rows.length,
            now,
            now
          )
        );
        stmts.push(
          env.DB.prepare(
            `INSERT INTO project_members (
               id, project_id, user_email, user_id, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`
          ).bind(
            `${pid}__${emailToKey(currentUser.email)}`,
            pid,
            currentUser.email,
            currentUser.uid,
            currentUser.role,
            currentUser.enterpriseRole,
            JSON.stringify(currentUser.permissions),
            now,
            now
          )
        );
        for (const row of rows) {
          stmts.push(buildDeliverableInsertStmt(env.DB, pid, currentUser.uid, row, now));
        }
      }
      await runD1BatchChunked(env.DB, stmts);
      return jsonResponse({ ok: true, seeded: true, count: demoProjects.length });
    }

    if (method === 'POST' && pathname === '/api/workspace/testing-demo/reset') {
      if (!isGlobalAdminUser(currentUser) && !currentUser.permissions.canManageSettings) {
        return errorResponse('Only Administrators or Settings Managers may reset the Testing Sandbox.', 403);
      }
      await env.DB.prepare("DELETE FROM projects WHERE org_id = ? AND environment = 'testing'")
        .bind(currentUser.orgId)
        .run();
      return jsonResponse({ ok: true });
    }

    // -----------------------------------------------------------------------
    // 4. Projects CRUD & Members & Naming Conventions
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/projects') {
      const projects = await hydrateProjectsForUser(env.DB, currentUser);
      return jsonResponse({ ok: true, projects });
    }

    if (method === 'POST' && pathname === '/api/projects') {
      if (!isGlobalAdminUser(currentUser) && !currentUser.permissions.canCreateProject) {
        return errorResponse('You do not have permission to create projects.', 403);
      }
      const body = await parseJsonBody<{
        id?: string;
        name?: string;
        code?: string;
        environment?: string;
        clientName?: string;
        informationManager?: string;
        standard?: string;
        codeLists?: Record<string, string[]>;
        rows?: Array<Record<string, unknown>>;
        memberEmails?: string[];
      }>(request);

      const code = formatStr(body.code || '', 32).trim().toUpperCase();
      const name = formatStr(body.name || code, 200).trim();
      if (!code || !name) {
        return errorResponse('Project Name and Project Code are required.', 400);
      }

      const projectId = isValidId(body.id) ? body.id : randomIdHex(12);
      const envType = body.environment === 'testing' ? 'testing' : 'production';
      const now = new Date().toISOString();
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const issued = rows.filter((r) => ['shared', 'published', 'accepted'].includes(String(r.status || '').toLowerCase())).length;

      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          `INSERT INTO projects (
             id, org_id, name, code, environment, client_name, information_manager, standard,
             owner_uid, project_wise_json, deliverable_count, issued_count, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)`
        ).bind(
          projectId,
          currentUser.orgId,
          name,
          code,
          envType,
          formatStr(body.clientName, 160),
          formatStr(body.informationManager || currentUser.name, 160),
          formatStr(body.standard || 'ISO 19650-2:2018 (National Annex)', 120),
          currentUser.uid,
          rows.length,
          issued,
          now,
          now
        ),
        env.DB.prepare(
          `INSERT OR REPLACE INTO project_members (
             id, project_id, user_email, user_id, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`
        ).bind(
          `${projectId}__${emailToKey(currentUser.email)}`,
          projectId,
          currentUser.email,
          currentUser.uid,
          currentUser.role,
          currentUser.enterpriseRole,
          JSON.stringify(currentUser.permissions),
          now,
          now
        ),
      ];

      // Auto-add bootstrap admin & any requested memberEmails
      const bootstrapEmail = getBootstrapAdminEmail(env);
      const extraEmails = new Set<string>([bootstrapEmail, ...(Array.isArray(body.memberEmails) ? body.memberEmails.map((e) => String(e).toLowerCase()) : [])]);
      extraEmails.delete(currentUser.email);
      for (const em of extraEmails) {
        if (!em || !em.includes('@')) continue;
        const isBoot = em === bootstrapEmail;
        const role: LegacyUserRole = isBoot ? 'Administrator' : 'Contributor';
        const entRole: EnterpriseRole = isBoot ? 'System Administrator' : 'Task Team Member';
        stmts.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO project_members (
               id, project_id, user_email, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
          ).bind(
            `${projectId}__${emailToKey(em)}`,
            projectId,
            em,
            role,
            entRole,
            isBoot ? 1 : 0,
            JSON.stringify(defaultPermissionsForRole(role, entRole)),
            now,
            now
          )
        );
      }

      const codeLists = body.codeLists && typeof body.codeLists === 'object' ? body.codeLists : {};
      for (const key of NAMING_KEYS) {
        const vals = Array.isArray(codeLists[key]) ? codeLists[key] : key === 'project' ? [code] : [];
        stmts.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO naming_conventions (id, project_id, container_key, code_values_json, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          ).bind(`${projectId}__${key}`, projectId, key, JSON.stringify(vals), now)
        );
      }

      for (const row of rows) {
        stmts.push(buildDeliverableInsertStmt(env.DB, projectId, currentUser.uid, row, now));
      }

      await runD1BatchChunked(env.DB, stmts);
      const hydrated = (await hydrateProjectsForUser(env.DB, currentUser)).find((p) => p.id === projectId);
      return jsonResponse({ ok: true, project: hydrated || { id: projectId, name, code } }, 201);
    }

    // -----------------------------------------------------------------------
    // 5. Project-Scoped Endpoints: /api/projects/:projectId/...
    // -----------------------------------------------------------------------
    if (parts[0] === 'api' && parts[1] === 'projects' && parts[2]) {
      const projectId = parts[2];
      const sub = parts[3] || '';

      const { access, error } = await requireMemberAccess(env, currentUser, projectId);
      if (error || !access) return error!;

      if (!sub && method === 'PATCH') {
        if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canManageSettings) {
          return errorResponse('Only Project Managers or Administrators may edit project details.', 403);
        }
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const existing = await env.DB.prepare('SELECT * FROM projects WHERE id = ? LIMIT 1')
          .bind(projectId)
          .first<Record<string, unknown>>();
        if (!existing) return errorResponse('Project not found.', 404);

        const nextName = body.name !== undefined ? formatStr(body.name, 200).trim() : String(existing.name);
        const nextCode = body.code !== undefined ? formatStr(body.code, 32).trim().toUpperCase() : String(existing.code);
        const nextClient = body.clientName !== undefined ? formatStr(body.clientName, 160) : String(existing.client_name || '');
        const nextIm = body.informationManager !== undefined ? formatStr(body.informationManager, 160) : String(existing.information_manager || '');
        const nextStd = body.standard !== undefined ? formatStr(body.standard, 120) : String(existing.standard || '');
        const now = new Date().toISOString();

        await env.DB.prepare(
          `UPDATE projects SET name = ?, code = ?, client_name = ?, information_manager = ?, standard = ?, updated_at = ?
           WHERE id = ?`
        )
          .bind(nextName, nextCode, nextClient, nextIm, nextStd, now, projectId)
          .run();

        return jsonResponse({ ok: true });
      }

      if (!sub && method === 'DELETE') {
        if (!access.isGlobalAdmin && !access.isOwner) {
          return errorResponse('Only the project owner or an Administrator may delete this project.', 403);
        }
        const filesRes = await env.DB.prepare('SELECT r2_key FROM stored_files WHERE project_id = ?')
          .bind(projectId)
          .all<{ r2_key: string }>();
        const r2Keys = (filesRes.results || []).map((f) => f.r2_key).filter(Boolean);
        if (r2Keys.length > 0) {
          await env.STORAGE.delete(r2Keys).catch(() => undefined);
        }
        await env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(projectId).run();
        return jsonResponse({ ok: true });
      }

      if (sub === 'code-lists' && method === 'PUT') {
        if (!access.canManageCde && !access.permissions.canEditDeliverables) {
          return errorResponse('Insufficient permissions to update project naming code lists.', 403);
        }
        const body = await parseJsonBody<{ codeLists?: Record<string, string[]> }>(request);
        const codeLists = body.codeLists && typeof body.codeLists === 'object' ? body.codeLists : {};
        const now = new Date().toISOString();
        const stmts = NAMING_KEYS.map((key) =>
          env.DB.prepare(
            `INSERT OR REPLACE INTO naming_conventions (id, project_id, container_key, code_values_json, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          ).bind(
            `${projectId}__${key}`,
            projectId,
            key,
            JSON.stringify(Array.isArray(codeLists[key]) ? codeLists[key] : []),
            now
          )
        );
        await runD1BatchChunked(env.DB, stmts);
        await env.DB.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').bind(now, projectId).run();
        return jsonResponse({ ok: true });
      }

      if (sub === 'projectwise-legacy' && method === 'PUT') {
        if (!access.canManageCde) {
          return errorResponse('Only Administrators or Project Managers may update ProjectWise settings.', 403);
        }
        const body = await parseJsonBody<{ projectWise?: Record<string, unknown> }>(request);
        await env.DB.prepare('UPDATE projects SET project_wise_json = ?, updated_at = ? WHERE id = ?')
          .bind(JSON.stringify(body.projectWise || {}), new Date().toISOString(), projectId)
          .run();
        return jsonResponse({ ok: true });
      }

      if (sub === 'members' && parts[4] && method === 'PUT') {
        if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canManageSettings) {
          return errorResponse('Only Administrators or Project Managers may modify project member access.', 403);
        }
        const body = await parseJsonBody<{
          email?: string;
          enabled?: boolean;
          role?: string;
          enterpriseRole?: string;
          permissions?: UserPermissions;
        }>(request);
        const targetEmail = String(body.email || '').trim().toLowerCase();
        if (!targetEmail || !targetEmail.includes('@')) {
          return errorResponse('Valid member email is required.', 400);
        }
        const requestedEnt = body.enterpriseRole ? normalizeEnterpriseRole(body.enterpriseRole) : undefined;
        const role = requestedEnt ? enterpriseToLegacyRole(requestedEnt) : normalizeLegacyRole(body.role);
        const enterpriseRole = requestedEnt || normalizeEnterpriseRole(undefined, role);
        const perms = sanitizePermissions(body.permissions, role, enterpriseRole);

        const userRow = await env.DB.prepare('SELECT uid, role, enterprise_role FROM users WHERE LOWER(email) = ? LIMIT 1')
          .bind(targetEmail)
          .first<{ uid: string; role: string; enterprise_role: string }>();

        const targetIsGlobalAdmin =
          userRow &&
          (userRow.role === 'Administrator' ||
            userRow.enterprise_role === 'System Administrator' ||
            userRow.enterprise_role === 'Organisation Administrator');

        if (!access.isGlobalAdmin) {
          if (targetIsGlobalAdmin) {
            return errorResponse('Only Workspace Administrators may modify Administrator permissions.', 403);
          }
          if (
            role === 'Administrator' ||
            enterpriseRole === 'System Administrator' ||
            enterpriseRole === 'Organisation Administrator'
          ) {
            return errorResponse('Only Workspace Administrators may grant Administrator roles.', 403);
          }
        }

        const enabled = body.enabled !== false ? 1 : 0;
        const isPm = enabled && (role === 'Project Manager' || role === 'Administrator') ? 1 : 0;
        const now = new Date().toISOString();

        await env.DB.prepare(
          `INSERT OR REPLACE INTO project_members (
             id, project_id, user_email, user_id, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            `${projectId}__${emailToKey(targetEmail)}`,
            projectId,
            targetEmail,
            userRow?.uid || null,
            role,
            enterpriseRole,
            enabled,
            isPm,
            JSON.stringify(perms),
            now,
            now
          )
          .run();

        await env.DB.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').bind(now, projectId).run();
        return jsonResponse({ ok: true });
      }

      if (sub === 'sync-token' && method === 'GET') {
        const [proj, deliv, audit, presence, cde] = await Promise.all([
          env.DB.prepare('SELECT updated_at FROM projects WHERE id = ? LIMIT 1').bind(projectId).first<{ updated_at: string }>(),
          env.DB.prepare('SELECT COUNT(*) AS cnt, MAX(updated_at) AS max_ts FROM deliverables WHERE project_id = ?')
            .bind(projectId)
            .first<{ cnt: number; max_ts: string | null }>(),
          env.DB.prepare('SELECT MAX(created_at) AS max_ts FROM audit_logs WHERE project_id = ?')
            .bind(projectId)
            .first<{ max_ts: string | null }>(),
          env.DB.prepare('SELECT COUNT(*) AS cnt FROM project_presence WHERE project_id = ? AND updated_at_ms >= ?')
            .bind(projectId, Date.now() - 2 * 60_000)
            .first<{ cnt: number }>(),
          env.DB.prepare('SELECT updated_at FROM cde_configs WHERE project_id = ? LIMIT 1')
            .bind(projectId)
            .first<{ updated_at: string }>(),
        ]);

        return jsonResponse({
          ok: true,
          token: [
            proj?.updated_at || '',
            deliv?.cnt || 0,
            deliv?.max_ts || '',
            audit?.max_ts || '',
            presence?.cnt || 0,
            cde?.updated_at || '',
          ].join('|'),
        });
      }

      // ---- Deliverables ----
      if (sub === 'deliverables') {
        const deliverableId = parts[4];

        if (!deliverableId && method === 'GET') {
          const rowsRes = await env.DB.prepare(
            'SELECT * FROM deliverables WHERE project_id = ? ORDER BY sequence ASC, created_at ASC'
          )
            .bind(projectId)
            .all<Record<string, unknown>>();
          return jsonResponse({
            ok: true,
            deliverables: (rowsRes.results || []).map(formatDeliverableRow),
          });
        }

        if (deliverableId === 'batch' && method === 'POST') {
          if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canAddDeliverables) {
            return errorResponse('Missing permission to add deliverables to this project.', 403);
          }
          const body = await parseJsonBody<{
            deliverables?: Array<Record<string, unknown>>;
            auditEntries?: Array<Record<string, unknown>>;
          }>(request);
          const list = Array.isArray(body.deliverables) ? body.deliverables : [];
          const audits = Array.isArray(body.auditEntries) ? body.auditEntries : [];
          if (list.length === 0) return jsonResponse({ ok: true, count: 0 });

          const now = new Date().toISOString();
          const stmts: D1PreparedStatement[] = [];
          for (const d of list) {
            stmts.push(buildDeliverableInsertStmt(env.DB, projectId, currentUser.uid, d, now));
          }
          for (const a of audits) {
            stmts.push(buildAuditInsertStmt(env.DB, projectId, currentUser.uid, a, currentUser.name, currentUser.role));
          }
          await runD1BatchChunked(env.DB, stmts);
          await recalculateProjectCounters(env.DB, projectId);
          return jsonResponse({ ok: true, count: list.length }, 201);
        }

        if (deliverableId === 'import' && method === 'POST') {
          if (
            !access.isGlobalAdmin &&
            !access.isOwner &&
            !access.isProjectManager &&
            !(
              access.permissions.canImportExport &&
              (access.permissions.canAddDeliverables || access.permissions.canEditDeliverables)
            )
          ) {
            return errorResponse('Missing permission to import deliverables into this project.', 403);
          }
          const body = await parseJsonBody<{
            deliverables?: Array<Record<string, unknown>>;
            mode?: 'append' | 'replace';
            auditEntry?: Record<string, unknown>;
            auditEntries?: Array<Record<string, unknown>>;
          }>(request);
          const list = Array.isArray(body.deliverables) ? body.deliverables : [];
          const mode = body.mode === 'replace' ? 'replace' : 'append';
          const now = new Date().toISOString();
          const stmts: D1PreparedStatement[] = [];

          if (mode === 'replace') {
            stmts.push(env.DB.prepare('DELETE FROM deliverables WHERE project_id = ?').bind(projectId));
          }
          for (const d of list) {
            stmts.push(buildDeliverableInsertStmt(env.DB, projectId, currentUser.uid, d, now));
          }
          if (body.auditEntry) {
            stmts.push(buildAuditInsertStmt(env.DB, projectId, currentUser.uid, body.auditEntry, currentUser.name, currentUser.role));
          }
          if (Array.isArray(body.auditEntries)) {
            for (const entry of body.auditEntries.slice(0, 100)) {
              stmts.push(buildAuditInsertStmt(env.DB, projectId, currentUser.uid, entry, currentUser.name, currentUser.role));
            }
          }
          await runD1BatchChunked(env.DB, stmts);
          await recalculateProjectCounters(env.DB, projectId);
          return jsonResponse({ ok: true, count: list.length, mode });
        }

        if (deliverableId && isValidId(deliverableId) && method === 'PATCH') {
          if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canEditDeliverables) {
            return errorResponse('Missing permission to edit deliverables in this project.', 403);
          }
          const body = await parseJsonBody<{
            patch?: Record<string, unknown>;
            auditEntry?: Record<string, unknown>;
          }>(request);
          const patch = body.patch || {};
          const existing = await env.DB.prepare('SELECT * FROM deliverables WHERE id = ? AND project_id = ? LIMIT 1')
            .bind(deliverableId, projectId)
            .first<Record<string, unknown>>();
          if (!existing) return errorResponse('Deliverable not found.', 404);

          const merged = { ...formatDeliverableRow(existing), ...patch, _id: deliverableId };
          const now = new Date().toISOString();
          const stmts: D1PreparedStatement[] = [
            buildDeliverableInsertStmt(env.DB, projectId, String(existing.owner_uid || currentUser.uid), merged, now),
          ];
          if (body.auditEntry) {
            stmts.push(buildAuditInsertStmt(env.DB, projectId, currentUser.uid, body.auditEntry, currentUser.name, currentUser.role));
          }
          await runD1BatchChunked(env.DB, stmts);
          await recalculateProjectCounters(env.DB, projectId);
          return jsonResponse({ ok: true, deliverable: merged });
        }

        if (deliverableId && isValidId(deliverableId) && method === 'DELETE') {
          if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canDeleteDeliverables) {
            return errorResponse('Missing permission to delete deliverables from this project.', 403);
          }
          const body = await parseJsonBody<{ auditEntry?: Record<string, unknown> }>(request).catch(() => ({} as { auditEntry?: Record<string, unknown> }));
          const filesRes = await env.DB.prepare('SELECT r2_key FROM stored_files WHERE project_id = ? AND deliverable_id = ?')
            .bind(projectId, deliverableId)
            .all<{ r2_key: string }>();
          const r2Keys = (filesRes.results || []).map((f) => f.r2_key).filter(Boolean);
          if (r2Keys.length > 0) await env.STORAGE.delete(r2Keys).catch(() => undefined);

          const stmts: D1PreparedStatement[] = [
            env.DB.prepare('DELETE FROM stored_files WHERE project_id = ? AND deliverable_id = ?').bind(projectId, deliverableId),
            env.DB.prepare('DELETE FROM deliverables WHERE id = ? AND project_id = ?').bind(deliverableId, projectId),
          ];
          if (body.auditEntry) {
            stmts.push(buildAuditInsertStmt(env.DB, projectId, currentUser.uid, body.auditEntry, currentUser.name, currentUser.role));
          }
          await runD1BatchChunked(env.DB, stmts);
          await recalculateProjectCounters(env.DB, projectId);
          return jsonResponse({ ok: true });
        }

        if (!deliverableId && method === 'DELETE') {
          if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canDeleteDeliverables) {
            return errorResponse('Missing permission to clear project deliverables.', 403);
          }
          const body = await parseJsonBody<{ auditEntry?: Record<string, unknown> }>(request).catch(() => ({} as { auditEntry?: Record<string, unknown> }));
          const stmts: D1PreparedStatement[] = [
            env.DB.prepare('DELETE FROM deliverables WHERE project_id = ?').bind(projectId),
          ];
          if (body.auditEntry) {
            stmts.push(buildAuditInsertStmt(env.DB, projectId, currentUser.uid, body.auditEntry, currentUser.name, currentUser.role));
          }
          await runD1BatchChunked(env.DB, stmts);
          await recalculateProjectCounters(env.DB, projectId);
          return jsonResponse({ ok: true });
        }
      }

      // ---- Audit Logs ----
      if (sub === 'audit-logs') {
        if (method === 'GET') {
          const logsRes = await env.DB.prepare(
            'SELECT * FROM audit_logs WHERE project_id = ? ORDER BY timestamp DESC LIMIT 250'
          )
            .bind(projectId)
            .all<Record<string, unknown>>();
          const logs = (logsRes.results || []).map((r) => ({
            id: String(r.id),
            timestamp: String(r.timestamp),
            user: String(r.user_name),
            userRole: normalizeLegacyRole(r.user_role),
            action: r.action as 'added' | 'edited' | 'deleted',
            deliverableId: r.deliverable_id ? String(r.deliverable_id) : undefined,
            documentNumber: String(r.document_number || ''),
            description: r.description ? String(r.description) : undefined,
            field: r.field_name ? String(r.field_name) : undefined,
            oldValue: r.old_value ? String(r.old_value) : undefined,
            newValue: r.new_value ? String(r.new_value) : undefined,
            summary: String(r.summary || ''),
          }));
          return jsonResponse({ ok: true, logs });
        }
        if (method === 'DELETE') {
          if (!access.isGlobalAdmin && !access.isOwner && !access.isProjectManager && !access.permissions.canManageSettings) {
            return errorResponse('Only Administrators or Project Managers may clear audit logs.', 403);
          }
          await env.DB.prepare('DELETE FROM audit_logs WHERE project_id = ?').bind(projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      // ---- Presence ----
      if (sub === 'presence') {
        if (method === 'GET') {
          const cutoff = Date.now() - 2 * 60_000;
          const res = await env.DB.prepare(
            'SELECT * FROM project_presence WHERE project_id = ? AND updated_at_ms >= ?'
          )
            .bind(projectId, cutoff)
            .all<Record<string, unknown>>();
          const collaborators = (res.results || []).map((r) => ({
            uid: String(r.user_uid),
            projectId: String(r.project_id),
            displayName: String(r.display_name),
            role: normalizeLegacyRole(r.role),
            activeTab: String(r.active_tab || 'midp'),
            updatedAtMs: Number(r.updated_at_ms || 0),
          }));
          return jsonResponse({ ok: true, collaborators });
        }
        if (method === 'PUT') {
          const body = await parseJsonBody<{ activeTab?: string }>(request);
          await env.DB.prepare(
            `INSERT OR REPLACE INTO project_presence (project_id, user_uid, display_name, role, active_tab, updated_at_ms)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
            .bind(
              projectId,
              currentUser.uid,
              currentUser.name,
              access.effectiveRole,
              formatStr(body.activeTab || 'midp', 40),
              Date.now()
            )
            .run();
          return jsonResponse({ ok: true });
        }
        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM project_presence WHERE project_id = ? AND user_uid = ?')
            .bind(projectId, currentUser.uid)
            .run();
          return jsonResponse({ ok: true });
        }
      }

      // ---- ISO 19650 Relational Modules (Plans, Ref Codes, Resp Matrix, Info Reqs, Milestones, BEP, Risks) ----
      if (sub === 'plans') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM information_delivery_plans WHERE project_id = ? ORDER BY created_at DESC')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canWriteDeliverables) return errorResponse('Write permission required.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT OR REPLACE INTO information_delivery_plans (id, project_id, plan_type, code, name, task_team, revision, status, owner_email, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, projectId, b.planType === 'TIDP' ? 'TIDP' : 'MIDP',
            formatStr(b.code || 'MIDP-01', 64), formatStr(b.name || 'Master Information Delivery Plan', 200),
            formatStr(b.taskTeam, 120), formatStr(b.revision || 'P01', 32), formatStr(b.status || 'Active', 40),
            currentUser.email, now, now
          ).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde && !access.permissions.canDeleteDeliverables) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM information_delivery_plans WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'reference-codes') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM reference_codes WHERE project_id = ? ORDER BY sort_order ASC')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          const cat = ['revision', 'status', 'purpose', 'acceptance', 'workstage'].includes(String(b.codeCategory))
            ? String(b.codeCategory)
            : 'status';
          await env.DB.prepare(
            `INSERT OR REPLACE INTO reference_codes (id, project_id, code_category, code, label, description, sort_order, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
          ).bind(id, projectId, cat, formatStr(b.code, 40), formatStr(b.label, 120), formatStr(b.description, 400), Number(b.sortOrder || 0), new Date().toISOString()).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM reference_codes WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'responsibility-matrix') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM responsibility_matrix WHERE project_id = ?')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canWriteDeliverables) return errorResponse('Write permission required.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          await env.DB.prepare(
            `INSERT OR REPLACE INTO responsibility_matrix (id, project_id, deliverable_id, discipline, originator, task_team, responsible_role, raci_json, notes, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, projectId, isValidId(b.deliverableId) ? b.deliverableId : null,
            formatStr(b.discipline, 80), formatStr(b.originator, 80), formatStr(b.taskTeam, 120),
            formatStr(b.responsibleRole, 80), JSON.stringify(b.raci || {}), formatStr(b.notes, 400), new Date().toISOString()
          ).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM responsibility_matrix WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'information-requirements') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM information_requirements WHERE project_id = ? ORDER BY req_type, code')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          const reqType = ['OIR', 'PIR', 'AIR', 'EIR'].includes(String(b.reqType)) ? String(b.reqType) : 'EIR';
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT OR REPLACE INTO information_requirements (id, project_id, req_type, code, title, description, owner_role, milestone_id, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, projectId, reqType, formatStr(b.code || `${reqType}-01`, 64), formatStr(b.title, 200),
            formatStr(b.description, 1000), formatStr(b.ownerRole, 80), formatStr(b.milestoneId, 128),
            formatStr(b.status || 'Active', 40), now, now
          ).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM information_requirements WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'milestones') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM project_milestones WHERE project_id = ? ORDER BY due_date ASC')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT OR REPLACE INTO project_milestones (id, project_id, code, title, workstage, due_date, status, description, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, projectId, formatStr(b.code || 'MS-01', 64), formatStr(b.title, 200),
            formatStr(b.workstage, 120), formatStr(b.dueDate, 40), formatStr(b.status || 'Planned', 40),
            formatStr(b.description, 600), now, now
          ).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM project_milestones WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'bep') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM bim_execution_plans WHERE project_id = ? ORDER BY updated_at DESC')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT OR REPLACE INTO bim_execution_plans (id, project_id, title, version, status, eir_reference, common_data_environment, standards_json, sections_json, author_email, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, projectId, formatStr(b.title || 'BIM Execution Plan', 200), formatStr(b.version || '1.0', 32),
            formatStr(b.status || 'Draft', 40), formatStr(b.eirReference, 160),
            formatStr(b.commonDataEnvironment || 'Bentley ProjectWise', 160),
            JSON.stringify(b.standards || ['ISO 19650-2']), JSON.stringify(b.sections || {}),
            currentUser.email, now, now
          ).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM bim_execution_plans WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'risks') {
        if (method === 'GET') {
          const r = await env.DB.prepare('SELECT * FROM risk_registers WHERE project_id = ? ORDER BY risk_code ASC')
            .bind(projectId).all<Record<string, unknown>>();
          return jsonResponse({ ok: true, items: r.results || [] });
        }
        if (method === 'POST') {
          if (!access.canWriteDeliverables) return errorResponse('Write permission required.', 403);
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(b.id) ? b.id : randomIdHex(10);
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT OR REPLACE INTO risk_registers (id, project_id, risk_code, title, category, likelihood, impact, mitigation, owner_email, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, projectId, formatStr(b.riskCode || 'RSK-01', 64), formatStr(b.title, 200),
            formatStr(b.category || 'Information Delivery', 80), formatStr(b.likelihood || 'Medium', 40),
            formatStr(b.impact || 'Medium', 40), formatStr(b.mitigation, 1000),
            formatStr(b.ownerEmail || currentUser.email, 160), formatStr(b.status || 'Open', 40), now, now
          ).run();
          return jsonResponse({ ok: true, id }, 201);
        }
        if (method === 'DELETE' && parts[4]) {
          if (!access.canManageCde) return errorResponse('Permission denied.', 403);
          await env.DB.prepare('DELETE FROM risk_registers WHERE id = ? AND project_id = ?').bind(parts[4], projectId).run();
          return jsonResponse({ ok: true });
        }
      }

      // ---- Project Stored Files List ----
      if (sub === 'files' && method === 'GET') {
        const category = url.searchParams.get('category');
        const deliverableId = url.searchParams.get('deliverableId');
        let querySql = 'SELECT * FROM stored_files WHERE project_id = ?';
        const bindings: unknown[] = [projectId];
        if (category && ALLOWED_FILE_CATEGORIES.has(category)) {
          querySql += ' AND category = ?';
          bindings.push(category);
        }
        if (deliverableId && isValidId(deliverableId)) {
          querySql += ' AND deliverable_id = ?';
          bindings.push(deliverableId);
        }
        querySql += ' ORDER BY created_at DESC LIMIT 250';
        const r = await env.DB.prepare(querySql).bind(...bindings).all<Record<string, unknown>>();
        const files = (r.results || []).map((f) => ({
          id: String(f.id),
          projectId: String(f.project_id),
          deliverableId: f.deliverable_id ? String(f.deliverable_id) : undefined,
          category: String(f.category),
          r2Key: String(f.r2_key),
          fileName: String(f.file_name),
          contentType: String(f.content_type),
          sizeBytes: Number(f.size_bytes || 0),
          sha256: String(f.sha256 || ''),
          uploadedByEmail: String(f.uploaded_by_email),
          downloadUrl: `/api/files/${f.id}/download`,
          createdAt: String(f.created_at),
          updatedAt: String(f.updated_at),
        }));
        return jsonResponse({ ok: true, files });
      }

      // ---- External Integrations (SharePoint, Teams, ACC, PowerBI, Gemini, ProjectWise) ----
      if (sub === 'integrations') {
        const provider = parts[4];
        if (!provider && method === 'GET') {
          const rows = await env.DB.prepare('SELECT * FROM external_integrations WHERE project_id = ?')
            .bind(projectId)
            .all<Record<string, unknown>>();
          const integrations = (rows.results || []).map((row) => ({
            id: String(row.id),
            projectId: String(row.project_id),
            provider: String(row.provider),
            enabled: Boolean(row.enabled),
            authMethod: String(row.auth_method || 'oauth2'),
            config: parseJsonSafe<Record<string, unknown>>(row.config_json, {}),
            hasSavedCredentials: Boolean(row.has_saved_credentials),
            status: String(row.status || 'configuration_required'),
            lastSyncAt: String(row.last_sync_at || ''),
            nextSyncAt: String(row.next_sync_at || ''),
            lastTestedAt: String(row.last_tested_at || ''),
            lastError: String(row.last_error || ''),
            updatedAt: String(row.updated_at || ''),
          }));
          return jsonResponse({
            ok: true,
            integrations,
            serverGeminiConfigured: Boolean(env.GEMINI_API_KEY),
          });
        }

        if (provider && EXTERNAL_PROVIDERS.has(provider)) {
          if (method === 'PUT') {
            if (!access.canManageCde) {
              return errorResponse('Only Administrators or Project Managers may configure integrations.', 403);
            }
            const body = await parseJsonBody<{
              enabled?: boolean;
              authMethod?: string;
              config?: Record<string, unknown>;
              secrets?: Record<string, string>;
            }>(request);
            const secretKey = `ext:${projectId}:${provider}`;
            const hasNewSecrets = Boolean(
              body.secrets && Object.values(body.secrets).some((v) => typeof v === 'string' && v.trim().length > 0)
            );
            if (hasNewSecrets && body.secrets) {
              await saveVaultSecret(env, secretKey, { ...body.secrets, updatedAt: new Date().toISOString() });
            }
            const existingRow = await env.DB.prepare(
              'SELECT has_saved_credentials, status FROM external_integrations WHERE project_id = ? AND provider = ? LIMIT 1'
            )
              .bind(projectId, provider)
              .first<{ has_saved_credentials: number; status: string }>();

            const hasCreds = hasNewSecrets || Boolean(existingRow?.has_saved_credentials) || (provider === 'gemini' && Boolean(env.GEMINI_API_KEY));
            const configObj = body.config && typeof body.config === 'object' ? body.config : {};
            if (typeof configObj.endpointUrl === 'string' && configObj.endpointUrl.trim()) {
              validateExternalHttpUrl(configObj.endpointUrl);
            }
            const now = new Date().toISOString();
            const nextStatus = body.enabled === false ? 'disconnected' : hasCreds ? 'configured' : 'configuration_required';

            await env.DB.prepare(
              `INSERT OR REPLACE INTO external_integrations (
                 id, project_id, provider, enabled, auth_method, config_json, secret_ref,
                 has_saved_credentials, status, last_error, updated_by_uid, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`
            )
              .bind(
                `${projectId}__${provider}`,
                projectId,
                provider,
                body.enabled !== false ? 1 : 0,
                formatStr(body.authMethod || 'oauth2', 64),
                JSON.stringify(configObj),
                secretKey,
                hasCreds ? 1 : 0,
                nextStatus,
                currentUser.uid,
                now,
                now
              )
              .run();

            return jsonResponse({ ok: true, provider, hasSavedCredentials: hasCreds, status: nextStatus });
          }

          if (parts[5] === 'test' && method === 'POST') {
            if (!access.canManageCde) {
              return errorResponse('Only Administrators or Project Managers may test integrations.', 403);
            }
            const secretKey = `ext:${projectId}:${provider}`;
            const savedSecrets = await loadVaultSecret<Record<string, string>>(env, secretKey);
            const row = await env.DB.prepare(
              'SELECT config_json FROM external_integrations WHERE project_id = ? AND provider = ? LIMIT 1'
            )
              .bind(projectId, provider)
              .first<{ config_json: string }>();
            const configObj = parseJsonSafe<Record<string, unknown>>(row?.config_json, {});
            const now = new Date().toISOString();

            if (provider === 'gemini') {
              const apiKey = (savedSecrets?.apiKey || env.GEMINI_API_KEY || '').trim();
              if (!apiKey) {
                return jsonResponse({
                  ok: false,
                  status: 'configuration_required',
                  message: 'Set GEMINI_API_KEY in Cloudflare Workers Secrets or save a project Gemini API key.',
                });
              }
              const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, {
                signal: AbortSignal.timeout(8000),
              });
              const status = resp.ok ? 'connected' : 'error';
              const msg = resp.ok
                ? 'Gemini API server-side key verified successfully.'
                : `Gemini API returned HTTP ${resp.status}.`;
              await env.DB.prepare(
                'UPDATE external_integrations SET status = ?, last_tested_at = ?, last_error = ?, updated_at = ? WHERE project_id = ? AND provider = ?'
              )
                .bind(status, now, resp.ok ? '' : msg, now, projectId, provider)
                .run();
              return jsonResponse({ ok: resp.ok, status, message: msg, checkedAt: now });
            }

            const endpointUrl = String(configObj.endpointUrl || configObj.siteUrl || configObj.webhookUrl || '').trim();
            if (!endpointUrl) {
              return jsonResponse({
                ok: false,
                status: 'configuration_required',
                message: `Enter a valid HTTPS endpoint or tenant URL for ${provider} before testing.`,
              });
            }
            const parsed = validateExternalHttpUrl(endpointUrl);
            const hasCreds = Boolean(savedSecrets && Object.keys(savedSecrets).length > 0);
            const status = hasCreds ? 'configured' : 'configuration_required';
            await env.DB.prepare(
              'UPDATE external_integrations SET status = ?, last_tested_at = ?, last_error = ?, updated_at = ? WHERE project_id = ? AND provider = ?'
            )
              .bind(status, now, '', now, projectId, provider)
              .run();
            return jsonResponse({
              ok: hasCreds,
              status,
              message: hasCreds
                ? `${provider.toUpperCase()} endpoint (${parsed.hostname}) validated with encrypted server-side credentials.`
                : `Endpoint ${parsed.hostname} validated; add credentials to activate sync.`,
              checkedAt: now,
            });
          }

          if (!parts[5] && method === 'DELETE') {
            if (!access.canManageCde) return errorResponse('Permission denied.', 403);
            await deleteVaultSecret(env, `ext:${projectId}:${provider}`);
            await env.DB.prepare('DELETE FROM external_integrations WHERE project_id = ? AND provider = ?')
              .bind(projectId, provider)
              .run();
            return jsonResponse({ ok: true });
          }
        }
      }

      // ---- ProjectWise CDE State & Metadata Tables ----
      if (sub === 'cde-state' && method === 'GET') {
        const [cfgRow, docsRes, foldersRes, envsRes, mapRes, histRes, phRes, auditRes] = await Promise.all([
          env.DB.prepare('SELECT * FROM cde_configs WHERE project_id = ? LIMIT 1').bind(projectId).first<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_documents WHERE project_id = ? ORDER BY document_number ASC').bind(projectId).all<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_folders WHERE project_id = ? ORDER BY full_folder_path ASC').bind(projectId).all<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_environments WHERE project_id = ? ORDER BY environment_name ASC').bind(projectId).all<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_attribute_mappings WHERE project_id = ? ORDER BY created_at ASC').bind(projectId).all<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_sync_history WHERE project_id = ? ORDER BY started_at DESC LIMIT 80').bind(projectId).all<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_placeholder_requests WHERE project_id = ? ORDER BY created_at DESC LIMIT 100').bind(projectId).all<Record<string, unknown>>(),
          env.DB.prepare('SELECT * FROM pw_audit_logs WHERE project_id = ? ORDER BY timestamp DESC LIMIT 150').bind(projectId).all<Record<string, unknown>>(),
        ]);

        return jsonResponse({
          ok: true,
          config: mapCdeConfigRow(projectId, cfgRow),
          documents: (docsRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            documentGuid: String(r.document_guid),
            instanceId: String(r.instance_id || ''),
            documentNumber: String(r.document_number || ''),
            documentName: String(r.document_name || ''),
            fileName: String(r.file_name || ''),
            description: String(r.description || ''),
            revision: String(r.revision || ''),
            version: String(r.version || ''),
            suitabilityStatus: String(r.suitability_status || ''),
            workflowState: String(r.workflow_state || ''),
            documentType: String(r.document_type || ''),
            originator: String(r.originator || ''),
            discipline: String(r.discipline || ''),
            environment: String(r.environment || ''),
            folderGuid: String(r.folder_guid || ''),
            folderLocation: String(r.folder_location || ''),
            createdBy: String(r.created_by || ''),
            createdDate: String(r.created_date || ''),
            modifiedBy: String(r.modified_by || ''),
            modifiedDate: String(r.modified_date || ''),
            fileSize: Number(r.file_size || 0),
            fileAvailability: String(r.file_availability || 'Missing'),
            projectWiseLink: String(r.project_wise_link || ''),
            attributes: parseJsonSafe<Record<string, string>>(r.attributes_json, {}),
            lastSyncedAt: String(r.last_synced_at || ''),
          })),
          folders: (foldersRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            instanceId: String(r.instance_id || ''),
            folderGuid: String(r.folder_guid),
            folderName: String(r.folder_name),
            parentGuid: String(r.parent_guid || ''),
            fullFolderPath: String(r.full_folder_path || ''),
            environment: String(r.environment || ''),
            lastSyncedAt: String(r.last_synced_at || ''),
          })),
          environments: (envsRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            environmentName: String(r.environment_name),
            wsgClassName: String(r.wsg_class_name || ''),
            displayLabel: String(r.display_label || ''),
            attributes: parseJsonSafe(r.attributes_json, []),
            lastSyncedAt: String(r.last_synced_at || ''),
          })),
          mappings: (mapRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            pwAttribute: String(r.pw_attribute),
            pwDisplayLabel: String(r.pw_display_label || ''),
            midpField: String(r.midp_field),
            direction: String(r.direction || 'pw_to_midp'),
            enabled: Boolean(r.enabled),
          })),
          syncHistory: (histRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            syncScope: String(r.sync_scope),
            triggerType: String(r.trigger_type || 'manual'),
            status: String(r.status),
            startedAt: String(r.started_at),
            completedAt: String(r.completed_at || ''),
            documentsProcessed: Number(r.documents_processed || 0),
            foldersProcessed: Number(r.folders_processed || 0),
            environmentsProcessed: Number(r.environments_processed || 0),
            retryCount: Number(r.retry_count || 0),
            errorMessage: String(r.error_message || ''),
            summary: String(r.summary || ''),
          })),
          placeholderRequests: (phRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            requestType: String(r.request_type),
            deliverableId: String(r.deliverable_id || ''),
            documentNumber: String(r.document_number),
            documentName: String(r.document_name),
            destinationFolderGuid: String(r.destination_folder_guid),
            destinationFolderPath: String(r.destination_folder_path || ''),
            templateFolderGuid: String(r.template_folder_guid || ''),
            templateDocumentGuid: String(r.template_document_guid || ''),
            environmentName: String(r.environment_name || ''),
            status: String(r.status),
            resultingGuid: String(r.resulting_guid || ''),
            resultingUrl: String(r.resulting_url || ''),
            errorMessage: String(r.error_message || ''),
            requestedBy: String(r.requested_by),
          })),
          auditLogs: (auditRes.results || []).map((r) => ({
            id: String(r.id),
            projectId,
            timestamp: String(r.timestamp),
            user: String(r.user_name),
            userRole: normalizeLegacyRole(r.user_role),
            eventType: String(r.event_type),
            target: String(r.target || ''),
            status: String(r.status || 'success'),
            errorMessage: String(r.error_message || ''),
            summary: String(r.summary || ''),
          })),
        });
      }

      if (sub === 'cde-config' && method === 'PUT') {
        if (!access.canManageCde) return errorResponse('Only Administrators or Project Managers may update CDE config.', 403);
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const existing = await env.DB.prepare('SELECT * FROM cde_configs WHERE project_id = ? LIMIT 1')
          .bind(projectId)
          .first<Record<string, unknown>>();
        const now = new Date().toISOString();
        const syncFreq = formatStr(body.syncFrequency ?? existing?.sync_frequency ?? 'manual', 24);
        const nextSyncAt = body.nextSyncAt !== undefined ? formatStr(body.nextSyncAt, 64) : computeNextSyncAt(syncFreq, now);

        await env.DB.prepare(
          `INSERT OR REPLACE INTO cde_configs (
             project_id, enabled, server_url, auth_method, username_hint, repository_id,
             class_display_label, environment_name, root_folder, root_folder_guid,
             sync_frequency, allow_write_back, allow_template_creation, has_saved_credentials,
             credential_storage_mode, secret_name, status, wsg_version, last_sync_at,
             next_sync_at, last_tested_at, last_error, updated_by_uid, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            projectId,
            body.enabled !== undefined ? (body.enabled ? 1 : 0) : Number(existing?.enabled || 0),
            formatStr(body.serverUrl ?? existing?.server_url ?? '', 400),
            formatStr(body.authMethod ?? existing?.auth_method ?? 'basic', 32),
            formatStr(body.usernameHint ?? existing?.username_hint ?? '', 160),
            formatStr(body.repositoryId ?? existing?.repository_id ?? '', 200),
            formatStr(body.classDisplayLabel ?? existing?.class_display_label ?? 'Document', 160),
            formatStr(body.environmentName ?? existing?.environment_name ?? '', 160),
            formatStr(body.rootFolder ?? existing?.root_folder ?? '', 400),
            formatStr(body.rootFolderGuid ?? existing?.root_folder_guid ?? '', 128),
            syncFreq,
            body.allowWriteBack !== undefined ? (body.allowWriteBack ? 1 : 0) : Number(existing?.allow_write_back || 0),
            body.allowTemplateCreation !== undefined ? (body.allowTemplateCreation ? 1 : 0) : Number(existing?.allow_template_creation || 0),
            body.hasSavedCredentials !== undefined ? (body.hasSavedCredentials ? 1 : 0) : Number(existing?.has_saved_credentials || 0),
            formatStr(body.credentialStorageMode ?? existing?.credential_storage_mode ?? 'none', 40),
            formatStr(body.secretName ?? existing?.secret_name ?? '', 160),
            formatStr(body.status ?? existing?.status ?? 'configuration_required', 40),
            formatStr(body.wsgVersion ?? existing?.wsg_version ?? '', 40),
            formatStr(body.lastSyncAt ?? existing?.last_sync_at ?? '', 64),
            nextSyncAt,
            formatStr(body.lastTestedAt ?? existing?.last_tested_at ?? '', 64),
            formatStr(body.lastError ?? existing?.last_error ?? '', 500),
            currentUser.uid,
            String(existing?.created_at || now),
            now
          )
          .run();

        const updated = await env.DB.prepare('SELECT * FROM cde_configs WHERE project_id = ? LIMIT 1')
          .bind(projectId)
          .first<Record<string, unknown>>();
        return jsonResponse({ ok: true, config: mapCdeConfigRow(projectId, updated) });
      }

      if (sub === 'pw-mappings') {
        if (!access.canManageCde) return errorResponse('Only Administrators or Project Managers may edit attribute mappings.', 403);
        const mappingId = parts[4];
        if (method === 'PUT' || method === 'POST') {
          const b = await parseJsonBody<Record<string, unknown>>(request);
          const id = isValidId(mappingId) ? mappingId : isValidId(b.id) ? b.id : randomIdHex(10);
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT OR REPLACE INTO pw_attribute_mappings (
               id, project_id, pw_attribute, pw_display_label, midp_field, direction, enabled, updated_by_uid, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              id, projectId, formatStr(b.pwAttribute, 120), formatStr(b.pwDisplayLabel || b.pwAttribute, 160),
              formatStr(b.midpField, 80), formatStr(b.direction || 'pw_to_midp', 32),
              b.enabled !== false ? 1 : 0, currentUser.uid, now, now
            )
            .run();
          return jsonResponse({ ok: true, id });
        }
        if (method === 'DELETE' && mappingId) {
          await env.DB.prepare('DELETE FROM pw_attribute_mappings WHERE id = ? AND project_id = ?')
            .bind(mappingId, projectId)
            .run();
          return jsonResponse({ ok: true });
        }
      }

      if (sub === 'pw-sync-history' && method === 'POST') {
        if (!access.canManageCde) return errorResponse('Permission denied.', 403);
        const b = await parseJsonBody<Record<string, unknown>>(request);
        const id = isValidId(b.id) ? b.id : randomIdHex(10);
        await env.DB.prepare(
          `INSERT OR REPLACE INTO pw_sync_history (
             id, project_id, sync_scope, trigger_type, status, started_at, completed_at,
             documents_processed, folders_processed, environments_processed, retry_count, error_message, summary, actor_uid
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, projectId, formatStr(b.syncScope || 'all', 32), formatStr(b.triggerType || 'manual', 24),
          formatStr(b.status || 'completed', 40), formatStr(b.startedAt || new Date().toISOString(), 64),
          formatStr(b.completedAt, 64), Number(b.documentsProcessed || 0), Number(b.foldersProcessed || 0),
          Number(b.environmentsProcessed || 0), Number(b.retryCount || 0), formatStr(b.errorMessage, 500),
          formatStr(b.summary, 400), currentUser.uid
        ).run();
        return jsonResponse({ ok: true, id });
      }

      if (sub === 'pw-placeholders' && (method === 'POST' || method === 'PATCH')) {
        if (!access.canWriteDeliverables) return errorResponse('Permission denied.', 403);
        const b = await parseJsonBody<Record<string, unknown>>(request);
        const id = isValidId(parts[4]) ? parts[4] : isValidId(b.id) ? b.id : randomIdHex(10);
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT OR REPLACE INTO pw_placeholder_requests (
             id, project_id, request_type, deliverable_id, document_number, document_name,
             destination_folder_guid, destination_folder_path, template_folder_guid, template_document_guid,
             environment_name, status, resulting_guid, resulting_url, error_message, requested_by, actor_uid, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, projectId, formatStr(b.requestType || 'placeholder', 32), formatStr(b.deliverableId, 128),
          formatStr(b.documentNumber, 160), formatStr(b.documentName, 260),
          formatStr(b.destinationFolderGuid, 128), formatStr(b.destinationFolderPath, 400),
          formatStr(b.templateFolderGuid, 128), formatStr(b.templateDocumentGuid, 128),
          formatStr(b.environmentName, 160), formatStr(b.status || 'pending', 40),
          formatStr(b.resultingGuid, 128), formatStr(b.resultingUrl, 500),
          formatStr(b.errorMessage, 500), formatStr(b.requestedBy || currentUser.name, 120),
          currentUser.uid, now, now
        ).run();
        return jsonResponse({ ok: true, id });
      }

      if (sub === 'pw-audit-logs' && method === 'POST') {
        const b = await parseJsonBody<Record<string, unknown>>(request);
        const id = isValidId(b.id) ? b.id : randomIdHex(10);
        const ts = formatStr(b.timestamp || new Date().toISOString(), 64);
        await env.DB.prepare(
          `INSERT INTO pw_audit_logs (id, project_id, timestamp, user_name, user_role, event_type, target, status, error_message, summary, actor_uid)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, projectId, ts, formatStr(b.user || currentUser.name, 120), formatStr(b.userRole || access.effectiveRole, 40),
          formatStr(b.eventType || 'config_updated', 40), formatStr(b.target, 200),
          formatStr(b.status || 'success', 24), formatStr(b.errorMessage, 500), formatStr(b.summary, 600), currentUser.uid
        ).run();
        return jsonResponse({ ok: true, id });
      }
    }

    // -----------------------------------------------------------------------
    // 6. Private Cloudflare R2 File Upload / Download / Replace / Delete
    // -----------------------------------------------------------------------
    if (pathname === '/api/files/upload' && method === 'POST') {
      const contentTypeHeader = (request.headers.get('content-type') || '').toLowerCase();
      let projectId = '';
      let deliverableId = '';
      let categoryRaw = '';
      let linkToDeliverable = true;
      let rawFileName = '';
      let fileContentType = 'application/octet-stream';
      let fileBytes: Uint8Array;

      if (contentTypeHeader.includes('multipart/form-data')) {
        const form = await request.formData();
        projectId = String(form.get('projectId') || '').trim();
        deliverableId = String(form.get('deliverableId') || '').trim();
        categoryRaw = String(form.get('category') || '').trim();
        linkToDeliverable = String(form.get('linkToDeliverable') || 'true') !== 'false';
        const uploaded = form.get('file');
        if (!uploaded || typeof uploaded === 'string') {
          return errorResponse('Select a file to upload.', 400);
        }
        rawFileName = uploaded.name || 'document';
        fileContentType = uploaded.type || 'application/octet-stream';
        fileBytes = new Uint8Array(await uploaded.arrayBuffer());
      } else {
        const body = await parseJsonBody<{
          projectId?: string;
          deliverableId?: string;
          category?: string;
          linkToDeliverable?: boolean;
          fileName?: string;
          contentType?: string;
          base64Data?: string;
        }>(request);
        projectId = String(body.projectId || '').trim();
        deliverableId = String(body.deliverableId || '').trim();
        categoryRaw = String(body.category || '').trim();
        linkToDeliverable = body.linkToDeliverable !== false;
        rawFileName = String(body.fileName || 'document');
        fileContentType = String(body.contentType || 'application/octet-stream');
        const b64 = String(body.base64Data || '').replace(/^data:[^;]+;base64,/, '');
        if (!b64) return errorResponse('File data is required.', 400);
        const bin = atob(b64);
        fileBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) fileBytes[i] = bin.charCodeAt(i);
      }

      const { access, error } = await requireMemberAccess(env, currentUser, projectId);
      if (error || !access) return error!;
      if (!access.canWriteDeliverables && !access.canManageCde) {
        return errorResponse('Missing permission to upload files to this project.', 403);
      }

      if (fileBytes.byteLength <= 0 || fileBytes.byteLength > MAX_UPLOAD_BYTES) {
        return errorResponse('File size must be between 1 byte and 25 MB.', 400);
      }
      const safeName = sanitizeFileName(rawFileName);
      const ext = safeName.split('.').pop()?.toLowerCase() || '';
      if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
        return errorResponse(`Unsupported file type ".${ext}".`, 400);
      }

      const category = sanitizeCategory(categoryRaw, safeName);
      const fileId = `fil_${randomIdHex(12)}`;
      const r2Key = `${currentUser.orgId}/${projectId}/${category}/${Date.now()}_${fileId}_${safeName}`;
      const sha256 = await sha256Hex(fileBytes);
      const now = new Date().toISOString();

      await env.STORAGE.put(r2Key, fileBytes, {
        httpMetadata: {
          contentType: fileContentType.slice(0, 120),
          contentDisposition: `attachment; filename="${safeName}"`,
        },
        customMetadata: {
          orgId: currentUser.orgId,
          projectId,
          deliverableId,
          category,
          uploadedByUid: currentUser.uid,
        },
      });

      const validDelivId = deliverableId && isValidId(deliverableId) ? deliverableId : null;
      await env.DB.prepare(
        `INSERT INTO stored_files (
           id, org_id, project_id, deliverable_id, category, r2_key, file_name,
           content_type, size_bytes, sha256, uploaded_by_uid, uploaded_by_email, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          fileId,
          currentUser.orgId,
          projectId,
          validDelivId,
          category,
          r2Key,
          safeName,
          fileContentType.slice(0, 120),
          fileBytes.byteLength,
          sha256,
          currentUser.uid,
          currentUser.email,
          now,
          now
        )
        .run();

      const downloadUrl = `/api/files/${fileId}/download`;

      if (validDelivId && linkToDeliverable) {
        await env.DB.prepare(
          `UPDATE deliverables
           SET attachment_url = ?, attachment_path = ?, attachment_name = ?,
               attachment_type = ?, attachment_size = ?, attachment_uploaded_at = ?,
               cde_document_url = CASE WHEN cde_document_url = '' THEN ? ELSE cde_document_url END,
               updated_by_uid = ?, updated_at = ?
           WHERE id = ? AND project_id = ?`
        )
          .bind(
            downloadUrl,
            r2Key,
            safeName,
            fileContentType.slice(0, 120),
            fileBytes.byteLength,
            now,
            downloadUrl,
            currentUser.uid,
            now,
            validDelivId,
            projectId
          )
          .run();
      }

      return jsonResponse({
        ok: true,
        file: {
          id: fileId,
          projectId,
          deliverableId: validDelivId || undefined,
          category,
          r2Key,
          fileName: safeName,
          contentType: fileContentType.slice(0, 120),
          sizeBytes: fileBytes.byteLength,
          sha256,
          downloadUrl,
          uploadedAt: now,
        },
        attachmentUrl: downloadUrl,
        attachmentPath: r2Key,
        attachmentName: safeName,
        attachmentType: fileContentType.slice(0, 120),
        attachmentSize: fileBytes.byteLength,
        attachmentUploadedAt: now,
        backend: 'cloudflare-r2',
      }, 201);
    }

    if (parts[0] === 'api' && parts[1] === 'files' && parts[2]) {
      const fileId = parts[2];
      const fileRow = await env.DB.prepare('SELECT * FROM stored_files WHERE id = ? LIMIT 1')
        .bind(fileId)
        .first<Record<string, unknown>>();
      if (!fileRow) return errorResponse('File not found.', 404);

      const projectId = String(fileRow.project_id);
      const { access, error } = await requireMemberAccess(env, currentUser, projectId);
      if (error || !access) return error!;

      if (parts[3] === 'download' && method === 'GET') {
        const obj = await env.STORAGE.get(String(fileRow.r2_key));
        if (!obj) return errorResponse('Stored file object not found in Cloudflare R2.', 404);
        const inline = url.searchParams.get('inline') === '1';
        const safeName = sanitizeFileName(fileRow.file_name);
        return new Response(obj.body, {
          status: 200,
          headers: {
            'Content-Type': String(fileRow.content_type || 'application/octet-stream'),
            'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
            'Content-Length': String(fileRow.size_bytes || obj.size),
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      if (!parts[3] && method === 'PUT') {
        if (!access.canWriteDeliverables && !access.canManageCde) {
          return errorResponse('Missing permission to replace project files.', 403);
        }
        const form = await request.formData();
        const uploaded = form.get('file');
        if (!uploaded || typeof uploaded === 'string') {
          return errorResponse('Select a replacement file.', 400);
        }
        const fileBytes = new Uint8Array(await uploaded.arrayBuffer());
        if (fileBytes.byteLength <= 0 || fileBytes.byteLength > MAX_UPLOAD_BYTES) {
          return errorResponse('File size must be between 1 byte and 25 MB.', 400);
        }
        const safeName = sanitizeFileName(uploaded.name || fileRow.file_name);
        const ext = safeName.split('.').pop()?.toLowerCase() || '';
        if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
          return errorResponse(`Unsupported file type ".${ext}".`, 400);
        }
        const sha256 = await sha256Hex(fileBytes);
        const contentType = (uploaded.type || String(fileRow.content_type || 'application/octet-stream')).slice(0, 120);
        const now = new Date().toISOString();

        await env.STORAGE.put(String(fileRow.r2_key), fileBytes, {
          httpMetadata: {
            contentType,
            contentDisposition: `attachment; filename="${safeName}"`,
          },
        });

        await env.DB.prepare(
          `UPDATE stored_files SET file_name = ?, content_type = ?, size_bytes = ?, sha256 = ?, updated_at = ? WHERE id = ?`
        )
          .bind(safeName, contentType, fileBytes.byteLength, sha256, now, fileId)
          .run();

        if (fileRow.deliverable_id) {
          await env.DB.prepare(
            `UPDATE deliverables SET attachment_name = ?, attachment_type = ?, attachment_size = ?, attachment_uploaded_at = ?, updated_at = ?
             WHERE id = ? AND project_id = ?`
          )
            .bind(safeName, contentType, fileBytes.byteLength, now, now, String(fileRow.deliverable_id), projectId)
            .run();
        }

        return jsonResponse({ ok: true, fileName: safeName, sizeBytes: fileBytes.byteLength, sha256, updatedAt: now });
      }

      if (!parts[3] && method === 'DELETE') {
        if (!access.canWriteDeliverables && !access.permissions.canDeleteDeliverables && !access.canManageCde) {
          return errorResponse('Missing permission to delete project files.', 403);
        }
        await env.STORAGE.delete(String(fileRow.r2_key)).catch(() => undefined);
        await env.DB.prepare('DELETE FROM stored_files WHERE id = ?').bind(fileId).run();
        await env.DB.prepare(
          `UPDATE deliverables
           SET attachment_url = '', attachment_path = '', attachment_name = '', attachment_type = '', attachment_size = NULL, attachment_uploaded_at = ''
           WHERE project_id = ? AND attachment_path = ?`
        )
          .bind(projectId, String(fileRow.r2_key))
          .run();
        return jsonResponse({ ok: true });
      }
    }

    // -----------------------------------------------------------------------
    // 7. ProjectWise WSG Direct Endpoints
    // -----------------------------------------------------------------------
    if (parts[0] === 'api' && parts[1] === 'projectwise' && parts[2] && parts[3]) {
      const projectId = parts[2];
      const action = parts[3];
      const { access, error } = await requireMemberAccess(env, currentUser, projectId);
      if (error || !access) return error!;
      const pwSecretKey = `pw:${projectId}`;

      if (action === 'credentials' && method === 'POST') {
        if (!access.canManageCde) {
          return errorResponse('Only Administrators or Project Managers may save ProjectWise credentials.', 403);
        }
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const connection = sanitizeWsgConnection(body);
        if (connection.serverUrl) validateWsgUrl(connection.serverUrl);

        let creds = extractPwCredentials(body);
        if (creds) {
          if (creds.tokenUrl) validateWsgUrl(creds.tokenUrl);
          await saveVaultSecret(env, pwSecretKey, creds);
        } else {
          creds = await loadVaultSecret<ProjectWiseCredentials>(env, pwSecretKey);
        }

        const now = new Date().toISOString();
        const freq = formatStr(body.syncFrequency || 'manual', 24);
        const nextSyncAt = computeNextSyncAt(freq, now);
        const existingCfg = await env.DB.prepare('SELECT * FROM cde_configs WHERE project_id = ? LIMIT 1')
          .bind(projectId).first<Record<string, unknown>>();

        await env.DB.prepare(
          `INSERT OR REPLACE INTO cde_configs (
             project_id, enabled, server_url, auth_method, username_hint, repository_id,
             class_display_label, environment_name, root_folder, root_folder_guid,
             sync_frequency, allow_write_back, allow_template_creation, has_saved_credentials,
             credential_storage_mode, secret_name, status, wsg_version, last_sync_at,
             next_sync_at, last_tested_at, last_error, updated_by_uid, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'encrypted_vault', ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`
        )
          .bind(
            projectId,
            body.enabled !== false ? 1 : 0,
            connection.serverUrl,
            normalizeWsgAuthMethod(body.authMethod),
            formatStr(creds?.username || body.username || '', 160),
            connection.repositoryId,
            connection.classDisplayLabel || 'Document',
            connection.environmentName || '',
            connection.rootFolder || '',
            connection.rootFolderGuid || '',
            freq,
            body.allowWriteBack ? 1 : Number(existingCfg?.allow_write_back || 0),
            body.allowTemplateCreation ? 1 : Number(existingCfg?.allow_template_creation || 0),
            creds ? 1 : 0,
            pwSecretKey,
            creds && connection.serverUrl && connection.repositoryId ? 'configured' : 'configuration_required',
            String(existingCfg?.wsg_version || ''),
            String(existingCfg?.last_sync_at || ''),
            nextSyncAt,
            String(existingCfg?.last_tested_at || ''),
            currentUser.uid,
            String(existingCfg?.created_at || now),
            now
          )
          .run();

        return jsonResponse({
          ok: true,
          hasSavedCredentials: Boolean(creds),
          authMethod: normalizeWsgAuthMethod(body.authMethod),
          usernameHint: creds?.username || formatStr(body.username, 160),
          storageMode: creds ? 'encrypted_vault' : 'none',
          secretName: pwSecretKey,
          nextSyncAt,
        });
      }

      if (action === 'test-connection' && method === 'POST') {
        if (!access.canManageCde) {
          return errorResponse('Only Administrators or Project Managers may test CDE connections.', 403);
        }
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const connection = sanitizeWsgConnection(body);
        const inlineCreds = extractPwCredentials(body);
        const creds = inlineCreds || (await loadVaultSecret<ProjectWiseCredentials>(env, pwSecretKey));
        const result = await testProjectWiseWsgConnection(connection, creds);
        const now = new Date().toISOString();

        await env.DB.prepare(
          'UPDATE cde_configs SET status = ?, wsg_version = ?, last_tested_at = ?, last_error = ?, updated_at = ? WHERE project_id = ?'
        )
          .bind(result.status, result.wsgVersion || '', now, result.ok ? '' : result.message, now, projectId)
          .run();

        return jsonResponse({
          ...result,
          storageMode: creds ? 'encrypted_vault' : 'none',
          checkedAt: now,
        });
      }

      if (action === 'sync' && method === 'POST') {
        if (!access.canManageCde) {
          return errorResponse('Only Administrators or Project Managers may run ProjectWise sync.', 403);
        }
        const startedAt = new Date().toISOString();
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const connection = sanitizeWsgConnection(body);
        const scope =
          body.scope === 'documents' || body.scope === 'environments' || body.scope === 'folders' || body.scope === 'all'
            ? body.scope
            : 'all';
        if (!connection.serverUrl || !connection.repositoryId) {
          return errorResponse('Configuration Required: Save ProjectWise WSG Server URL and Repository ID first.', 400);
        }
        const creds = extractPwCredentials(body) || (await loadVaultSecret<ProjectWiseCredentials>(env, pwSecretKey));
        if (!creds) {
          return errorResponse('Configuration Required: Save ProjectWise authentication credentials before synchronising.', 400);
        }

        const mappings = Array.isArray(body.mappings) ? (body.mappings as WsgAttributeMappingRule[]) : undefined;
        const modifiedSince = typeof body.modifiedSince === 'string' && body.modifiedSince.trim() ? body.modifiedSince.trim() : undefined;
        let resolvedWsgClass = typeof body.resolvedWsgClass === 'string' && body.resolvedWsgClass.trim() ? body.resolvedWsgClass.trim() : undefined;

        let environments: Awaited<ReturnType<typeof syncProjectWiseEnvironments>> = [];
        let folders: Awaited<ReturnType<typeof syncProjectWiseFolders>> = [];
        let documents: Awaited<ReturnType<typeof syncProjectWiseDocuments>> = [];

        if (scope === 'environments' || scope === 'all') {
          environments = await syncProjectWiseEnvironments(connection, creds);
          if (!resolvedWsgClass && connection.environmentName) {
            const target = connection.environmentName.toLowerCase();
            const matched = environments.find(
              (e) =>
                e.environmentName.toLowerCase() === target ||
                e.displayLabel.toLowerCase() === target ||
                e.wsgClassName.toLowerCase() === target
            );
            if (matched) resolvedWsgClass = matched.wsgClassName;
          }
        }
        if (scope === 'folders' || scope === 'all') {
          folders = await syncProjectWiseFolders(connection, creds);
        }
        if (scope === 'documents' || scope === 'all') {
          documents = await syncProjectWiseDocuments(connection, creds, { modifiedSince, resolvedWsgClass, mappings });
        }

        const completedAt = new Date().toISOString();
        const stmts: D1PreparedStatement[] = [];
        for (const e of environments) {
          stmts.push(
            env.DB.prepare(
              `INSERT OR REPLACE INTO pw_environments (id, project_id, environment_name, wsg_class_name, display_label, attributes_json, last_synced_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(e.id, projectId, e.environmentName, e.wsgClassName, e.displayLabel, JSON.stringify(e.attributes), completedAt, completedAt)
          );
        }
        for (const f of folders) {
          stmts.push(
            env.DB.prepare(
              `INSERT OR REPLACE INTO pw_folders (id, project_id, instance_id, folder_guid, folder_name, parent_guid, full_folder_path, environment, last_synced_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(f.id, projectId, f.instanceId, f.folderGuid, f.folderName, f.parentGuid, f.fullFolderPath, f.environment, completedAt, completedAt)
          );
        }
        for (const d of documents) {
          stmts.push(
            env.DB.prepare(
              `INSERT OR REPLACE INTO pw_documents (
                 id, project_id, document_guid, instance_id, document_number, document_name, file_name,
                 description, revision, version, suitability_status, workflow_state, document_type,
                 originator, discipline, environment, folder_guid, folder_location, created_by,
                 created_date, modified_by, modified_date, file_size, file_availability,
                 project_wise_link, attributes_json, last_synced_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              d.id, projectId, d.documentGuid, d.instanceId, d.documentNumber, d.documentName, d.fileName,
              d.description, d.revision, d.version, d.suitabilityStatus, d.workflowState, d.documentType,
              d.originator, d.discipline, d.environment, d.folderGuid, d.folderLocation, d.createdBy,
              d.createdDate, d.modifiedBy, d.modifiedDate, d.fileSize, d.fileAvailability,
              d.projectWiseLink, JSON.stringify(d.attributes), completedAt, completedAt
            )
          );
        }
        const nextSyncAt = computeNextSyncAt(String(body.syncFrequency || 'manual'), completedAt);
        stmts.push(
          env.DB.prepare(
            'UPDATE cde_configs SET status = ?, last_sync_at = ?, next_sync_at = ?, last_error = ?, updated_at = ? WHERE project_id = ?'
          ).bind('connected', completedAt, nextSyncAt, '', completedAt, projectId)
        );
        await runD1BatchChunked(env.DB, stmts);

        return jsonResponse({
          ok: true,
          status: 'completed',
          scope,
          startedAt,
          completedAt,
          nextSyncAt,
          resolvedWsgClass: resolvedWsgClass || '',
          environments,
          folders,
          documents,
          counts: { environments: environments.length, folders: folders.length, documents: documents.length },
        });
      }

      if (action === 'placeholders' && method === 'POST') {
        if (!access.canWriteDeliverables) return errorResponse('Deliverable write permission is required.', 403);
        if (!access.allowWriteBack) return errorResponse('Placeholder write-back is disabled for this project.', 403);
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const connection = sanitizeWsgConnection(body);
        const creds = await loadVaultSecret<ProjectWiseCredentials>(env, pwSecretKey);
        if (!creds || !connection.serverUrl || !connection.repositoryId) {
          return errorResponse('Configuration Required: Save ProjectWise WSG connection and credentials first.', 400);
        }
        const result = await createProjectWisePlaceholder(connection, creds, {
          documentNumber: formatStr(body.documentNumber, 160),
          documentName: formatStr(body.documentName || body.documentNumber, 260),
          description: formatStr(body.description || body.documentName, 500),
          destinationFolderGuid: formatStr(body.destinationFolderGuid, 128),
          environmentName: formatStr(body.environmentName || connection.environmentName, 160),
          attributes: body.attributes && typeof body.attributes === 'object' ? (body.attributes as Record<string, string>) : undefined,
        });
        return jsonResponse({ ok: true, ...result });
      }

      if (action === 'template-documents' && method === 'POST') {
        if (!access.canWriteDeliverables) return errorResponse('Deliverable write permission is required.', 403);
        if (!access.allowTemplateCreation) return errorResponse('Template-based creation is disabled for this project.', 403);
        const body = await parseJsonBody<Record<string, unknown>>(request);
        const connection = sanitizeWsgConnection(body);
        const creds = await loadVaultSecret<ProjectWiseCredentials>(env, pwSecretKey);
        if (!creds || !connection.serverUrl || !connection.repositoryId) {
          return errorResponse('Configuration Required: Save ProjectWise WSG connection and credentials first.', 400);
        }
        const result = await createProjectWiseFromTemplate(connection, creds, {
          templateDocumentGuid: formatStr(body.templateDocumentGuid, 128),
          destinationFolderGuid: formatStr(body.destinationFolderGuid, 128),
          newDocumentNumber: formatStr(body.newDocumentNumber, 160),
          newDocumentTitle: formatStr(body.newDocumentTitle || body.newDocumentNumber, 260),
          environmentName: formatStr(body.environmentName || connection.environmentName, 160),
          attributes: body.attributes && typeof body.attributes === 'object' ? (body.attributes as Record<string, string>) : undefined,
        });
        return jsonResponse({ ok: true, ...result });
      }

      if (action === 'disconnect' && method === 'POST') {
        if (!access.canManageCde) return errorResponse('Only Administrators or Project Managers may disconnect CDE integrations.', 403);
        await deleteVaultSecret(env, pwSecretKey);
        const now = new Date().toISOString();
        await env.DB.prepare(
          `UPDATE cde_configs SET enabled = 0, has_saved_credentials = 0, credential_storage_mode = 'none', status = 'disconnected', next_sync_at = '', updated_at = ? WHERE project_id = ?`
        ).bind(now, projectId).run();
        return jsonResponse({ ok: true, disconnectedAt: now });
      }

      if (action === 'scheduler-status' && method === 'GET') {
        const cfg = await env.DB.prepare('SELECT enabled, sync_frequency, last_sync_at, next_sync_at, status, last_error FROM cde_configs WHERE project_id = ? LIMIT 1')
          .bind(projectId).first<Record<string, unknown>>();
        return jsonResponse({
          ok: true,
          scheduled: Boolean(cfg?.enabled && cfg?.sync_frequency && cfg.sync_frequency !== 'manual'),
          frequency: String(cfg?.sync_frequency || 'manual'),
          lastRunAt: String(cfg?.last_sync_at || ''),
          nextRunAt: String(cfg?.next_sync_at || ''),
          lastStatus: String(cfg?.status || 'idle'),
          lastError: String(cfg?.last_error || ''),
          retryCount: 0,
          hasPendingResult: false,
        });
      }

      if (action === 'scheduler-flush' && method === 'POST') {
        return jsonResponse({ ok: true, pending: null });
      }
    }

    // -----------------------------------------------------------------------
    // 8. Cloud Server Diagnostics (SSRF protected)
    // -----------------------------------------------------------------------
    if (pathname === '/api/cloud-servers/test' && method === 'POST') {
      const start = performance.now();
      const body = await parseJsonBody<{ url?: string; workspaceId?: string }>(request);
      const parsed = validateExternalHttpUrl(body.url || '');
      const baseStr = parsed.toString().replace(/\/+$/, '');
      const candidates =
        baseStr.endsWith('/health') || baseStr.endsWith('/api/health')
          ? [baseStr]
          : [`${baseStr}/api/health`, `${baseStr}/health`, baseStr];
      let lastStatus = 0;
      let lastErr = '';
      for (const candidate of candidates) {
        try {
          const resp = await fetch(candidate, {
            method: 'GET',
            redirect: 'error',
            headers: {
              Accept: 'application/json, text/plain, */*',
              ...(body.workspaceId ? { 'X-Workspace-Id': String(body.workspaceId) } : {}),
            },
            signal: AbortSignal.timeout(6000),
          });
          lastStatus = resp.status;
          if (resp.ok) {
            const latencyMs = Math.max(1, Math.round(performance.now() - start));
            return jsonResponse({
              ok: true,
              statusCode: resp.status,
              latencyMs,
              endpointTested: candidate,
              checkedAt: new Date().toISOString(),
              message: `Server responded HTTP ${resp.status} (${latencyMs} ms).`,
            });
          }
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
        }
      }
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      return jsonResponse({
        ok: false,
        statusCode: lastStatus || undefined,
        latencyMs,
        checkedAt: new Date().toISOString(),
        message: lastStatus > 0 ? `Server returned HTTP ${lastStatus}.` : lastErr || 'Could not reach server endpoint.',
      });
    }

    if (pathname === '/api/cloud-servers/sync' && method === 'POST') {
      const body = await parseJsonBody<{
        url?: string;
        workspaceId?: string;
        direction?: 'push' | 'pull';
        workspace?: { projects?: unknown[]; users?: unknown[] };
      }>(request);
      const parsed = validateExternalHttpUrl(body.url || '');
      const baseStr = parsed.toString().replace(/\/+$/, '');
      const targetUrl = baseStr.endsWith('/workspace') || baseStr.endsWith('/api/workspace') ? baseStr : `${baseStr}/api/workspace`;
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
      if (body.workspaceId) headers['X-Workspace-Id'] = String(body.workspaceId).slice(0, 128);

      if (body.direction === 'pull') {
        const resp = await fetch(targetUrl, { method: 'GET', redirect: 'error', headers, signal: AbortSignal.timeout(10000) });
        if (!resp.ok) return errorResponse(`Remote server returned HTTP ${resp.status}.`, 502);
        const json = (await resp.json()) as Record<string, unknown>;
        const ws = json.workspace && typeof json.workspace === 'object' ? (json.workspace as Record<string, unknown>) : json;
        if (!Array.isArray(ws.projects)) return errorResponse('Remote response missing projects array.', 422);
        return jsonResponse({ ok: true, workspace: ws, syncedAt: new Date().toISOString() });
      }
      if (!body.workspace || !Array.isArray(body.workspace.projects)) {
        return errorResponse('Workspace payload required for push sync.', 400);
      }
      let resp = await fetch(targetUrl, {
        method: 'PUT',
        redirect: 'error',
        headers,
        body: JSON.stringify({ workspaceId: String(body.workspaceId || 'default').slice(0, 128), ...body.workspace }),
        signal: AbortSignal.timeout(10000),
      });
      if (resp.status === 405) {
        resp = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'error',
          headers,
          body: JSON.stringify({ workspaceId: String(body.workspaceId || 'default').slice(0, 128), ...body.workspace }),
          signal: AbortSignal.timeout(10000),
        });
      }
      if (!resp.ok) return errorResponse(`Remote server returned HTTP ${resp.status}.`, 502);
      return jsonResponse({ ok: true, statusCode: resp.status, syncedAt: new Date().toISOString() });
    }

    return errorResponse(`API route not found: ${method} ${pathname}`, 404, 'not-found');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    const isClientError =
      message.includes('valid http') ||
      message.includes('not permitted') ||
      message.includes('Configuration Required') ||
      message.includes('JSON');
    return errorResponse(message, isClientError ? 400 : 500);
  }
}
