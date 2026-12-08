import {
  apiRequestJson,
  OperationType,
  type SessionUser,
} from './authClient';
import {
  AuditLogEntry,
  BackupExportFormat,
  CloudSyncDirection,
  CustomCloudServer,
  Deliverable,
  EnterpriseRole,
  LocalBackupSettings,
  NAMING_KEYS,
  NamingKey,
  Project,
  ProjectMemberAccess,
  ProjectPresence,
  ProjectWiseConfig,
  ProjectWiseStatus,
  ProjectWiseSyncDirection,
  ServerEnvironment,
  UserPermissions,
  UserRole,
  WorkspaceEnvironment,
  WorkspaceServerSettings,
  WorkspaceUser,
} from '../types';
import {
  buildNumber,
  createDefaultUsers,
  createDeliverable,
  defaultPermissionsForRole,
  DEMO_ROWS,
  ensureCodeLists,
  namingSegment,
  uid,
  uniqueCodes,
} from '../utils/helpers';
import {
  defaultLocalBackupSettings,
  sanitizeLocalBackupSettings,
} from './localBackupService';

export type Unsubscribe = () => void;

export const BOOTSTRAP_ADMIN_EMAIL = 'kaveerlorick11@gmail.com';
export const WORKSPACE_SETTINGS_DOC_ID = 'default';

export interface UserPreferencesData {
  activeProjectId?: string;
  activeEnvironment?: WorkspaceEnvironment;
  favoriteProjectIds: string[];
  recentProjectIds: string[];
  backupSettings?: LocalBackupSettings;
}

// ---------------------------------------------------------------------------
// In-tab lightweight topic bus + visibility-aware sync polling
// ---------------------------------------------------------------------------
const topicListeners = new Map<string, Set<() => void>>();

function subscribeTopic(topic: string, cb: () => void): () => void {
  if (!topicListeners.has(topic)) {
    topicListeners.set(topic, new Set());
  }
  topicListeners.get(topic)!.add(cb);
  return () => {
    topicListeners.get(topic)?.delete(cb);
  };
}

export function emitWorkspaceTopic(topic: string): void {
  topicListeners.get(topic)?.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function normalizeEmail(email: string | null | undefined): string {
  return String(email || '').trim().toLowerCase();
}

export function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

export function isValidIdStr(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length >= 1 &&
    val.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(val)
  );
}

function clampStr(value: unknown, maxLen: number): string {
  return String(value ?? '').slice(0, maxLen);
}

export function normalizeProjectCode(code: string): string {
  const cleaned = namingSegment(code)
    .replace(/[^A-Z0-9_\-]/g, '')
    .slice(0, 32);
  return cleaned || 'PROJ';
}

export function normalizeRole(rawRole: unknown): UserRole {
  if (
    rawRole === 'Administrator' ||
    rawRole === 'Project Manager' ||
    rawRole === 'Contributor' ||
    rawRole === 'Viewer'
  ) {
    return rawRole;
  }
  return 'Viewer';
}

export function sanitizeCodeLists(
  rawLists: Partial<Record<NamingKey, string[]>> | undefined,
  projectCode: string
): Record<NamingKey, string[]> {
  const temp: Project = {
    id: 'temp',
    name: 'temp',
    code: projectCode,
    rows: [],
    codeLists: rawLists ? ({ ...rawLists } as Record<NamingKey, string[]>) : undefined,
  };
  ensureCodeLists(temp);
  const out = {} as Record<NamingKey, string[]>;
  for (const key of NAMING_KEYS) {
    const maxItems = key === 'number' ? 500 : 200;
    out[key] = uniqueCodes(temp.codeLists?.[key] || [])
      .map((s) => s.slice(0, 254))
      .slice(0, maxItems);
  }
  return out;
}

export function defaultProjectWiseConfig(): ProjectWiseConfig {
  return {
    enabled: false,
    serverUrl: '',
    datasource: '',
    workAreaPath: '',
    workAreaId: '',
    syncDirection: 'pull',
    autoMatchDocNumbers: true,
    status: 'disconnected',
  };
}

function sanitizeProjectWiseConfig(raw: unknown): ProjectWiseConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const syncDirection: ProjectWiseSyncDirection =
    r.syncDirection === 'bidirectional' || r.syncDirection === 'manual'
      ? r.syncDirection
      : 'pull';
  const status: ProjectWiseStatus =
    r.status === 'connected' || r.status === 'configured'
      ? r.status
      : 'disconnected';
  const cfg: ProjectWiseConfig = {
    enabled: Boolean(r.enabled),
    serverUrl: clampStr(r.serverUrl, 300).trim(),
    datasource: clampStr(r.datasource, 160).trim(),
    workAreaPath: clampStr(r.workAreaPath, 400).trim(),
    workAreaId: clampStr(r.workAreaId, 128).trim(),
    syncDirection,
    autoMatchDocNumbers:
      typeof r.autoMatchDocNumbers === 'boolean' ? r.autoMatchDocNumbers : true,
    status,
  };
  if (typeof r.lastTestedAt === 'string' && r.lastTestedAt.trim()) {
    cfg.lastTestedAt = clampStr(r.lastTestedAt, 64);
  }
  return cfg;
}

