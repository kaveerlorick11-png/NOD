import { apiRequestJson, OperationType } from './authClient';
import {
  BackupExportFormat,
  Deliverable,
  LocalBackupSettings,
  LocalBackupSnapshot,
  Project,
} from '../types';
import { createDeliverable, downloadFile, ensureCodeLists, uid } from '../utils/helpers';

export interface WorkspaceBackupArchive {
  schemaVersion: number;
  exportedAt: string;
  workspaceName: string;
  projects: Project[];
}

const backupListeners = new Set<() => void>();
function emitBackupChange() {
  backupListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

export function defaultLocalBackupSettings(): LocalBackupSettings {
  return {
    autoSnapshotEnabled: true,
    snapshotIntervalMinutes: 15,
    maxLocalSnapshots: 5,
    preferredExportFormat: 'json',
    includeAuditLogsInBackup: true,
  };
}

export function sanitizeLocalBackupSettings(raw: unknown): LocalBackupSettings {
  const defaults = defaultLocalBackupSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const parsed = raw as Partial<LocalBackupSettings>;
  const format: BackupExportFormat =
    parsed.preferredExportFormat === 'csv' ||
    parsed.preferredExportFormat === 'xls' ||
    parsed.preferredExportFormat === 'json'
      ? parsed.preferredExportFormat
      : defaults.preferredExportFormat;

  const interval = Number(parsed.snapshotIntervalMinutes);
  const maxSnaps = Number(parsed.maxLocalSnapshots);

  return {
    autoSnapshotEnabled:
      typeof parsed.autoSnapshotEnabled === 'boolean'
        ? parsed.autoSnapshotEnabled
        : defaults.autoSnapshotEnabled,
    snapshotIntervalMinutes:
      interval === 5 || interval === 15 || interval === 30 || interval === 60
        ? interval
        : defaults.snapshotIntervalMinutes,
    maxLocalSnapshots:
      maxSnaps === 3 || maxSnaps === 5 || maxSnaps === 10
        ? maxSnaps
        : defaults.maxLocalSnapshots,
    preferredExportFormat: format,
    includeAuditLogsInBackup:
      typeof parsed.includeAuditLogsInBackup === 'boolean'
        ? parsed.includeAuditLogsInBackup
        : defaults.includeAuditLogsInBackup,
    lastSnapshotAt:
      typeof parsed.lastSnapshotAt === 'string'
        ? parsed.lastSnapshotAt.slice(0, 64)
        : undefined,
  };
}

export async function saveCloudBackupSettings(
  userUid: string,
  settings: LocalBackupSettings
): Promise<void> {
  if (!userUid) return;
  const clean = sanitizeLocalBackupSettings(settings);
  await apiRequestJson('/api/preferences', {
    method: 'PUT',
    body: { backupSettings: clean },
    operationType: OperationType.WRITE,
  });
}

export function subscribeToCloudBackupSnapshots(
  userUid: string,
  onData: (snapshots: LocalBackupSnapshot[]) => void
): () => void {
  if (!userUid) {
    onData([]);
    return () => {};
  }
  let cancelled = false;
  const refresh = async () => {
    try {
      const res = await apiRequestJson<{ ok: true; snapshots: LocalBackupSnapshot[] }>(
        '/api/backups',
        { method: 'GET', operationType: OperationType.LIST }
      );
      if (!cancelled) onData(Array.isArray(res.snapshots) ? res.snapshots : []);
    } catch {
      // keep existing snapshots on transient error
    }
  };
  void refresh();
  const listener = () => void refresh();
  backupListeners.add(listener);
  return () => {
    cancelled = true;
    backupListeners.delete(listener);
  };
}

export function buildWorkspaceArchiveJson(
  projects: Project[],
  includeAuditLogs: boolean
): string {
  const archive: WorkspaceBackupArchive = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    workspaceName: "Nicholas O'Dwyer MIDP/TIDP Workspace",
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      environment: p.environment || 'production',
      clientName: p.clientName,
      informationManager: p.informationManager,
      standard: p.standard,
      codeLists: p.codeLists,
      projectWise: p.projectWise,
      rows: p.rows,
      auditLog: includeAuditLogs ? p.auditLog || [] : [],
    })),
  };
  return JSON.stringify(archive, null, 2);
}

