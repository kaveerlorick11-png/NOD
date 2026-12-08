export interface Deliverable {
  _id: string;
  packageItemNo: string | number;
  type: string;
  documentNumber: string;
  description: string;
  status: string;
  workstage: string;
  package: string;
  packageSequence: string | number;
  programmeReference: string;
  dateIssued: string;
  revisionIssued: string;
  exchangeFormats: string;
  project: string;
  phase: string;
  element: string;
  spatial: string;
  level: string;
  informationType: string;
  originator: string;
  projectRole: string;
  number: string;
  purposeCode: string;
  acceptanceCode: string;
  revision: string;
  referenceModel: string;
  cdeDocumentRevision?: string;
  cdeDocumentUrl?: string;
  // Cloud Storage deliverable file attachment metadata
  attachmentUrl?: string;
  attachmentPath?: string;
  attachmentName?: string;
  attachmentType?: string;
  attachmentSize?: number;
  attachmentUploadedAt?: string;
  // Legacy / internal metadata
  taskTeam?: string;
  plannedIssue?: string;
  sequence?: number;
  taskSequence?: number;
  projectWiseId?: string;
  cdeVerificationStatus?: CdeVerificationStatus;
  cdeLastSyncedAt?: string;
}

export type NamingKey =
  | 'project'
  | 'phase'
  | 'element'
  | 'spatial'
  | 'level'
  | 'informationType'
  | 'originator'
  | 'projectRole'
  | 'number';

export type AuditAction = 'added' | 'edited' | 'deleted';

export type UserRole =
  | 'Administrator'
  | 'Project Manager'
  | 'Contributor'
  | 'Viewer';

export type EnterpriseRole =
  | 'System Administrator'
  | 'Organisation Administrator'
  | 'Project Administrator'
  | 'Information Manager'
  | 'Task Team Member'
  | 'Reviewer'
  | 'Read-only User';

export type StoredFileCategory =
  | 'excel'
  | 'word'
  | 'pdf'
  | 'template'
  | 'supporting'
  | 'attachment'
  | 'image';

export interface StoredFileRecord {
  id: string;
  projectId: string;
  deliverableId?: string;
  category: StoredFileCategory;
  r2Key: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256?: string;
  uploadedByEmail: string;
  downloadUrl: string;
  createdAt: string;
  updatedAt: string;
}

export type ExternalIntegrationProvider =
  | 'projectwise'
  | 'sharepoint'
  | 'teams'
  | 'acc'
  | 'powerbi'
  | 'gemini';

export interface ExternalIntegrationRecord {
  id: string;
  projectId: string;
  provider: ExternalIntegrationProvider;
  enabled: boolean;
  authMethod: string;
  config: Record<string, unknown>;
  hasSavedCredentials: boolean;
  status: CdeConnectionStatus;
  lastSyncAt?: string;
  nextSyncAt?: string;
  lastTestedAt?: string;
  lastError?: string;
  updatedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  user: string;
  userRole: UserRole;
  action: AuditAction;
  deliverableId?: string;
  documentNumber: string;
  description?: string;
  field?: string;
  oldValue?: string;
  newValue?: string;
  summary: string;
}

export interface UserPermissions {
  canCreateProject: boolean;
  canAddDeliverables: boolean;
  canEditDeliverables: boolean;
  canDeleteDeliverables: boolean;
  canImportExport: boolean;
  canManageSettings: boolean;
}

export interface WorkspaceUser {
  id: string;
  uid?: string;
  orgId?: string;
  name: string;
  email: string;
  role: UserRole;
  enterpriseRole?: EnterpriseRole;
  team?: string;
  permissions: UserPermissions;
  adminEmails?: string[];
  addedAt: string;
}

export type WorkspaceTabId =
  | 'midp'
  | 'tidp'
  | 'dashboard'
  | 'cde_register'
  | 'cde_folders'
  | 'cde_compliance'
  | 'cde_placeholders'
  | 'cde_history'
  | 'cde_settings';

export interface ProjectPresence {
  uid: string;
  projectId: string;
  displayName: string;
  role: UserRole;
  activeTab:
    | 'home'
    | 'midp'
    | 'tidp'
    | 'dashboard'
    | 'projectwise'
    | 'cde_register'
    | 'cde_folders'
    | 'cde_compliance'
    | 'cde_placeholders'
    | 'cde_history'
    | 'cde_settings'
    | 'settings';
  updatedAtMs: number;
}