export function sanitizePermissions(
  role: UserRole,
  rawPerms: Partial<UserPermissions> | undefined
): UserPermissions {
  const defaults = defaultPermissionsForRole(role);
  const perms = rawPerms || {};
  return {
    canCreateProject:
      role === 'Administrator'
        ? Boolean(perms.canCreateProject ?? defaults.canCreateProject)
        : false,
    canAddDeliverables: Boolean(perms.canAddDeliverables ?? defaults.canAddDeliverables),
    canEditDeliverables: Boolean(perms.canEditDeliverables ?? defaults.canEditDeliverables),
    canDeleteDeliverables: Boolean(
      perms.canDeleteDeliverables ?? defaults.canDeleteDeliverables
    ),
    canImportExport: Boolean(perms.canImportExport ?? defaults.canImportExport),
    canManageSettings: Boolean(perms.canManageSettings ?? defaults.canManageSettings),
  };
}

export function lookupProjectMemberOverride(
  memberPermissions: Record<string, ProjectMemberAccess> | undefined,
  email: string,
  memberId?: string,
  memberUid?: string
): ProjectMemberAccess | undefined {
  if (!memberPermissions) return undefined;
  const norm = normalizeEmail(email);
  const candidates = [
    memberId,
    norm ? emailToKey(norm) : '',
    norm,
    memberUid,
  ].filter((k): k is string => Boolean(k));

  for (const key of candidates) {
    if (Object.prototype.hasOwnProperty.call(memberPermissions, key) && memberPermissions[key]) {
      return memberPermissions[key];
    }
  }
  return undefined;
}

export function getEffectiveProjectPermissions(
  project: Project | null | undefined,
  member: WorkspaceUser
): UserPermissions {
  if (
    member.role === 'Administrator' ||
    (project?.ownerUid && member.uid && project.ownerUid === member.uid)
  ) {
    return {
      canCreateProject: member.permissions.canCreateProject,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: true,
      canImportExport: true,
      canManageSettings: true,
    };
  }
  const override = lookupProjectMemberOverride(
    project?.memberPermissions,
    member.email,
    member.id,
    member.uid
  );
  if (!override) return member.permissions;
  if (override.enabled === false) {
    return {
      canCreateProject: false,
      canAddDeliverables: false,
      canEditDeliverables: false,
      canDeleteDeliverables: false,
      canImportExport: false,
      canManageSettings: false,
    };
  }
  return override.permissions;
}

export function getEffectiveProjectRole(
  project: Project | null | undefined,
  member: WorkspaceUser
): UserRole {
  if (member.role === 'Administrator') return 'Administrator';
  const override = lookupProjectMemberOverride(
    project?.memberPermissions,
    member.email,
    member.id,
    member.uid
  );
  if (!override) return member.role;
  return override.role;
}

export function canUserManageProject(
  project: Project | null | undefined,
  member: WorkspaceUser
): boolean {
  if (member.role === 'Administrator') return true;
  if (!project) return false;
  if (project.ownerUid && member.uid && project.ownerUid === member.uid) return true;
  const effRole = getEffectiveProjectRole(project, member);
  const effPerms = getEffectiveProjectPermissions(project, member);
  return effRole === 'Project Manager' || effPerms.canManageSettings;
}

// =========================================================================
// Session Initialization & Testing Environment Seeding
// =========================================================================

export interface SessionInitResult {
  authorized: boolean;
  member: WorkspaceUser | null;
}

export async function ensureWorkspaceSession(
  sessionUser: SessionUser
): Promise<SessionInitResult> {
  const email = normalizeEmail(sessionUser.email);
  if (!email) return { authorized: false, member: null };
  try {
    const boot = await apiRequestJson<{
      ok: true;
      user: {
        id: string;
        uid: string;
        email: string;
        name: string;
        role: UserRole;
        enterpriseRole?: EnterpriseRole;
        team?: string;
        permissions: UserPermissions;
      };
      projects: Project[];
    }>('/api/workspace/bootstrap', {
      method: 'GET',
      operationType: OperationType.GET,
    });

    const member: WorkspaceUser = {
      id: boot.user.id || emailToKey(email),
      uid: boot.user.uid || sessionUser.uid,
      name: boot.user.name || sessionUser.displayName || email,
      email,
      role: normalizeRole(boot.user.role),
      enterpriseRole: boot.user.enterpriseRole,
      team: boot.user.team || '',
      permissions: sanitizePermissions(normalizeRole(boot.user.role), boot.user.permissions),
      addedAt: new Date().toISOString(),
    };

    if (member.role === 'Administrator' && (!boot.projects || boot.projects.length === 0)) {
      await seedTestingEnvironmentDemoData({
        adminUid: member.uid || sessionUser.uid,
        adminEmail: email,
        workspaceUsers: createDefaultUsers(),
      }).catch(() => undefined);
    }

    return { authorized: true, member };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('permission-denied') || msg.includes('unauthenticated')) {
      return { authorized: false, member: null };
    }
    throw err;
  }
}

