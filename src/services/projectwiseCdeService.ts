import { apiRequestJson, OperationType } from './authClient';
import {
  CdeAuthMethod,
  CdeIntegrationConfig,
  CdeSyncFrequency,
  CredentialStorageMode,
  Deliverable,
  ExternalIntegrationProvider,
  ExternalIntegrationRecord,
  Project,
  PwAttributeMapping,
  PwAuditEventType,
  PwAuditLogEntry,
  PwDocument,
  PwEnvironment,
  PwFolder,
  PwMappingDirection,
  PwPlaceholderRequest,
  PwSyncHistoryEntry,
  UserRole,
  WsgConnectionTestResponse,
} from '../types';
import { uid } from '../utils/helpers';
import { emitWorkspaceTopic, updateSharedDeliverable } from './worksharingService';

export type Unsubscribe = () => void;

export function defaultCdeIntegrationConfig(projectId: string): CdeIntegrationConfig {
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

interface CdeStatePayload {
  ok: true;
  config: CdeIntegrationConfig;
  documents: PwDocument[];
  folders: PwFolder[];
  environments: PwEnvironment[];
  mappings: PwAttributeMapping[];
  syncHistory: PwSyncHistoryEntry[];
  placeholderRequests: PwPlaceholderRequest[];
  auditLogs: PwAuditLogEntry[];
}

const cdeStateListeners = new Map<string, Set<(state: CdeStatePayload) => void>>();
const cdeStateCache = new Map<string, CdeStatePayload>();
const cdeStateInFlight = new Map<string, Promise<CdeStatePayload | null>>();

async function fetchCdeState(projectId: string, force = false): Promise<CdeStatePayload | null> {
  if (!projectId) return null;
  if (!force && cdeStateInFlight.has(projectId)) {
    return cdeStateInFlight.get(projectId)!;
  }
  const p = apiRequestJson<CdeStatePayload>(
    `/api/projects/${encodeURIComponent(projectId)}/cde-state`,
    { method: 'GET', operationType: OperationType.GET }
  )
    .then((state) => {
      cdeStateCache.set(projectId, state);
      cdeStateListeners.get(projectId)?.forEach((fn) => {
        try {
          fn(state);
        } catch {
          // ignore
        }
      });
      return state;
    })
    .catch(() => cdeStateCache.get(projectId) || null)
    .finally(() => {
      cdeStateInFlight.delete(projectId);
    });
  cdeStateInFlight.set(projectId, p);
  return p;
}

function subscribeCdeTopic<T>(
  projectId: string,
  selector: (s: CdeStatePayload) => T,
  fallback: T,
  onData: (val: T) => void
): Unsubscribe {
  if (!projectId) {
    onData(fallback);
    return () => {};
  }
  let cancelled = false;
  const cached = cdeStateCache.get(projectId);
  if (cached) {
    onData(selector(cached));
  }
  const listener = (state: CdeStatePayload) => {
    if (!cancelled) onData(selector(state));
  };
  if (!cdeStateListeners.has(projectId)) {
    cdeStateListeners.set(projectId, new Set());
  }
  cdeStateListeners.get(projectId)!.add(listener);

  if (!cached) {
    void fetchCdeState(projectId);
  }
  return () => {
    cancelled = true;
    cdeStateListeners.get(projectId)?.delete(listener);
  };
}

export function subscribeToCdeConfig(
  projectId: string,
  onData: (config: CdeIntegrationConfig) => void
): Unsubscribe {
  return subscribeCdeTopic(
    projectId,
    (s) => s.config || defaultCdeIntegrationConfig(projectId),
    defaultCdeIntegrationConfig(projectId),
    onData
  );
}

export function subscribeToPwDocuments(
  projectId: string,
  onData: (docs: PwDocument[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.documents || [], [], onData);
}

export function subscribeToPwFolders(
  projectId: string,
  onData: (folders: PwFolder[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.folders || [], [], onData);
}

export function subscribeToPwEnvironments(
  projectId: string,
  onData: (envs: PwEnvironment[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.environments || [], [], onData);
}

export function subscribeToPwAttributeMappings(
  projectId: string,
  onData: (mappings: PwAttributeMapping[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.mappings || [], [], onData);
}

export function subscribeToPwSyncHistory(
  projectId: string,
  onData: (history: PwSyncHistoryEntry[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.syncHistory || [], [], onData);
}

export function subscribeToPwPlaceholderRequests(
  projectId: string,
  onData: (reqs: PwPlaceholderRequest[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.placeholderRequests || [], [], onData);
}

export function subscribeToPwAuditLogs(
  projectId: string,
  onData: (logs: PwAuditLogEntry[]) => void
): Unsubscribe {
  return subscribeCdeTopic(projectId, (s) => s.auditLogs || [], [], onData);
}

// =========================================================================
// Writers (compatible with both Project object & projectId call signatures)
// =========================================================================

export async function saveCdeConfigDoc(params: {
  project?: Project;
  projectId?: string;
  config: Partial<CdeIntegrationConfig>;
  actorUid: string;
  actorEmail?: string;
}): Promise<void> {
  const pid = params.projectId || params.project?.id || '';
  if (!pid) throw new Error('Project ID is required.');
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(pid)}/cde-config`,
    {
      method: 'PUT',
      body: params.config,
      operationType: OperationType.WRITE,
    }
  );
  await fetchCdeState(pid, true);
}

export async function recordPwAuditLog(params: {
  project?: Project;
  projectId?: string;
  user?: string;
  actorEmail?: string;
  userRole: UserRole;
  eventType: PwAuditEventType;
  target?: string;
  status: 'success' | 'failure' | 'warning';
  errorMessage?: string;
  summary: string;
  actorUid: string;
}): Promise<void> {
  const pid = params.projectId || params.project?.id || '';
  if (!pid) return;
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(pid)}/pw-audit-logs`,
    {
      method: 'POST',
      body: {
        id: uid(),
        timestamp: new Date().toISOString(),
        user: params.user || params.actorEmail || 'Workspace User',
        userRole: params.userRole,
        eventType: params.eventType,
        target: params.target || '',
        status: params.status,
        errorMessage: params.errorMessage || '',
        summary: params.summary,
      },
      operationType: OperationType.CREATE,
    }
  );
  await fetchCdeState(pid, true);
}

export async function recordPwSyncHistory(params: {
  projectId: string;
  entry: PwSyncHistoryEntry;
  actorUid: string;
}): Promise<void> {
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(params.projectId)}/pw-sync-history`,
    {
      method: 'POST',
      body: params.entry,
      operationType: OperationType.CREATE,
    }
  );
  await fetchCdeState(params.projectId, true);
}

export async function savePwAttributeMapping(params: {
  project?: Project;
  projectId?: string;
  mapping: Omit<PwAttributeMapping, 'projectId'> & { projectId?: string };
  actorUid: string;
  actorEmail?: string;
}): Promise<void> {
  const pid = params.projectId || params.project?.id || params.mapping.projectId || '';
  if (!pid) throw new Error('Project ID is required.');
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(pid)}/pw-mappings/${encodeURIComponent(
      params.mapping.id
    )}`,
    {
      method: 'PUT',
      body: {
        id: params.mapping.id,
        pwAttribute: params.mapping.pwAttribute,
        pwDisplayLabel: params.mapping.pwDisplayLabel || params.mapping.pwAttribute,
        midpField: params.mapping.midpField,
        direction: params.mapping.direction as PwMappingDirection,
        enabled: params.mapping.enabled,
      },
      operationType: OperationType.WRITE,
    }
  );
  await fetchCdeState(pid, true);
}

export async function deletePwAttributeMapping(
  projectIdOrParams: string | { projectId: string; mappingId: string },
  maybeMappingId?: string
): Promise<void> {
  const pid = typeof projectIdOrParams === 'string' ? projectIdOrParams : projectIdOrParams.projectId;
  const mappingId =
    typeof projectIdOrParams === 'string' ? maybeMappingId || '' : projectIdOrParams.mappingId;
  if (!pid || !mappingId) return;
  await apiRequestJson(
    `/api/projects/${encodeURIComponent(pid)}/pw-mappings/${encodeURIComponent(mappingId)}`,
    {
      method: 'DELETE',
      operationType: OperationType.DELETE,
    }
  );
  await fetchCdeState(pid, true);
}

// =========================================================================
// Server-Side ProjectWise WSG Proxy Calls
// =========================================================================

export interface SaveCredentialsPayload {
  serverUrl: string;
  authMethod: CdeAuthMethod;
  username?: string;
  password?: string;
  oauthToken?: string;
  clientId?: string;
  clientSecret?: string;
  tokenUrl?: string;
  scope?: string;
  repositoryId: string;
  classDisplayLabel?: string;
  environmentName?: string;
  rootFolder?: string;
  rootFolderGuid?: string;
  syncFrequency: CdeSyncFrequency;
  enabled: boolean;
}

export async function saveCdeCredentialsApi(
  projectId: string,
  payload: SaveCredentialsPayload
): Promise<{
  hasSavedCredentials: boolean;
  usernameHint: string;
  storageMode: CredentialStorageMode;
  secretName: string;
  warning?: string;
  nextSyncAt: string;
}> {
  const data = await apiRequestJson<{
    ok: boolean;
    hasSavedCredentials?: boolean;
    usernameHint?: string;
    storageMode?: CredentialStorageMode;
    secretName?: string;
    warning?: string;
    nextSyncAt?: string;
  }>(`/api/projectwise/${encodeURIComponent(projectId)}/credentials`, {
    method: 'POST',
    body: payload,
    operationType: OperationType.WRITE,
  });
  await fetchCdeState(projectId, true);
  return {
    hasSavedCredentials: Boolean(data.hasSavedCredentials),
    usernameHint: data.usernameHint || '',
    storageMode: (data.storageMode || 'encrypted_vault') as CredentialStorageMode,
    secretName: data.secretName || '',
    warning: data.warning,
    nextSyncAt: data.nextSyncAt || '',
  };
}

export async function testCdeConnectionApi(
  projectId: string,
  payload: SaveCredentialsPayload
): Promise<WsgConnectionTestResponse> {
  const data: WsgConnectionTestResponse = await apiRequestJson<WsgConnectionTestResponse>(
    `/api/projectwise/${encodeURIComponent(projectId)}/test-connection`,
    {
      method: 'POST',
      body: payload,
      operationType: OperationType.GET,
    }
  ).catch(
    (err): WsgConnectionTestResponse => ({
      ok: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Connection test failed.',
      checkedAt: new Date().toISOString(),
    })
  );
  await fetchCdeState(projectId, true);
  return {
    ok: Boolean(data.ok),
    status: data.status || (data.ok ? 'connected' : 'error'),
    httpStatus: data.httpStatus,
    latencyMs: data.latencyMs,
    wsgVersion: data.wsgVersion,
    repositoriesFound: data.repositoriesFound || [],
    discoveredClasses: data.discoveredClasses || [],
    message: data.message || 'Checked connection.',
    storageMode: data.storageMode,
    secretWarning: data.secretWarning,
    checkedAt: data.checkedAt || new Date().toISOString(),
  };
}

export async function runCdeSyncWorkflow(params: {
  project: Project;
  config: CdeIntegrationConfig;
  scope: 'documents' | 'environments' | 'folders' | 'all';
  mappings: PwAttributeMapping[];
  environments: PwEnvironment[];
  actorUid: string;
  actorEmail?: string;
  actorName?: string;
  userRole?: UserRole;
  actorRole?: UserRole;
  triggerType?: 'manual' | 'scheduled';
  incremental?: boolean;
}): Promise<{
  ok: boolean;
  documents: PwDocument[];
  folders: PwFolder[];
  environments: PwEnvironment[];
  documentsCount: number;
  foldersCount: number;
  environmentsCount: number;
  summary: string;
  error?: string;
  errorMessage?: string;
}> {
  const { project, config, scope, mappings, environments, actorUid } = params;
  const actorName = params.actorName || params.actorEmail || 'Workspace User';
  const actorRole: UserRole = params.actorRole || params.userRole || 'Project Manager';
  const startedAt = new Date().toISOString();
  const historyId = uid();

  const matchedEnv = environments.find(
    (e) =>
      config.environmentName &&
      (e.environmentName.toLowerCase() === config.environmentName.toLowerCase() ||
        e.displayLabel.toLowerCase() === config.environmentName.toLowerCase())
  );

  try {
    const res = await apiRequestJson<{
      ok: boolean;
      status: string;
      completedAt: string;
      nextSyncAt?: string;
      environments: PwEnvironment[];
      folders: PwFolder[];
      documents: PwDocument[];
      error?: string;
    }>(`/api/projectwise/${encodeURIComponent(project.id)}/sync`, {
      method: 'POST',
      body: {
        scope,
        serverUrl: config.serverUrl,
        repositoryId: config.repositoryId,
        classDisplayLabel: config.classDisplayLabel,
        environmentName: config.environmentName,
        rootFolder: config.rootFolder,
        rootFolderGuid: config.rootFolderGuid,
        syncFrequency: config.syncFrequency,
        modifiedSince: params.incremental && config.lastSyncAt ? config.lastSyncAt : undefined,
        resolvedWsgClass: matchedEnv?.wsgClassName,
        mappings: mappings.map((m) => ({
          pwAttribute: m.pwAttribute,
          midpField: m.midpField,
          direction: m.direction,
          enabled: m.enabled,
        })),
      },
      operationType: OperationType.WRITE,
    });

    const summary = `Synced ${res.documents.length} document(s), ${res.folders.length} folder(s), ${res.environments.length} environment(s).`;
    await recordPwSyncHistory({
      projectId: project.id,
      actorUid,
      entry: {
        id: historyId,
        projectId: project.id,
        syncScope: scope,
        triggerType: params.triggerType || 'manual',
        status: 'completed',
        startedAt,
        completedAt: res.completedAt || new Date().toISOString(),
        documentsProcessed: res.documents.length,
        foldersProcessed: res.folders.length,
        environmentsProcessed: res.environments.length,
        retryCount: 0,
        summary,
      },
    });
    await recordPwAuditLog({
      projectId: project.id,
      user: actorName,
      userRole: actorRole,
      eventType: 'sync_completed',
      target: config.repositoryId,
      status: 'success',
      summary,
      actorUid,
    });

    if (res.documents.length > 0 && project.rows.length > 0) {
      const byNum = new Map<string, PwDocument>();
      res.documents.forEach((d) => {
        if (d.documentNumber) byNum.set(d.documentNumber.trim().toUpperCase(), d);
      });
      for (const row of project.rows) {
        const match = byNum.get(String(row.documentNumber || '').trim().toUpperCase());
        if (match && (!row.cdeDocumentUrl || row.projectWiseId !== match.documentGuid)) {
          await updateSharedDeliverable({
            project,
            deliverableId: row._id,
            patch: {
              projectWiseId: match.documentGuid,
              cdeDocumentRevision: match.revision || row.cdeDocumentRevision,
              cdeDocumentUrl: match.projectWiseLink || row.cdeDocumentUrl,
              cdeVerificationStatus: 'Matched',
              cdeLastSyncedAt: new Date().toISOString(),
            },
            actorUid,
          }).catch(() => undefined);
        }
      }
      emitWorkspaceTopic(`deliverables:${project.id}`);
    }

    await fetchCdeState(project.id, true);
    return {
      ok: true,
      documents: res.documents,
      folders: res.folders,
      environments: res.environments,
      documentsCount: res.documents.length,
      foldersCount: res.folders.length,
      environmentsCount: res.environments.length,
      summary,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'ProjectWise synchronisation failed.';
    await recordPwSyncHistory({
      projectId: project.id,
      actorUid,
      entry: {
        id: historyId,
        projectId: project.id,
        syncScope: scope,
        triggerType: params.triggerType || 'manual',
        status: errMsg.includes('Configuration Required') ? 'configuration_required' : 'failed',
        startedAt,
        completedAt: new Date().toISOString(),
        documentsProcessed: 0,
        foldersProcessed: 0,
        environmentsProcessed: 0,
        retryCount: 0,
        errorMessage: errMsg,
        summary: `ProjectWise ${scope} sync failed: ${errMsg}`,
      },
    }).catch(() => undefined);
    await fetchCdeState(project.id, true);
    return {
      ok: false,
      documents: [],
      folders: [],
      environments: [],
      documentsCount: 0,
      foldersCount: 0,
      environmentsCount: 0,
      summary: `Sync failed: ${errMsg}`,
      error: errMsg,
      errorMessage: errMsg,
    };
  }
}

export async function disconnectCdeIntegration(params: {
  project?: Project;
  projectId?: string;
  config?: CdeIntegrationConfig;
  actorUid: string;
  actorEmail?: string;
  actorName?: string;
  userRole?: UserRole;
  actorRole?: UserRole;
}): Promise<void> {
  const pid = params.projectId || params.project?.id || '';
  if (!pid) return;
  const actorName = params.actorName || params.actorEmail || 'Workspace User';
  const actorRole: UserRole = params.actorRole || params.userRole || 'Administrator';
  await apiRequestJson(
    `/api/projectwise/${encodeURIComponent(pid)}/disconnect`,
    { method: 'POST', body: {}, operationType: OperationType.WRITE }
  );
  await recordPwAuditLog({
    projectId: pid,
    user: actorName,
    userRole: actorRole,
    eventType: 'disconnected',
    target: 'projectwise',
    status: 'warning',
    summary: 'Disconnected ProjectWise integration and purged saved encrypted credentials.',
    actorUid: params.actorUid,
  });
  await fetchCdeState(pid, true);
}

export async function createCdePlaceholderWorkflow(params: {
  project: Project;
  config: CdeIntegrationConfig;
  deliverable?: Deliverable | null;
  deliverableId?: string;
  documentNumber: string;
  documentName: string;
  description?: string;
  destinationFolderGuid: string;
  destinationFolderPath?: string;
  environmentName?: string;
  attributes?: Record<string, string>;
  existingPwDocs?: PwDocument[];
  actorUid: string;
  actorEmail?: string;
  actorName?: string;
  userRole?: UserRole;
  actorRole?: UserRole;
}): Promise<PwPlaceholderRequest & { documentGuid?: string; error?: string }> {
  const existingDocs =
    params.existingPwDocs || cdeStateCache.get(params.project.id)?.documents || [];
  const dup = existingDocs.find(
    (d) =>
      d.documentNumber.trim().toUpperCase() === params.documentNumber.trim().toUpperCase() &&
      d.folderGuid === params.destinationFolderGuid
  );
  const reqId = uid();
  const actorName = params.actorName || params.actorEmail || 'Workspace User';
  const targetDelivId = params.deliverableId || params.deliverable?._id;

  if (dup) {
    const skipped: PwPlaceholderRequest & { documentGuid?: string; error?: string } = {
      id: reqId,
      projectId: params.project.id,
      requestType: 'placeholder',
      deliverableId: targetDelivId,
      documentNumber: params.documentNumber,
      documentName: params.documentName,
      destinationFolderGuid: params.destinationFolderGuid,
      destinationFolderPath: params.destinationFolderPath,
      environmentName: params.environmentName || params.config.environmentName,
      status: 'skipped_duplicate',
      resultingGuid: dup.documentGuid,
      documentGuid: dup.documentGuid,
      resultingUrl: dup.projectWiseLink,
      errorMessage: 'A document with this Document Number already exists in the selected folder.',
      error: 'A document with this Document Number already exists in the selected folder.',
      requestedBy: actorName,
    };
    await apiRequestJson(`/api/projects/${encodeURIComponent(params.project.id)}/pw-placeholders/${reqId}`, {
      method: 'POST',
      body: skipped,
      operationType: OperationType.CREATE,
    });
    await fetchCdeState(params.project.id, true);
    return skipped;
  }

  try {
    const res = await apiRequestJson<{ ok: true; resultingGuid: string; resultingUrl: string }>(
      `/api/projectwise/${encodeURIComponent(params.project.id)}/placeholders`,
      {
        method: 'POST',
        body: {
          serverUrl: params.config.serverUrl,
          repositoryId: params.config.repositoryId,
          environmentName: params.environmentName || params.config.environmentName,
          documentNumber: params.documentNumber,
          documentName: params.documentName,
          description: params.description || params.documentName,
          destinationFolderGuid: params.destinationFolderGuid,
          attributes: params.attributes,
        },
        operationType: OperationType.CREATE,
      }
    );

    const createdReq: PwPlaceholderRequest & { documentGuid?: string } = {
      id: reqId,
      projectId: params.project.id,
      requestType: 'placeholder',
      deliverableId: targetDelivId,
      documentNumber: params.documentNumber,
      documentName: params.documentName,
      destinationFolderGuid: params.destinationFolderGuid,
      destinationFolderPath: params.destinationFolderPath,
      environmentName: params.environmentName || params.config.environmentName,
      status: 'created',
      resultingGuid: res.resultingGuid,
      documentGuid: res.resultingGuid,
      resultingUrl: res.resultingUrl,
      requestedBy: actorName,
    };

    await apiRequestJson(`/api/projects/${encodeURIComponent(params.project.id)}/pw-placeholders/${reqId}`, {
      method: 'POST',
      body: createdReq,
      operationType: OperationType.CREATE,
    });

    if (targetDelivId) {
      await updateSharedDeliverable({
        project: params.project,
        deliverableId: targetDelivId,
        patch: {
          projectWiseId: res.resultingGuid,
          cdeDocumentUrl: res.resultingUrl,
          cdeVerificationStatus: 'Placeholder Only',
          cdeLastSyncedAt: new Date().toISOString(),
        },
        actorUid: params.actorUid,
      }).catch(() => undefined);
    }

    await fetchCdeState(params.project.id, true);
    return createdReq;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to create placeholder.';
    return {
      id: reqId,
      projectId: params.project.id,
      requestType: 'placeholder',
      deliverableId: targetDelivId,
      documentNumber: params.documentNumber,
      documentName: params.documentName,
      destinationFolderGuid: params.destinationFolderGuid,
      destinationFolderPath: params.destinationFolderPath,
      environmentName: params.environmentName || params.config.environmentName,
      status: 'failed',
      errorMessage: msg,
      error: msg,
      requestedBy: actorName,
    };
  }
}

export async function createCdeFromTemplateWorkflow(params: {
  project: Project;
  config: CdeIntegrationConfig;
  deliverable?: Deliverable | null;
  deliverableId?: string;
  templateDocumentGuid: string;
  templateFolderGuid?: string;
  destinationFolderGuid: string;
  destinationFolderPath?: string;
  newDocumentNumber: string;
  newDocumentTitle: string;
  environmentName?: string;
  attributes?: Record<string, string>;
  actorUid: string;
  actorEmail?: string;
  actorName?: string;
  userRole?: UserRole;
  actorRole?: UserRole;
}): Promise<PwPlaceholderRequest & { documentGuid?: string; error?: string }> {
  const reqId = uid();
  const actorName = params.actorName || params.actorEmail || 'Workspace User';
  const targetDelivId = params.deliverableId || params.deliverable?._id;
  const existingDocs = cdeStateCache.get(params.project.id)?.documents || [];
  const dup = existingDocs.find(
    (d) => d.documentNumber.trim().toUpperCase() === params.newDocumentNumber.trim().toUpperCase()
  );
  if (dup) {
    return {
      id: reqId,
      projectId: params.project.id,
      requestType: 'template_copy',
      deliverableId: targetDelivId,
      documentNumber: params.newDocumentNumber,
      documentName: params.newDocumentTitle,
      destinationFolderGuid: params.destinationFolderGuid,
      destinationFolderPath: params.destinationFolderPath,
      templateFolderGuid: params.templateFolderGuid,
      templateDocumentGuid: params.templateDocumentGuid,
      environmentName: params.environmentName || params.config.environmentName,
      status: 'skipped_duplicate',
      resultingGuid: dup.documentGuid,
      documentGuid: dup.documentGuid,
      resultingUrl: dup.projectWiseLink,
      requestedBy: actorName,
    };
  }

  try {
    const res = await apiRequestJson<{ ok: true; resultingGuid: string; resultingUrl: string }>(
      `/api/projectwise/${encodeURIComponent(params.project.id)}/template-documents`,
      {
        method: 'POST',
        body: {
          serverUrl: params.config.serverUrl,
          repositoryId: params.config.repositoryId,
          environmentName: params.environmentName || params.config.environmentName,
          templateDocumentGuid: params.templateDocumentGuid,
          destinationFolderGuid: params.destinationFolderGuid,
          newDocumentNumber: params.newDocumentNumber,
          newDocumentTitle: params.newDocumentTitle,
          attributes: params.attributes,
        },
        operationType: OperationType.CREATE,
      }
    );

    const createdReq: PwPlaceholderRequest & { documentGuid?: string } = {
      id: reqId,
      projectId: params.project.id,
      requestType: 'template_copy',
      deliverableId: targetDelivId,
      documentNumber: params.newDocumentNumber,
      documentName: params.newDocumentTitle,
      destinationFolderGuid: params.destinationFolderGuid,
      destinationFolderPath: params.destinationFolderPath,
      templateFolderGuid: params.templateFolderGuid,
      templateDocumentGuid: params.templateDocumentGuid,
      environmentName: params.environmentName || params.config.environmentName,
      status: 'created',
      resultingGuid: res.resultingGuid,
      documentGuid: res.resultingGuid,
      resultingUrl: res.resultingUrl,
      requestedBy: actorName,
    };

    await apiRequestJson(`/api/projects/${encodeURIComponent(params.project.id)}/pw-placeholders/${reqId}`, {
      method: 'POST',
      body: createdReq,
      operationType: OperationType.CREATE,
    });

    if (targetDelivId) {
      await updateSharedDeliverable({
        project: params.project,
        deliverableId: targetDelivId,
        patch: {
          projectWiseId: res.resultingGuid,
          cdeDocumentUrl: res.resultingUrl,
          cdeVerificationStatus: 'Matched',
          cdeLastSyncedAt: new Date().toISOString(),
        },
        actorUid: params.actorUid,
      }).catch(() => undefined);
    }

    await fetchCdeState(params.project.id, true);
    return createdReq;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to create document from template.';
    return {
      id: reqId,
      projectId: params.project.id,
      requestType: 'template_copy',
      deliverableId: targetDelivId,
      documentNumber: params.newDocumentNumber,
      documentName: params.newDocumentTitle,
      destinationFolderGuid: params.destinationFolderGuid,
      destinationFolderPath: params.destinationFolderPath,
      templateFolderGuid: params.templateFolderGuid,
      templateDocumentGuid: params.templateDocumentGuid,
      environmentName: params.environmentName || params.config.environmentName,
      status: 'failed',
      errorMessage: msg,
      error: msg,
      requestedBy: actorName,
    };
  }
}

export async function getCdeSchedulerStatusApi(projectId: string) {
  return apiRequestJson<{
    ok: boolean;
    scheduled: boolean;
    frequency: CdeSyncFrequency;
    lastRunAt: string;
    nextRunAt: string;
    lastStatus: string;
    lastError: string;
    retryCount: number;
    hasPendingResult: boolean;
  }>(`/api/projectwise/${encodeURIComponent(projectId)}/scheduler-status`, {
    method: 'GET',
    operationType: OperationType.GET,
  });
}

export async function flushPendingScheduledSync(_params: {
  project: Project;
  actorUid: string;
  actorName?: string;
  actorEmail?: string;
  actorRole?: UserRole;
  userRole?: UserRole;
}): Promise<boolean> {
  return false;
}

// =========================================================================
// Multi-Provider External Integrations (SharePoint, Teams, ACC, PowerBI, Gemini)
// =========================================================================

export async function listProjectExternalIntegrations(projectId: string): Promise<{
  integrations: ExternalIntegrationRecord[];
  serverGeminiConfigured: boolean;
}> {
  const res = await apiRequestJson<{
    ok: true;
    integrations: ExternalIntegrationRecord[];
    serverGeminiConfigured: boolean;
  }>(`/api/projects/${encodeURIComponent(projectId)}/integrations`, {
    method: 'GET',
    operationType: OperationType.LIST,
  });
  return {
    integrations: res.integrations || [],
    serverGeminiConfigured: Boolean(res.serverGeminiConfigured),
  };
}

export async function saveProjectExternalIntegration(params: {
  projectId: string;
  provider: ExternalIntegrationProvider;
  enabled: boolean;
  authMethod: string;
  config: Record<string, unknown>;
  secrets?: Record<string, string>;
}): Promise<{ hasSavedCredentials: boolean; status: string }> {
  return apiRequestJson<{ ok: true; hasSavedCredentials: boolean; status: string }>(
    `/api/projects/${encodeURIComponent(params.projectId)}/integrations/${encodeURIComponent(
      params.provider
    )}`,
    {
      method: 'PUT',
      body: {
        enabled: params.enabled,
        authMethod: params.authMethod,
        config: params.config,
        secrets: params.secrets,
      },
      operationType: OperationType.WRITE,
    }
  );
}

export async function testProjectExternalIntegration(
  projectId: string,
  provider: ExternalIntegrationProvider
): Promise<{ ok: boolean; status: string; message: string; checkedAt?: string }> {
  return apiRequestJson<{ ok: boolean; status: string; message: string; checkedAt?: string }>(
    `/api/projects/${encodeURIComponent(projectId)}/integrations/${encodeURIComponent(
      provider
    )}/test`,
    {
      method: 'POST',
      body: {},
      operationType: OperationType.GET,
    }
  );
}