export interface ProjectMemberAccess {
  enabled: boolean;
  role: UserRole;
  permissions: UserPermissions;
}

export type ProjectWiseSyncDirection = 'pull' | 'bidirectional' | 'manual';
export type ProjectWiseStatus = 'disconnected' | 'configured' | 'connected';

export interface ProjectWiseConfig {
  enabled: boolean;
  serverUrl: string;
  datasource: string;
  workAreaPath: string;
  workAreaId: string;
  syncDirection: ProjectWiseSyncDirection;
  autoMatchDocNumbers: boolean;
  status: ProjectWiseStatus;
  lastTestedAt?: string;
}

export type CdeAuthMethod = 'basic' | 'ims_oauth' | 'windows_sso' | 'wsg_token';
export type CdeSyncFrequency = 'manual' | '15m' | '30m' | 'hourly' | 'daily' | 'weekly';
export type CredentialStorageMode = 'secret_manager' | 'encrypted_vault' | 'none';
export type CdeConnectionStatus =
  | 'configuration_required'
  | 'configured'
  | 'connected'
  | 'error'
  | 'disconnected';

export interface CdeIntegrationConfig {
  id: string;
  projectId: string;
  enabled: boolean;
  serverUrl: string;
  authMethod: CdeAuthMethod;
  usernameHint?: string;
  repositoryId: string;
  classDisplayLabel?: string;
  environmentName?: string;
  rootFolder?: string;
  rootFolderGuid?: string;
  syncFrequency: CdeSyncFrequency;
  allowWriteBack: boolean;
  allowTemplateCreation: boolean;
  hasSavedCredentials: boolean;
  credentialStorageMode: CredentialStorageMode;
  secretName?: string;
  status: CdeConnectionStatus;
  wsgVersion?: string;
  lastSyncAt?: string;
  nextSyncAt?: string;
  lastTestedAt?: string;
  lastError?: string;
}

export type PwFileAvailability = 'Available' | 'Placeholder' | 'Missing';

export interface PwDocument {
  id: string;
  projectId: string;
  documentGuid: string;
  instanceId?: string;
  documentNumber: string;
  documentName: string;
  fileName: string;
  description: string;
  revision: string;
  version: string;
  suitabilityStatus: string;
  workflowState: string;
  documentType: string;
  originator: string;
  discipline: string;
  environment: string;
  folderGuid: string;
  folderLocation: string;
  createdBy: string;
  createdDate: string;
  modifiedBy: string;
  modifiedDate: string;
  fileSize: number;
  fileAvailability: PwFileAvailability;
  projectWiseLink: string;
  attributes: Record<string, string>;
  lastSyncedAt: string;
}

export interface PwFolder {
  id: string;
  projectId: string;
  instanceId?: string;
  folderGuid: string;
  folderName: string;
  parentGuid: string;
  fullFolderPath: string;
  environment: string;
  lastSyncedAt: string;
}

export interface PwEnvironmentAttribute {
  name: string;
  displayLabel: string;
  typeName: string;
  readOnly: boolean;
}

export interface PwEnvironment {
  id: string;
  projectId: string;
  environmentName: string;
  wsgClassName: string;
  displayLabel: string;
  attributes: PwEnvironmentAttribute[];
  lastSyncedAt: string;
}

export type PwMappingDirection = 'pw_to_midp' | 'midp_to_pw' | 'bidirectional';

export interface PwAttributeMapping {
  id: string;
  projectId: string;
  pwAttribute: string;
  pwDisplayLabel?: string;
  midpField: string;
  direction: PwMappingDirection;
  enabled: boolean;
}

export interface PwSyncHistoryEntry {
  id: string;
  projectId: string;
  syncScope: 'documents' | 'environments' | 'folders' | 'all' | 'scheduled';
  triggerType: 'manual' | 'scheduled';
  status: 'running' | 'completed' | 'failed' | 'configuration_required';
  startedAt: string;
  completedAt?: string;
  documentsProcessed: number;
  foldersProcessed: number;
  environmentsProcessed: number;
  retryCount: number;
  errorMessage?: string;
  summary: string;
}