export async function seedTestingEnvironmentDemoData(params: {
  adminUid: string;
  adminEmail: string;
  workspaceUsers?: WorkspaceUser[];
}): Promise<{ projectCount: number; deliverableCount: number }> {
  const demoProjects: Project[] = [
    {
      id: 'proj_demo_cdrsos',
      name: 'Carrickmacross Regional Sewerage Scheme (Testing Sandbox)',
      code: 'CDRSOS',
      environment: 'testing',
      clientName: 'Uisce Éireann',
      informationManager: 'Kaveer Lorick',
      standard: 'ISO 19650-2:2018 (National Annex)',
      rows: DEMO_ROWS.map((r, idx) =>
        createDeliverable('CDRSOS', {
          ...r,
          _id: `demo_cdrsos_${idx + 1}`,
          sequence: idx + 1,
          taskSequence: idx + 1,
        })
      ),
      auditLog: [],
    },
    {
      id: 'proj_demo_highway',
      name: 'N52 Tullamore Bypass Upgrade (Testing Sandbox)',
      code: 'N52TB',
      environment: 'testing',
      clientName: 'Transport Infrastructure Ireland',
      informationManager: 'Kaveer Lorick',
      standard: 'ISO 19650-2:2018 (National Annex)',
      rows: [
        createDeliverable('N52TB', {
          _id: 'demo_n52_1',
          packageItemNo: 1,
          type: 'DR',
          description: 'Highway Alignment General Arrangement Plan',
          status: 'In Progress',
          phase: '0000',
          element: 'HW',
          spatial: 'ZZ',
          level: '000',
          informationType: 'DR',
          originator: 'NOD',
          projectRole: 'CE',
          number: '00001',
          purposeCode: 'S2',
          revision: 'P01',
          sequence: 1,
          taskSequence: 1,
        }),
        createDeliverable('N52TB', {
          _id: 'demo_n52_2',
          packageItemNo: 2,
          type: 'M3',
          description: 'Federated Civil & Drainage 3D Corridor Model',
          status: 'Shared',
          phase: '0000',
          element: 'DR',
          spatial: 'ZZ',
          level: '000',
          informationType: 'M3',
          originator: 'NOD',
          projectRole: 'CE',
          number: '00002',
          purposeCode: 'S3',
          revision: 'P02',
          sequence: 2,
          taskSequence: 2,
        }),
      ],
      auditLog: [],
    },
  ];

  demoProjects.forEach((p) => {
    ensureCodeLists(p);
    p.rows = p.rows.map((r) => ({ ...r, documentNumber: r.documentNumber || buildNumber(r) }));
  });

  const res = await apiRequestJson<{ ok: true; seeded?: boolean; count?: number }>(
    '/api/workspace/testing-demo/seed',
    {
      method: 'POST',
      body: { demoProjects, adminEmail: params.adminEmail },
      operationType: OperationType.CREATE,
    }
  );
  emitWorkspaceTopic('projects');
  return {
    projectCount: res.count || (res.seeded ? demoProjects.length : 0),
    deliverableCount: demoProjects.reduce((sum, p) => sum + p.rows.length, 0),
  };
}

export async function resetTestingEnvironmentData(params: {
  adminUid: string;
  adminEmail: string;
  projects?: Project[];
  testingProjects?: Project[];
  workspaceUsers?: WorkspaceUser[];
}): Promise<{ projectCount: number; deliverableCount: number }> {
  await apiRequestJson('/api/workspace/testing-demo/reset', {
    method: 'POST',
    body: {},
    operationType: OperationType.DELETE,
  });
  const seeded = await seedTestingEnvironmentDemoData({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    workspaceUsers: params.workspaceUsers,
  });
  emitWorkspaceTopic('projects');
  return seeded;
}

// =========================================================================
// Subscriptions (Event Bus + Gentle Visibility-Aware Poll)
// =========================================================================

export function subscribeToWorkspaceMembers(
  onData: (members: WorkspaceUser[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  let cancelled = false;
  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; members: WorkspaceUser[] }>(
        '/api/workspace/members',
        { method: 'GET', operationType: OperationType.LIST }
      );
      if (!cancelled) onData(res.members || []);
    } catch (err) {
      if (typeof onError === 'function') onError(err);
    }
  };
  void load();
  const unsubTopic = subscribeTopic('members', () => void load());
  return () => {
    cancelled = true;
    unsubTopic();
  };
}

export function subscribeToUserPreferences(
  userUid: string,
  onData: (prefs: UserPreferencesData) => void
): Unsubscribe {
  if (!userUid) return () => {};
  let cancelled = false;
  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; preferences: UserPreferencesData }>(
        '/api/preferences',
        { method: 'GET', operationType: OperationType.GET }
      );
      if (!cancelled && res.preferences) {
        onData({
          activeProjectId: res.preferences.activeProjectId || '',
          activeEnvironment:
            res.preferences.activeEnvironment === 'testing' ? 'testing' : 'production',
          favoriteProjectIds: Array.isArray(res.preferences.favoriteProjectIds)
            ? res.preferences.favoriteProjectIds
            : [],
          recentProjectIds: Array.isArray(res.preferences.recentProjectIds)
            ? res.preferences.recentProjectIds
            : [],
          backupSettings: sanitizeLocalBackupSettings(res.preferences.backupSettings),
        });
      }
    } catch {
      // ignore transient errors
    }
  };
  void load();
  const unsubTopic = subscribeTopic('preferences', () => void load());
  return () => {
    cancelled = true;
    unsubTopic();
  };
}

export async function saveUserPreferences(
  userUid: string,
  prefs: Partial<UserPreferencesData>
): Promise<void> {
  if (!userUid) return;
  await apiRequestJson('/api/preferences', {
    method: 'PUT',
    body: prefs,
    operationType: OperationType.WRITE,
  });
  emitWorkspaceTopic('preferences');
}

export function subscribeToProjects(
  userEmail: string,
  _isAdmin: boolean,
  onData: (projects: Project[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!userEmail) {
    onData([]);
    return () => {};
  }
  let cancelled = false;
  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; projects: Project[] }>(
        '/api/projects',
        { method: 'GET', operationType: OperationType.LIST }
      );
      if (!cancelled) {
        const list = (res.projects || []).map((p) => {
          ensureCodeLists(p);
          return p;
        });
        onData(list);
      }
    } catch (err) {
      if (typeof onError === 'function') onError(err);
    }
  };
  void load();
  const unsubTopic = subscribeTopic('projects', () => void load());
  return () => {
    cancelled = true;
    unsubTopic();
  };
}