export function downloadWorkspaceJsonBackup(
  projects: Project[],
  includeAuditLogs: boolean,
  fileLabel?: string
): void {
  const content = buildWorkspaceArchiveJson(projects, includeAuditLogs);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const name = fileLabel
    ? `${fileLabel}_${dateStamp}.json`
    : `NOD_MIDP_Workspace_Backup_${dateStamp}.json`;
  downloadFile(name, content, 'application/json;charset=utf-8');
}

export async function createCloudBackupSnapshot(
  userUid: string,
  projects: Project[],
  label: string,
  settings: LocalBackupSettings,
  _existingSnapshots: LocalBackupSnapshot[]
): Promise<LocalBackupSnapshot> {
  if (!userUid) {
    throw new Error('Sign in required to save a cloud recovery snapshot.');
  }
  const dataJson = buildWorkspaceArchiveJson(projects, settings.includeAuditLogsInBackup);
  const sizeBytes = new Blob([dataJson]).size;
  const deliverableCount = projects.reduce((sum, p) => sum + p.rows.length, 0);
  const snapshotId = uid();
  const safeLabel = (label.trim() || 'Manual Cloud Snapshot').slice(0, 120);

  const res = await apiRequestJson<{ ok: true; snapshot: LocalBackupSnapshot }>(
    '/api/backups',
    {
      method: 'POST',
      body: {
        id: snapshotId,
        label: safeLabel,
        projectCount: projects.length,
        deliverableCount,
        sizeBytes,
        dataJson,
        maxKeep: Math.max(1, settings.maxLocalSnapshots || 5),
      },
      operationType: OperationType.CREATE,
    }
  );

  await saveCloudBackupSettings(userUid, {
    ...settings,
    lastSnapshotAt: res.snapshot.createdAt,
  });

  emitBackupChange();
  return res.snapshot;
}

export async function deleteCloudBackupSnapshot(
  userUid: string,
  snapshotId: string
): Promise<void> {
  if (!userUid || !snapshotId) return;
  await apiRequestJson(`/api/backups/${encodeURIComponent(snapshotId)}`, {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  });
  emitBackupChange();
}

export async function clearAllCloudBackupSnapshots(userUid: string): Promise<void> {
  if (!userUid) return;
  await apiRequestJson('/api/backups', {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  });
  emitBackupChange();
}

export function getLocalSnapshotTotalBytes(snapshots: LocalBackupSnapshot[]): number {
  return snapshots.reduce((sum, s) => sum + (s.sizeBytes || 0), 0);
}

export function parseWorkspaceBackupArchive(rawJson: string): Project[] {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is not a valid JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  const rawProjects = Array.isArray(record.projects)
    ? record.projects
    : Array.isArray(parsed)
    ? parsed
    : null;

  if (!rawProjects || rawProjects.length === 0) {
    throw new Error('Backup file contains no MIDP projects.');
  }

  return rawProjects.map((item) => {
    const p = item as Record<string, unknown>;
    const code =
      String(p.code || 'PROJ')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_\-]/g, '')
        .slice(0, 32) || 'PROJ';
    const rawId = String(p.id || '').trim();
    const id = rawId && /^[a-zA-Z0-9_\-]+$/.test(rawId) ? rawId.slice(0, 128) : uid();
    const rawRows = Array.isArray(p.rows) ? p.rows : [];
    const rows: Deliverable[] = rawRows.map((r) => {
      const rowObj = (r || {}) as Partial<Deliverable>;
      const rowId =
        rowObj._id && /^[a-zA-Z0-9_\-]+$/.test(rowObj._id) ? rowObj._id : uid();
      return createDeliverable(code, { ...rowObj, _id: rowId });
    });

    const proj: Project = {
      id,
      name: String(p.name || code).trim().slice(0, 200) || code,
      code,
      environment: p.environment === 'testing' ? 'testing' : 'production',
      clientName: typeof p.clientName === 'string' ? p.clientName.slice(0, 160) : undefined,
      informationManager:
        typeof p.informationManager === 'string'
          ? p.informationManager.slice(0, 160)
          : undefined,
      standard: typeof p.standard === 'string' ? p.standard.slice(0, 120) : undefined,
      codeLists:
        p.codeLists && typeof p.codeLists === 'object'
          ? (p.codeLists as Project['codeLists'])
          : undefined,
      projectWise:
        p.projectWise && typeof p.projectWise === 'object'
          ? (p.projectWise as Project['projectWise'])
          : undefined,
      rows,
      auditLog: Array.isArray(p.auditLog) ? (p.auditLog as Project['auditLog']) : [],
    };
    ensureCodeLists(proj);
    return proj;
  });
}