export interface PwPlaceholderRequest {
  id: string;
  projectId: string;
  requestType: 'placeholder' | 'template_copy';
  deliverableId?: string;
  documentNumber: string;
  documentName: string;
  destinationFolderGuid: string;
  destinationFolderPath?: string;
  templateFolderGuid?: string;
  templateDocumentGuid?: string;
  environmentName?: string;
  status: 'pending' | 'created' | 'skipped_duplicate' | 'failed';
  resultingGuid?: string;
  resultingUrl?: string;
  errorMessage?: string;
  requestedBy: string;
}

export type PwAuditEventType =
  | 'config_updated'
  | 'connection_tested'
  | 'disconnected'
  | 'sync_started'
  | 'sync_completed'
  | 'sync_failed'
  | 'mapping_updated'
  | 'placeholder_created'
  | 'template_created'
  | 'writeback_toggled';

export interface PwAuditLogEntry {
  id: string;
  projectId: string;
  timestamp: string;
  user: string;
  userRole: UserRole;
  eventType: PwAuditEventType;
  target?: string;
  status: 'success' | 'failure' | 'warning';
  errorMessage?: string;
  summary: string;
}

export type CdeVerificationStatus =
  | 'Matched'
  | 'Missing from CDE'
  | 'Revision Mismatch'
  | 'Status Mismatch'
  | 'Placeholder Only'
  | 'Duplicate Document'
  | 'Not Listed in MIDP'
  | 'Awaiting Synchronisation';

export interface CdeDeliverableVerification {
  deliverableId: string;
  status: CdeVerificationStatus;
  matchedDoc: PwDocument | null;
  duplicateCount: number;
  notes: string;
}

export interface CdeComplianceSummary {
  totalPlanned: number;
  totalProjectWiseDocs: number;
  matchedCount: number;
  missingFromCdeCount: number;
  revisionMismatchCount: number;
  statusMismatchCount: number;
  placeholderOnlyCount: number;
  duplicateCount: number;
  notListedInMidpCount: number;
  awaitingSyncCount: number;
  compliancePercent: number;
}

export interface WsgConnectionTestResponse {
  ok: boolean;
  status: 'connected' | 'configuration_required' | 'error';
  httpStatus?: number;
  latencyMs?: number;
  wsgVersion?: string;
  repositoriesFound?: Array<{ id: string; description: string }>;
  discoveredClasses?: string[];
  message: string;
  storageMode?: CredentialStorageMode;
  secretWarning?: string;
  checkedAt: string;
}

export type WorkspaceEnvironment = 'production' | 'testing';
export type ServerEnvironment = 'production' | 'staging' | 'sandbox' | 'testing';
export type BackupExportFormat = 'json' | 'csv' | 'xls';
export type CloudSyncDirection = 'bidirectional' | 'push' | 'pull' | 'manual';

export interface CustomCloudServer {
  id: string;
  name: string;
  url: string;
  workspaceId: string;
  environment: ServerEnvironment;
  syncDirection: CloudSyncDirection;
  createdAt: string;
  lastTestedAt?: string;
  lastSyncedAt?: string;
  lastStatus?: 'connected' | 'error' | 'configured';
  lastStatusMessage?: string;
}

export interface WorkspaceServerSettings {
  serverLabel: string;
  environment: ServerEnvironment;
  realtimeSyncEnabled: boolean;
  presenceHeartbeatSeconds: number;
  enforceUniqueDocNumbers: boolean;
  auditTrailEnabled: boolean;
  autoBackupPolicyEnabled: boolean;
  defaultBackupFormat: BackupExportFormat;
  requireRevisionOnShared: boolean;
  webhookUrl: string;
  activeCloudServerId?: string;
  customCloudServers?: CustomCloudServer[];
  updatedAt?: string;
}

export interface LocalBackupSettings {
  autoSnapshotEnabled: boolean;
  snapshotIntervalMinutes: number;
  maxLocalSnapshots: number;
  preferredExportFormat: BackupExportFormat;
  includeAuditLogsInBackup: boolean;
  lastSnapshotAt?: string;
}

export interface LocalBackupSnapshot {
  id: string;
  createdAt: string;
  label: string;
  projectCount: number;
  deliverableCount: number;
  sizeBytes: number;
  dataJson: string;
}

export interface Project {
  id: string;
  name: string;
  code: string;
  environment?: WorkspaceEnvironment;
  rows: Deliverable[];
  auditLog?: AuditLogEntry[];
  codeLists?: Record<NamingKey, string[]>;
  clientName?: string;
  informationManager?: string;
  standard?: string;
  ownerUid?: string;
  memberEmails?: string[];
  projectManagerEmails?: string[];
  memberPermissions?: Record<string, ProjectMemberAccess>;
  projectWise?: ProjectWiseConfig;
  deliverableCount?: number;
  issuedCount?: number;
}