export function subscribeToProjectDeliverables(
  projectId: string,
  _projectCode: string,
  onData: (rows: Deliverable[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!projectId) {
    onData([]);
    return () => {};
  }
  let cancelled = false;
  let lastSyncToken = '';

  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; deliverables: Deliverable[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/deliverables`,
        { method: 'GET', operationType: OperationType.LIST }
      );
      if (!cancelled) onData(res.deliverables || []);
    } catch (err) {
      if (typeof onError === 'function') onError(err);
    }
  };

  void load();
  const unsubTopic = subscribeTopic(`deliverables:${projectId}`, () => void load());

  const pollId = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    void apiRequestJson<{ ok: true; token: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/sync-token`,
      { method: 'GET', operationType: OperationType.GET }
    )
      .then((res) => {
        if (cancelled) return;
        if (lastSyncToken && res.token !== lastSyncToken) {
          void load();
          emitWorkspaceTopic(`audit:${projectId}`);
          emitWorkspaceTopic(`presence:${projectId}`);
        }
        lastSyncToken = res.token;
      })
      .catch(() => undefined);
  }, 15_000);

  return () => {
    cancelled = true;
    unsubTopic();
    window.clearInterval(pollId);
  };
}

export async function fetchProjectDeliverablesOnce(
  projectId: string,
  _projectCode: string
): Promise<Deliverable[]> {
  if (!projectId) return [];
  const res = await apiRequestJson<{ ok: true; deliverables: Deliverable[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/deliverables`,
    { method: 'GET', operationType: OperationType.LIST }
  );
  return res.deliverables || [];
}

export function subscribeToProjectAuditLogs(
  projectId: string,
  onData: (logs: AuditLogEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!projectId) {
    onData([]);
    return () => {};
  }
  let cancelled = false;
  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; logs: AuditLogEntry[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/audit-logs`,
        { method: 'GET', operationType: OperationType.LIST }
      );
      if (!cancelled) onData(res.logs || []);
    } catch (err) {
      if (typeof onError === 'function') onError(err);
    }
  };
  void load();
  const unsubTopic = subscribeTopic(`audit:${projectId}`, () => void load());
  return () => {
    cancelled = true;
    unsubTopic();
  };
}

