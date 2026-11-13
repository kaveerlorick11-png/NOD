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
  // Legacy / internal metadata
  taskTeam?: string;
  plannedIssue?: string;
  sequence?: number;
  taskSequence?: number;
  projectWiseId?: string;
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

export type UserRole = 'Administrator' | 'Contributor' | 'Viewer';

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
  name: string;
  email: string;
  role: UserRole;
  team?: string;
  permissions: UserPermissions;
  addedAt: string;
}

export interface Project {
  id: string;
  name: string;
  code: string;
  rows: Deliverable[];
  auditLog?: AuditLogEntry[];
  codeLists?: Record<NamingKey, string[]>;
  clientName?: string;
  informationManager?: string;
  standard?: string;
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
  ['workstage', 'WORKSTAGE', 170, 'workstage'],
  ['package', 'PACKAGE', 155, 'text'],
  ['packageSequence', 'PACKAGE SEQUENCE', 175, 'text'],
  ['programmeReference', 'PROGRAMME REFERENCE', 185, 'text'],
  ['dateIssued', 'DATE LAST ISSUED', 165, 'date'],
  ['revisionIssued', 'REVISION AT LAST DATE OF ISSUE', 215, 'text'],
  ['cdeDocumentRevision', 'CDE DOCUMENT REVISION', 190, 'text'],
  ['cdeDocumentUrl', 'CDE DOCUMENT URL', 250, 'url'],
  ['exchangeFormats', 'EXCHANGE FORMATS', 185, 'text'],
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
  ['referenceModel', 'REFERENCE MODEL', 240, 'text'],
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
  phase: ['0000', '0001', '0002', 'A', 'B'],
  element: ['XX', 'X'],
  spatial: ['ZZ', 'XX', 'X'],
  level: ['000', '00', 'ZZ', '01', '02'],
  informationType: ['DR', 'M3', 'RP', 'SP', 'SH', 'SC', 'XX'],
  originator: ['NOD'],
  projectRole: ['CE', 'AR', 'ST', 'ME', 'EL', 'LA', 'IM'],
  number: Array.from({ length: 100 }, (_, i) => String(i + 1).padStart(5, '0')),
};