export interface AppState {
  projects: Project[];
  activeProjectId: string;
  users?: WorkspaceUser[];
  activeUserId?: string;
  favoriteProjectIds?: string[];
  recentProjectIds?: string[];
}

export type FieldDefinition = [
  key: keyof Deliverable,
  label: string,
  width: number,
  kind: 'text' | 'date' | 'type' | 'status' | 'workstage' | 'url'
];

export const FIELDS: FieldDefinition[] = [
  ['packageItemNo', 'PACKAGE ITEM NO.', 145, 'text'],
  ['documentNumber', 'DOCUMENT NUMBER', 275, 'text'],
  ['description', 'DESCRIPTION', 280, 'text'],
  ['status', 'STATUS', 155, 'status'],
  ['cdeDocumentUrl', 'CDE DOCUMENT URL', 275, 'url'],
  ['project', 'PROJECT', 125, 'text'],
  ['phase', 'PHASE', 120, 'text'],
  ['element', 'ELEMENT OR SYSTEM', 185, 'text'],
  ['spatial', 'SPATIAL BREAKDOWN', 190, 'text'],
  ['level', 'LEVEL', 105, 'text'],
  ['informationType', 'INFORMATION TYPE', 175, 'text'],
  ['originator', 'ORIGINATOR', 155, 'text'],
  ['projectRole', 'PROJECT ROLE', 155, 'text'],
  ['number', 'NUMBER', 115, 'text'],
  ['purposeCode', 'PURPOSE CODE', 155, 'text'],
  ['acceptanceCode', 'ACCEPTANCE CODE', 185, 'text'],
  ['revision', 'REVISION', 130, 'text'],
];

export const OPTIONS = {
  type: ['', 'DR', 'M3', 'RP', 'SP', 'SH', 'SC', 'XX'],
  status: ['', 'Not Started', 'In Progress', 'For Review', 'Shared', 'Published', 'Accepted', 'On Hold'],
  workstage: ['', 'Concept', 'Preliminary Design', 'Detailed Design', 'Construction', 'Handover'],
};

export const NAMING_KEYS: NamingKey[] = [
  'project',
  'phase',
  'element',
  'spatial',
  'level',
  'informationType',
  'originator',
  'projectRole',
  'number',
];

export const NAMING_LABELS: string[] = [
  'Project',
  'Phase',
  'Element or System',
  'Spatial Breakdown',
  'Level',
  'Information Type',
  'Originator',
  'Project Role',
  'Number',
];

export const NAMING_HINTS: string[] = [
  'e.g. CDRSOS',
  'e.g. 0000',
  'e.g. XX',
  'e.g. ZZ',
  'e.g. 000',
  'e.g. DR',
  'e.g. NOD',
  'e.g. CE',
  'e.g. 00001',
];

export const DEFAULT_CODES: Record<NamingKey, string[]> = {
  project: [],
  phase: ['ZZ', 'XX'],
  element: ['ZZ', 'XX'],
  spatial: ['ZZ', 'XX'],
  level: ['ZZ', 'XX'],
  informationType: [
    'AF', 'AG', 'AD', 'AS', 'BQ', 'CA', 'CE', 'CR', 'CM', 'CC', 'CO',
    'DB', 'DR', 'DT', 'EM', 'FF', 'FN', 'GD', 'HS', 'IM', 'IE', 'IV',
    'IS', 'LT', 'M2', 'M3', 'MI', 'MO', 'MR', 'MS', 'OM', 'PC', 'PH',
    'TS', 'PP', 'VR', 'PR', 'PO', 'QA', 'QC', 'QE', 'RG', 'RP', 'RI',
    'RD', 'SA', 'SH', 'SW', 'SK', 'SN', 'SP', 'SR', 'SU', 'TE', 'VS',
  ],
  originator: ['NOD'],
  projectRole: [
    'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'L', 'M',
    'O', 'P', 'Q', 'R', 'S', 'T', 'W', 'X', 'Y', 'Z',
  ],
  number: [
    '00001', '01001', '02001', '03001', '04001', '05001', '06001',
    '07001', '08001', '09001', '10001', '11001', '12001',
  ],
};