export function subscribeToProjectPresence(
  projectId: string,
  onData: (collaborators: ProjectPresence[]) => void
): Unsubscribe {
  if (!projectId) {
    onData([]);
    return () => {};
  }
  let cancelled = false;
  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; collaborators: ProjectPresence[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/presence`,
        { method: 'GET', operationType: OperationType.LIST }
      );
      if (!cancelled) onData(res.collaborators || []);
    } catch {
      // ignore transient errors
    }
  };
  void load();
  const unsubTopic = subscribeTopic(`presence:${projectId}`, () => void load());
  return () => {
    cancelled = true;
    unsubTopic();
  };
}

export async function upsertProjectPresence(params: {
  projectId: string;
  uid: string;
  displayName: string;
  role: UserRole;
  activeTab: ProjectPresence['activeTab'];
}): Promise<void> {
  if (!params.projectId) return;
  await apiRequestJson(`/api/projects/${encodeURIComponent(params.projectId)}/presence`, {
    method: 'PUT',
    body: { activeTab: params.activeTab },
    operationType: OperationType.WRITE,
  });
  emitWorkspaceTopic(`presence:${params.projectId}`);
}

export async function clearProjectPresence(projectId: string, _userUid: string): Promise<void> {
  if (!projectId) return;
  await apiRequestJson(`/api/projects/${encodeURIComponent(projectId)}/presence`, {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  }).catch(() => undefined);
}

export interface WorkspaceRefreshResult {
  ok: boolean;
  source: string;
  projectCount: number;
  deliverableCount: number;
  error?: string;
  projects: Project[];
  members: WorkspaceUser[];
  activeProjectRows?: Deliverable[];
  activeProjectAuditLogs?: AuditLogEntry[];
}

export async function refreshWorkspaceFromServer(params: {
  userEmail: string;
  isAdmin: boolean;
  activeProjectId?: string;
  activeProjectCode?: string;
}): Promise<WorkspaceRefreshResult> {
  try {
    const boot = await apiRequestJson<{
      ok: true;
      members: WorkspaceUser[];
      projects: Project[];
    }>('/api/workspace/bootstrap', {
      method: 'GET',
      operationType: OperationType.GET,
    });

    const projects = (boot.projects || []).map((p) => {
      ensureCodeLists(p);
      return p;
    });

    let activeProjectRows: Deliverable[] | undefined;
    let activeProjectAuditLogs: AuditLogEntry[] | undefined;
    if (params.activeProjectId) {
      const [delivRes, auditRes] = await Promise.all([
        apiRequestJson<{ ok: true; deliverables: Deliverable[] }>(
          `/api/projects/${encodeURIComponent(params.activeProjectId)}/deliverables`,
          { method: 'GET', operationType: OperationType.LIST }
        ).catch(() => ({ deliverables: [] })),
        apiRequestJson<{ ok: true; logs: AuditLogEntry[] }>(
          `/api/projects/${encodeURIComponent(params.activeProjectId)}/audit-logs`,
          { method: 'GET', operationType: OperationType.LIST }
        ).catch(() => ({ logs: [] })),
      ]);
      activeProjectRows = delivRes.deliverables;
      activeProjectAuditLogs = auditRes.logs;
    }

    emitWorkspaceTopic('projects');
    emitWorkspaceTopic('members');
    if (params.activeProjectId) {
      emitWorkspaceTopic(`deliverables:${params.activeProjectId}`);
      emitWorkspaceTopic(`audit:${params.activeProjectId}`);
    }

    const totalDeliverables = activeProjectRows
      ? activeProjectRows.length
      : projects.reduce((sum, p) => sum + (p.deliverableCount || p.rows.length || 0), 0);

    return {
      ok: true,
      source: 'Cloudflare D1',
      projectCount: projects.length,
      deliverableCount: totalDeliverables,
      projects,
      members: boot.members || [],
      activeProjectRows,
      activeProjectAuditLogs,
    };
  } catch (err) {
    return {
      ok: false,
      source: 'Cloudflare D1',
      projectCount: 0,
      deliverableCount: 0,
      error: err instanceof Error ? err.message : 'Unable to refresh from Cloudflare D1.',
      projects: [],
      members: [],
    };
  }
}

// =========================================================================
// Project & Deliverable Mutations
// =========================================================================

export async function createSharedProject(params: {
  project?: Project;
  name?: string;
  code?: string;
  environment?: 'production' | 'testing';
  ownerUid: string;
  ownerEmail?: string;
  creatorEmail?: string;
  workspaceMemberEmails?: string[];
  workspaceUsers?: WorkspaceUser[];
  users?: WorkspaceUser[];
}): Promise<Project> {
  const code = normalizeProjectCode(params.project?.code || params.code || 'PROJ');
  const name = (params.project?.name || params.name || code).trim().slice(0, 200);
  const project: Project = params.project
    ? { ...params.project, code, name }
    : {
        id: uid(),
        name,
        code,
        environment: params.environment || 'production',
        rows: [],
        auditLog: [],
      };
  ensureCodeLists(project);
  const memberEmails =
    params.workspaceMemberEmails ||
    (params.workspaceUsers || params.users || []).map((u) => u.email);

  const res = await apiRequestJson<{ ok: true; project: Project }>('/api/projects', {
    method: 'POST',
    body: {
      id: project.id,
      name: project.name,
      code: project.code,
      environment: project.environment || 'production',
      clientName: project.clientName || '',
      informationManager: project.informationManager || '',
      standard: project.standard || 'ISO 19650-2:2018 (National Annex)',
      codeLists: project.codeLists,
      rows: project.rows || [],
      memberEmails,
    },
    operationType: OperationType.CREATE,
  });
  emitWorkspaceTopic('projects');
  return res.project || project;
}

export async function updateSharedProjectMeta(params: {
  projectId: string;
  updates: {
    name?: string;
    code?: string;
    clientName?: string;
    informationManager?: string;
    standard?: string;
  };
}): Promise<void> {
  await apiRequestJson(`/api/projects/${encodeURIComponent(params.projectId)}`, {
    method: 'PATCH',
    body: params.updates,
    operationType: OperationType.UPDATE,
  });
  emitWorkspaceTopic('projects');
}

export async function saveSharedCodeLists(params: {
  projectId: string;
  projectCode: string;
  codeLists: Record<NamingKey, string[]>;
}): Promise<void> {
  const cleanLists = sanitizeCodeLists(params.codeLists, params.projectCode);
  await apiRequestJson(`/api/projects/${encodeURIComponent(params.projectId)}/code-lists`, {
    method: 'PUT',
    body: { codeLists: cleanLists },
    operationType: OperationType.UPDATE,
  });
  emitWorkspaceTopic('projects');
}

export async function deleteSharedProject(projectId: string): Promise<void> {
  await apiRequestJson(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  });
  emitWorkspaceTopic('projects');
}

export async function addSharedDeliverablesBatch(params: {
  project: Project;
  deliverables: Deliverable[];
  actorUid: string;
  auditEntries?: AuditLogEntry[];
}): Promise<void> {
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.project.id)}/deliverables/batch`,
    {
      method: 'POST',
      body: {
        deliverables: params.deliverables,
        auditEntries: params.auditEntries || [],
      },
      operationType: OperationType.CREATE,
    }
  );
  emitWorkspaceTopic(`deliverables:${params.project.id}`);
  emitWorkspaceTopic(`audit:${params.project.id}`);
  emitWorkspaceTopic('projects');
}

export async function updateSharedDeliverable(params: {
  project: Project;
  deliverableId: string;
  patch: Partial<Deliverable>;
  actorUid: string;
  auditEntry?: AuditLogEntry | null;
}): Promise<void> {
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.project.id)}/deliverables/${encodeURIComponent(
      params.deliverableId
    )}`,
    {
      method: 'PATCH',
      body: {
        patch: params.patch,
        auditEntry: params.auditEntry || undefined,
      },
      operationType: OperationType.UPDATE,
    }
  );
  emitWorkspaceTopic(`deliverables:${params.project.id}`);
  emitWorkspaceTopic(`audit:${params.project.id}`);
  emitWorkspaceTopic('projects');
}

export async function deleteSharedDeliverable(params: {
  project: Project;
  deliverableId: string;
  remainingRows: Deliverable[];
  auditEntry?: AuditLogEntry | null;
}): Promise<void> {
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.project.id)}/deliverables/${encodeURIComponent(
      params.deliverableId
    )}`,
    {
      method: 'DELETE',
      body: { auditEntry: params.auditEntry || undefined },
      operationType: OperationType.DELETE,
    }
  );
  emitWorkspaceTopic(`deliverables:${params.project.id}`);
  emitWorkspaceTopic(`audit:${params.project.id}`);
  emitWorkspaceTopic('projects');
}

export async function clearSharedProjectDeliverables(params: {
  project: Project;
  auditEntry?: AuditLogEntry | null;
}): Promise<void> {
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.project.id)}/deliverables`,
    {
      method: 'DELETE',
      body: { auditEntry: params.auditEntry || undefined },
      operationType: OperationType.DELETE,
    }
  );
  emitWorkspaceTopic(`deliverables:${params.project.id}`);
  emitWorkspaceTopic(`audit:${params.project.id}`);
  emitWorkspaceTopic('projects');
}

export async function importSharedDeliverablesBatch(params: {
  project: Project;
  importedRows?: Deliverable[];
  toCreate?: Deliverable[];
  toUpdate?: Deliverable[];
  mode?: 'append' | 'replace';
  actorUid: string;
  auditEntry?: AuditLogEntry | null;
  auditEntries?: AuditLogEntry[];
}): Promise<void> {
  const deliverables =
    params.importedRows || [...(params.toCreate || []), ...(params.toUpdate || [])];
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.project.id)}/deliverables/import`,
    {
      method: 'POST',
      body: {
        deliverables,
        mode: params.mode || 'append',
        auditEntry: params.auditEntry || undefined,
        auditEntries: params.auditEntries || undefined,
      },
      operationType: OperationType.WRITE,
    }
  );
  emitWorkspaceTopic(`deliverables:${params.project.id}`);
  emitWorkspaceTopic(`audit:${params.project.id}`);
  emitWorkspaceTopic('projects');
}

export async function clearSharedAuditLogs(projectId: string): Promise<void> {
  await apiRequestJson(`/api/projects/${encodeURIComponent(projectId)}/audit-logs`, {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  });
  emitWorkspaceTopic(`audit:${projectId}`);
}

// =========================================================================
// Workspace Members & Project Permissions
// =========================================================================

export async function addSharedWorkspaceMember(params: {
  name: string;
  email: string;
  role: UserRole;
  enterpriseRole?: EnterpriseRole;
  team?: string;
  permissions: UserPermissions;
  assignedProjectIds?: string[];
  projects: Project[];
  currentAdminEmail: string;
}): Promise<WorkspaceUser> {
  const res = await apiRequestJson<{ ok: true; member: WorkspaceUser }>(
    '/api/workspace/members',
    {
      method: 'POST',
      body: {
        name: params.name,
        email: params.email,
        role: params.role,
        enterpriseRole: params.enterpriseRole,
        team: params.team,
        permissions: params.permissions,
      },
      operationType: OperationType.CREATE,
    }
  );

  if (params.role !== 'Administrator' && params.projects.length > 0) {
    const allowedSet = new Set(
      params.assignedProjectIds !== undefined
        ? params.assignedProjectIds
        : params.projects.map((p) => p.id)
    );
    const memberKey = emailToKey(params.email);
    await Promise.all(
      params.projects.map((proj) =>
        apiRequestJson(
          `/api/projects/${encodeURIComponent(proj.id)}/members/${encodeURIComponent(memberKey)}`,
          {
            method: 'PUT',
            body: {
              email: params.email,
              enabled: allowedSet.has(proj.id),
              role: params.role,
              enterpriseRole: params.enterpriseRole,
              permissions: params.permissions,
            },
            operationType: OperationType.UPDATE,
          }
        ).catch(() => undefined)
      )
    );
  }

  emitWorkspaceTopic('members');
  emitWorkspaceTopic('projects');
  return res.member;
}

export async function updateSharedProjectMemberAccess(params: {
  project: Project;
  member: WorkspaceUser;
  access: ProjectMemberAccess & { enterpriseRole?: EnterpriseRole };
  allUsers: WorkspaceUser[];
}): Promise<void> {
  const memberKey = emailToKey(params.member.email);
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.project.id)}/members/${encodeURIComponent(memberKey)}`,
    {
      method: 'PUT',
      body: {
        email: params.member.email,
        enabled: params.access.enabled,
        role: params.access.role,
        enterpriseRole: params.access.enterpriseRole,
        permissions: params.access.permissions,
      },
      operationType: OperationType.UPDATE,
    }
  );
  emitWorkspaceTopic('projects');
}

export async function updateSharedProjectWiseConfig(params: {
  projectId: string;
  config: ProjectWiseConfig;
}): Promise<void> {
  const clean = sanitizeProjectWiseConfig(params.config) || defaultProjectWiseConfig();
  await apiRequestJson(`/api/projects/${encodeURIComponent(params.projectId)}/projectwise-legacy`, {
    method: 'PUT',
    body: { projectWise: clean },
    operationType: OperationType.UPDATE,
  });
  emitWorkspaceTopic('projects');
}

export async function updateSharedWorkspaceMemberRole(params: {
  memberId: string;
  email: string;
  role: UserRole;
  enterpriseRole?: EnterpriseRole;
  permissions: UserPermissions;
  projects: Project[];
}): Promise<void> {
  await apiRequestJson(`/api/workspace/members/${encodeURIComponent(params.memberId)}`, {
    method: 'PATCH',
    body: {
      role: params.role,
      enterpriseRole: params.enterpriseRole,
      permissions: params.permissions,
    },
    operationType: OperationType.UPDATE,
  });
  emitWorkspaceTopic('members');
  emitWorkspaceTopic('projects');
}

export async function updateSharedWorkspaceMemberPermissions(params: {
  memberId: string;
  role: UserRole;
  permissions: UserPermissions;
}): Promise<void> {
  await apiRequestJson(`/api/workspace/members/${encodeURIComponent(params.memberId)}`, {
    method: 'PATCH',
    body: { role: params.role, permissions: params.permissions },
    operationType: OperationType.UPDATE,
  });
  emitWorkspaceTopic('members');
}

export async function removeSharedWorkspaceMember(params: {
  memberId: string;
  email: string;
  projects: Project[];
}): Promise<void> {
  await apiRequestJson(`/api/workspace/members/${encodeURIComponent(params.memberId)}`, {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  });
  emitWorkspaceTopic('members');
  emitWorkspaceTopic('projects');
}

// =========================================================================
// Workspace Server Settings & Cloud Server Diagnostics
// =========================================================================

export function defaultWorkspaceServerSettings(): WorkspaceServerSettings {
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

export function sanitizeWorkspaceServerSettings(
  raw: unknown
): WorkspaceServerSettings {
  const defaults = defaultWorkspaceServerSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const r = raw as Partial<WorkspaceServerSettings>;
  const env: ServerEnvironment =
    r.environment === 'staging' || r.environment === 'sandbox' || r.environment === 'testing'
      ? r.environment
      : 'production';
  const format: BackupExportFormat =
    r.defaultBackupFormat === 'csv' || r.defaultBackupFormat === 'xls'
      ? r.defaultBackupFormat
      : 'json';
  const heartbeat = Number(r.presenceHeartbeatSeconds);

  const customServers: CustomCloudServer[] = Array.isArray(r.customCloudServers)
    ? r.customCloudServers
        .filter((item): item is CustomCloudServer => Boolean(item && typeof item === 'object'))
        .slice(0, 20)
        .map((item) => ({
          id: String(item.id || uid()).slice(0, 64),
          name: String(item.name || 'Custom Server').slice(0, 100),
          url: String(item.url || '').slice(0, 300),
          workspaceId: String(item.workspaceId || 'default').slice(0, 128),
          environment:
            item.environment === 'staging' ||
            item.environment === 'sandbox' ||
            item.environment === 'testing'
              ? item.environment
              : 'production',
          syncDirection: (
            item.syncDirection === 'push' ||
            item.syncDirection === 'pull' ||
            item.syncDirection === 'manual'
              ? item.syncDirection
              : 'bidirectional'
          ) as CloudSyncDirection,
          createdAt: String(item.createdAt || new Date().toISOString()).slice(0, 64),
          lastTestedAt: item.lastTestedAt ? String(item.lastTestedAt).slice(0, 64) : undefined,
          lastSyncedAt: item.lastSyncedAt ? String(item.lastSyncedAt).slice(0, 64) : undefined,
          lastStatus: item.lastStatus,
          lastStatusMessage: item.lastStatusMessage ? String(item.lastStatusMessage).slice(0, 200) : undefined,
        }))
    : [];

  return {
    serverLabel: String(r.serverLabel || defaults.serverLabel).trim().slice(0, 120) || defaults.serverLabel,
    environment: env,
    realtimeSyncEnabled:
      typeof r.realtimeSyncEnabled === 'boolean' ? r.realtimeSyncEnabled : defaults.realtimeSyncEnabled,
    presenceHeartbeatSeconds:
      Number.isFinite(heartbeat) && heartbeat >= 15 && heartbeat <= 300
        ? Math.round(heartbeat)
        : defaults.presenceHeartbeatSeconds,
    enforceUniqueDocNumbers:
      typeof r.enforceUniqueDocNumbers === 'boolean' ? r.enforceUniqueDocNumbers : defaults.enforceUniqueDocNumbers,
    auditTrailEnabled:
      typeof r.auditTrailEnabled === 'boolean' ? r.auditTrailEnabled : defaults.auditTrailEnabled,
    autoBackupPolicyEnabled:
      typeof r.autoBackupPolicyEnabled === 'boolean' ? r.autoBackupPolicyEnabled : defaults.autoBackupPolicyEnabled,
    defaultBackupFormat: format,
    requireRevisionOnShared:
      typeof r.requireRevisionOnShared === 'boolean' ? r.requireRevisionOnShared : defaults.requireRevisionOnShared,
    webhookUrl: typeof r.webhookUrl === 'string' ? r.webhookUrl.trim().slice(0, 300) : '',
    activeCloudServerId:
      typeof r.activeCloudServerId === 'string' && r.activeCloudServerId.trim()
        ? r.activeCloudServerId.trim().slice(0, 64)
        : defaults.activeCloudServerId,
    customCloudServers: customServers,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
  };
}

export function subscribeToWorkspaceServerSettings(
  onData: (settings: WorkspaceServerSettings) => void
): Unsubscribe {
  let cancelled = false;
  const load = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; settings: WorkspaceServerSettings }>(
        '/api/workspace/settings',
        { method: 'GET', operationType: OperationType.GET }
      );
      if (!cancelled) onData(sanitizeWorkspaceServerSettings(res.settings));
    } catch {
      if (!cancelled) onData(defaultWorkspaceServerSettings());
    }
  };
  void load();
  const unsub = subscribeTopic('server-settings', () => void load());
  return () => {
    cancelled = true;
    unsub();
  };
}

export async function saveWorkspaceServerSettings(params: {
  settings: WorkspaceServerSettings;
  actorUid: string;
}): Promise<WorkspaceServerSettings> {
  const clean = sanitizeWorkspaceServerSettings(params.settings);
  const res = await apiRequestJson<{ ok: true; settings?: WorkspaceServerSettings }>(
    '/api/workspace/settings',
    {
      method: 'PUT',
      body: clean,
      operationType: OperationType.WRITE,
    }
  );
  emitWorkspaceTopic('server-settings');
  return res.settings ? sanitizeWorkspaceServerSettings(res.settings) : clean;
}

export interface CloudServerDiagnosticResult {
  ok: boolean;
  serverName: string;
  endpointUrl: string;
  latencyMs: number;
  statusCode?: number;
  checkedAt: string;
  error?: string;
  message: string;
}

export async function checkCloudServerLatency(
  activeCustomServer?: CustomCloudServer | WorkspaceServerSettings
): Promise<CloudServerDiagnosticResult> {
  const isCustom =
    activeCustomServer &&
    'url' in activeCustomServer &&
    typeof activeCustomServer.url === 'string';
  if (isCustom) {
    return testCustomCloudServerConnection(
      activeCustomServer.url,
      activeCustomServer.workspaceId,
      activeCustomServer.name
    );
  }
  const start = performance.now();
  const endpointUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/health` : '/api/health';
  try {
    const resp = await fetch('/api/health', { method: 'GET' });
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: resp.ok,
      serverName: 'Cloudflare Workers + D1 & R2',
      endpointUrl,
      latencyMs,
      statusCode: resp.status,
      checkedAt: new Date().toISOString(),
      error: resp.ok ? undefined : `Health check returned HTTP ${resp.status}.`,
      message: resp.ok
        ? `Connected to Cloudflare Workers + D1 & R2 (${latencyMs} ms round-trip).`
        : `Health check returned HTTP ${resp.status}.`,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Unable to reach Cloudflare Workers server.';
    return {
      ok: false,
      serverName: 'Cloudflare Workers + D1 & R2',
      endpointUrl,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      checkedAt: new Date().toISOString(),
      error: msg,
      message: msg,
    };
  }
}

export async function testCustomCloudServerConnection(
  url: string,
  workspaceId = '',
  serverName = 'Custom Cloud Server'
): Promise<CloudServerDiagnosticResult> {
  try {
    const res = await apiRequestJson<{
      ok: boolean;
      latencyMs?: number;
      statusCode?: number;
      checkedAt?: string;
      message?: string;
      error?: string;
    }>('/api/cloud-servers/test', {
      method: 'POST',
      body: { url, workspaceId },
      operationType: OperationType.GET,
    });
    return {
      ok: Boolean(res.ok),
      serverName,
      endpointUrl: url,
      latencyMs: Number(res.latencyMs || 0),
      statusCode: res.statusCode,
      checkedAt: res.checkedAt || new Date().toISOString(),
      error: res.ok ? undefined : res.error || res.message || 'Connection test failed.',
      message: res.message || (res.ok ? 'Connected.' : 'Connection test failed.'),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection test failed.';
    return {
      ok: false,
      serverName,
      endpointUrl: url,
      latencyMs: 0,
      checkedAt: new Date().toISOString(),
      error: msg,
      message: msg,
    };
  }
}

export async function syncWithCustomCloudServer(params: {
  server: CustomCloudServer;
  direction: 'push' | 'pull';
  projects?: Project[];
  users?: WorkspaceUser[];
  currentProjects?: Project[];
  currentUsers?: WorkspaceUser[];
}): Promise<{
  ok: boolean;
  pulledProjects?: Project[];
  syncedAt: string;
  message: string;
}> {
  const projectsList = params.currentProjects || params.projects || [];
  const usersList = params.currentUsers || params.users || [];
  const res = await apiRequestJson<{
    ok: boolean;
    workspace?: { projects?: Array<Record<string, unknown>> };
    syncedAt?: string;
    error?: string;
  }>('/api/cloud-servers/sync', {
    method: 'POST',
    body: {
      url: params.server.url,
      workspaceId: params.server.workspaceId,
      direction: params.direction,
      workspace:
        params.direction === 'push'
          ? { projects: projectsList, users: usersList }
          : undefined,
    },
    operationType: OperationType.WRITE,
  });

  if (params.direction === 'pull') {
    const rawProjects = res.workspace?.projects || [];
    const pulledProjects: Project[] = rawProjects.map((p) => {
      const code = normalizeProjectCode(String(p.code || 'PROJ'));
      const proj: Project = {
        id: isValidIdStr(p.id) ? p.id : uid(),
        name: String(p.name || code).slice(0, 200),
        code,
        environment: p.environment === 'testing' ? 'testing' : 'production',
        rows: Array.isArray(p.rows)
          ? (p.rows as Array<Partial<Deliverable>>).map((r) => createDeliverable(code, r))
          : [],
        auditLog: Array.isArray(p.auditLog) ? (p.auditLog as AuditLogEntry[]) : [],
      };
      ensureCodeLists(proj);
      return proj;
    });
    return {
      ok: true,
      pulledProjects,
      syncedAt: res.syncedAt || new Date().toISOString(),
      message: `Pulled ${pulledProjects.length} project(s) from ${params.server.name}.`,
    };
  }

  return {
    ok: true,
    syncedAt: res.syncedAt || new Date().toISOString(),
    message: `Pushed ${projectsList.length} project(s) to ${params.server.name}.`,
  };
}

export async function restoreProjectsFromBackup(params: {
  projects: Project[];
  ownerUid: string;
  ownerEmail: string;
  workspaceUsers: WorkspaceUser[];
}): Promise<{ restoredProjects: number; restoredDeliverables: number }> {
  const res = await apiRequestJson<{
    ok: true;
    restoredProjects: number;
    restoredDeliverables: number;
  }>('/api/workspace/restore', {
    method: 'POST',
    body: { projects: params.projects },
    operationType: OperationType.WRITE,
  });
  emitWorkspaceTopic('projects');
  return {
    restoredProjects: res.restoredProjects,
    restoredDeliverables: res.restoredDeliverables,
  };
}
