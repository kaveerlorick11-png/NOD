import {
  AuditAction,
  AuditLogEntry,
  Deliverable,
  EnterpriseRole,
  FIELDS,
  NAMING_KEYS,
  NamingKey,
  Project,
  UserPermissions,
  UserRole,
  WorkspaceUser,
} from '../types';
import { getStandardDefaultCodeLists } from './informationStandards';

export const uid = (): string => {
  return (
    globalThis.crypto?.randomUUID?.() ||
    'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  );
};

export const namingSegment = (value: unknown): string => {
  return String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
};

export const uniqueCodes = (xs: (string | unknown)[]): string[] => {
  return Array.from(new Set(xs.map(namingSegment).filter(Boolean)));
};

export const buildNumber = (r: Partial<Deliverable>): string => {
  const complete = NAMING_KEYS.every((k) => namingSegment(r[k]));
  return complete ? NAMING_KEYS.map((k) => namingSegment(r[k])).join('-') : '';
};

export const namingValid = (r: Partial<Deliverable>): boolean => {
  return NAMING_KEYS.every((k) => !r[k] || /^[A-Z0-9_]+$/.test(namingSegment(r[k])));
};

export const ensureCodeLists = (p: Project): void => {
  if (!p.codeLists) {
    p.codeLists = {
      project: [],
      phase: [],
      element: [],
      spatial: [],
      level: [],
      informationType: [],
      originator: [],
      projectRole: [],
      number: [],
    };
  }

  const fallbackLists = getStandardDefaultCodeLists(p.standard, p.code);

  for (const key of NAMING_KEYS) {
    if (!Array.isArray(p.codeLists[key])) {
      p.codeLists[key] = [...fallbackLists[key]];
    }
    const fromRows = (p.rows || []).map((r) => r[key] as string);
    p.codeLists[key] = uniqueCodes([...p.codeLists[key], ...fromRows]);
  }

  p.codeLists.project = uniqueCodes([p.code, ...p.codeLists.project]);
};

export const codesFor = (p: Project, key: NamingKey, selected = ''): string[] => {
  ensureCodeLists(p);
  const selectedSegment = namingSegment(selected);
  const base = key === 'project' ? [p.code] : [];
  const list = p.codeLists?.[key] || [];
  return uniqueCodes([...base, ...list, selectedSegment]);
};

export const DEMO_ROWS: Partial<Deliverable>[] = [
  {
    packageItemNo: '1',
    type: 'DR',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00101',
    description: 'Road Layout',
    status: 'Shared',
    workstage: 'Detailed Design',
    package: 'Phase A',
    packageSequence: '1',
    programmeReference: 'DD-001',
    plannedIssue: '2026-11-16',
    dateIssued: '2026-11-11',
    revisionIssued: 'P01',
    cdeDocumentRevision: 'P01.01',
    cdeDocumentUrl: 'https://projectwise.bentley.com/pw/CDRSOS/RoadLayout_00101.pdf',
    exchangeFormats: 'PDF, DWG',
    taskTeam: 'Civil',
  },
  {
    packageItemNo: '2',
    type: 'M3',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-M3-NOD-CE-00201',
    description: 'Civil 3D Model',
    status: 'In Progress',
    workstage: 'Detailed Design',
    package: 'Phase A',
    packageSequence: '2',
    programmeReference: 'DD-002',
    plannedIssue: '2026-11-20',
    dateIssued: '',
    revisionIssued: '',
    cdeDocumentRevision: 'WIP.02',
    cdeDocumentUrl: 'https://projectwise.bentley.com/pw/CDRSOS/Civil3DModel_00201.dwg',
    exchangeFormats: 'IFC, DWG',
    taskTeam: 'Civil',
  },
  {
    packageItemNo: '3',
    type: 'DR',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-DR-NOD-EL-00301',
    description: 'Street Lighting Layout',
    status: 'In Progress',
    workstage: 'Detailed Design',
    package: 'Phase A',
    packageSequence: '3',
    programmeReference: 'DD-003',
    plannedIssue: '2026-11-10',
    dateIssued: '',
    revisionIssued: '',
    cdeDocumentRevision: 'WIP.01',
    cdeDocumentUrl: 'https://projectwise.bentley.com/pw/CDRSOS/StreetLighting_00301.pdf',
    exchangeFormats: 'PDF, DWG',
    taskTeam: 'Electrical',
  },
  {
    packageItemNo: '4',
    type: 'M3',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-M3-NOD-LA-00401',
    description: 'Landscape Model',
    status: 'Not Started',
    workstage: 'Detailed Design',
    package: 'Phase B',
    packageSequence: '1',
    programmeReference: 'DD-004',
    plannedIssue: '2026-12-10',
    dateIssued: '',
    revisionIssued: '',
    cdeDocumentRevision: '',
    cdeDocumentUrl: '',
    exchangeFormats: 'IFC',
    taskTeam: 'Landscape',
  },
];

const strOrEmpty = (v: unknown): string =>
  v === null || v === undefined ? '' : String(v);

const optStrOrUndefined = (v: unknown): string | undefined => {
  if (v === null || v === undefined) return undefined;
  const s = String(v);
  return s ? s : undefined;
};

const optNumOrUndefined = (v: unknown, maxVal = 1000000): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0, Math.min(maxVal, Math.round(n)));
};

export const createDeliverable = (
  projectCode: string,
  overrides: Partial<Deliverable> = {}
): Deliverable => {
  const cleanProjectCode = strOrEmpty(projectCode);
  const rawType = strOrEmpty(overrides.type);
  const rawInfoType = strOrEmpty(overrides.informationType);
  const resolvedType = rawType || rawInfoType || 'DR';
  const resolvedInfoType = rawInfoType || rawType || 'DR';

  const d: Deliverable = {
    _id: strOrEmpty(overrides._id) || uid(),
    packageItemNo: strOrEmpty(overrides.packageItemNo),
    type: resolvedType,
    documentNumber: strOrEmpty(overrides.documentNumber),
    description: strOrEmpty(overrides.description),
    status: strOrEmpty(overrides.status) || 'Not Started',
    workstage: strOrEmpty(overrides.workstage),
    package: strOrEmpty(overrides.package),
    packageSequence: strOrEmpty(overrides.packageSequence),
    programmeReference: strOrEmpty(overrides.programmeReference),
    dateIssued: strOrEmpty(overrides.dateIssued),
    revisionIssued: strOrEmpty(overrides.revisionIssued),
    cdeDocumentRevision: strOrEmpty(overrides.cdeDocumentRevision),
    cdeDocumentUrl: strOrEmpty(overrides.cdeDocumentUrl),
    exchangeFormats: strOrEmpty(overrides.exchangeFormats),
    project: strOrEmpty(overrides.project) || cleanProjectCode,
    phase: strOrEmpty(overrides.phase),
    element: strOrEmpty(overrides.element),
    spatial: strOrEmpty(overrides.spatial),
    level: strOrEmpty(overrides.level),
    informationType: resolvedInfoType,
    originator: strOrEmpty(overrides.originator),
    projectRole: strOrEmpty(overrides.projectRole),
    number: strOrEmpty(overrides.number),
    purposeCode: strOrEmpty(overrides.purposeCode),
    acceptanceCode: strOrEmpty(overrides.acceptanceCode),
    revision: strOrEmpty(overrides.revision),
    referenceModel: strOrEmpty(overrides.referenceModel),
  };

  const taskTeam = optStrOrUndefined(overrides.taskTeam);
  if (taskTeam !== undefined) d.taskTeam = taskTeam;
  const plannedIssue = optStrOrUndefined(overrides.plannedIssue);
  if (plannedIssue !== undefined) d.plannedIssue = plannedIssue;
  const sequence = optNumOrUndefined(overrides.sequence, 1000000);
  if (sequence !== undefined) d.sequence = sequence;
  const taskSequence = optNumOrUndefined(overrides.taskSequence, 1000000);
  if (taskSequence !== undefined) d.taskSequence = taskSequence;
  const projectWiseId = optStrOrUndefined(overrides.projectWiseId);
  if (projectWiseId !== undefined) d.projectWiseId = projectWiseId;

  const attachmentUrl = optStrOrUndefined(overrides.attachmentUrl);
  if (attachmentUrl !== undefined) d.attachmentUrl = attachmentUrl;
  const attachmentPath = optStrOrUndefined(overrides.attachmentPath);
  if (attachmentPath !== undefined) d.attachmentPath = attachmentPath;
  const attachmentName = optStrOrUndefined(overrides.attachmentName);
  if (attachmentName !== undefined) d.attachmentName = attachmentName;
  const attachmentType = optStrOrUndefined(overrides.attachmentType);
  if (attachmentType !== undefined) d.attachmentType = attachmentType;
  const attachmentSize = optNumOrUndefined(overrides.attachmentSize, 26214400);
  if (attachmentSize !== undefined) d.attachmentSize = attachmentSize;
  const attachmentUploadedAt = optStrOrUndefined(overrides.attachmentUploadedAt);
  if (attachmentUploadedAt !== undefined) d.attachmentUploadedAt = attachmentUploadedAt;

  if (d.documentNumber) {
    const parts = d.documentNumber.split('-');
    if (parts.length === 9) {
      NAMING_KEYS.forEach((k, i) => {
        if (!d[k]) d[k] = parts[i];
      });
    }
  } else {
    d.documentNumber = buildNumber(d);
  }

  return d;
};

export const enterpriseToLegacyRole = (enterpriseRole: EnterpriseRole): UserRole => {
  switch (enterpriseRole) {
    case 'System Administrator':
    case 'Organisation Administrator':
      return 'Administrator';
    case 'Project Administrator':
    case 'Information Manager':
      return 'Project Manager';
    case 'Task Team Member':
      return 'Contributor';
    case 'Reviewer':
    case 'Read-only User':
    default:
      return 'Viewer';
  }
};

export const isWorkspaceAdminRole = (
  role?: UserRole,
  enterpriseRole?: EnterpriseRole
): boolean => {
  return (
    role === 'Administrator' ||
    enterpriseRole === 'System Administrator' ||
    enterpriseRole === 'Organisation Administrator'
  );
};

export const defaultPermissionsForRole = (
  role: UserRole,
  enterpriseRole?: EnterpriseRole
): UserPermissions => {
  if (isWorkspaceAdminRole(role, enterpriseRole)) {
    return {
      canCreateProject: true,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: true,
      canImportExport: true,
      canManageSettings: true,
    };
  }
  if (
    enterpriseRole === 'Project Administrator' ||
    enterpriseRole === 'Information Manager' ||
    role === 'Project Manager'
  ) {
    return {
      canCreateProject: false,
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
      canEditDeliverables: false,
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
};

export const createDefaultUsers = (): WorkspaceUser[] => {
  const now = new Date().toISOString();
  return [
    {
      id: 'kaveerlorick11_gmail_com',
      orgId: 'org_nod',
      name: 'Kaveer Lorick',
      email: 'kaveerlorick11@gmail.com',
      role: 'Administrator',
      enterpriseRole: 'System Administrator',
      team: 'Information Management',
      permissions: defaultPermissionsForRole('Administrator', 'System Administrator'),
      addedAt: now,
    },
    {
      id: 'pm_nod_delivery_com',
      name: 'Aoife Murphy',
      email: 'pm@nod-delivery.com',
      role: 'Project Manager',
      team: 'Project Delivery',
      permissions: defaultPermissionsForRole('Project Manager'),
      addedAt: now,
    },
    {
      id: 's_chen_nod_delivery_com',
      name: 'Sarah Chen',
      email: 's.chen@nod-delivery.com',
      role: 'Contributor',
      team: 'Civil Engineering',
      permissions: defaultPermissionsForRole('Contributor'),
      addedAt: now,
    },
    {
      id: 'l_oconnor_nod_delivery_com',
      name: "Liam O'Connor",
      email: 'l.oconnor@nod-delivery.com',
      role: 'Viewer',
      team: 'Electrical',
      permissions: defaultPermissionsForRole('Viewer'),
      addedAt: now,
    },
  ];
};

export const encodeCell = (v: unknown): string => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export const parseCSV = (text: string): string[][] => {
  const clean = text.replace(/^\uFEFF/, '');
  const data: string[][] = [];
  let row: string[] = [];
  let s = '';
  let q = false;

  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === '"') {
      if (q && clean[i + 1] === '"') {
        s += '"';
        i++;
      } else {
        q = !q;
      }
    } else if (c === ',' && !q) {
      row.push(s);
      s = '';
    } else if ((c === '\n' || c === '\r') && !q) {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(s);
      if (row.some((x) => x !== '')) data.push(row);
      row = [];
      s = '';
    } else {
      s += c;
    }
  }

  row.push(s);
  if (row.some((x) => x !== '')) data.push(row);
  return data;
};

const decodeXmlEntities = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');

export const parseSpreadsheetImport = (text: string): string[][] => {
  const clean = text.replace(/^\uFEFF/, '').trimStart();
  if (/^<(?:html|table)\b/i.test(clean) || /<table[\s>]/i.test(clean.slice(0, 500))) {
    const rows: string[][] = [];
    const trMatches = clean.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of trMatches) {
      const cells: string[] = [];
      const tdRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let m: RegExpExecArray | null;
      while ((m = tdRegex.exec(tr)) !== null) {
        const inner = m[1].replace(/<[^>]+>/g, '');
        cells.push(decodeXmlEntities(inner));
      }
      if (cells.some((c) => c.trim() !== '')) {
        rows.push(cells);
      }
    }
    if (rows.length > 0) return rows;
  }
  return parseCSV(text);
};

export const downloadFile = (name: string, content: string, mime: string): void => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportToCSV = (project: Project): void => {
  const headers = FIELDS.map((f) => f[1]);
  const rows = project.rows.map((r) =>
    FIELDS.map(([key]) => encodeCell(r[key]))
  );
  const content =
    '\uFEFF' +
    [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n');
  downloadFile(
    `${project.code || 'MIDP'}_MIDP.csv`,
    content,
    'text/csv;charset=utf-8'
  );
};

export const exportToExcel = (project: Project): void => {
  const escapeXml = (s: unknown) =>
    String(s ?? '').replace(
      /[<>&"']/g,
      (c) =>
        ({
          '<': '&lt;',
          '>': '&gt;',
          '&': '&amp;',
          '"': '&quot;',
          "'": '&apos;',
        }[c] || c)
    );

  const cells = (row: (string | unknown)[]) =>
    '<tr>' +
    row
      .map(
        (v) =>
          `<td style="mso-number-format:'\\@'">${escapeXml(v)}</td>`
      )
      .join('') +
    '</tr>';

  const html =
    '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body><table>' +
    cells(FIELDS.map((f) => f[1])) +
    project.rows
      .map((r) => cells(FIELDS.map(([k]) => r[k] ?? '')))
      .join('') +
    '</table></body></html>';

  downloadFile(
    `${project.code || 'MIDP'}_MIDP.xls`,
    '\uFEFF' + html,
    'application/vnd.ms-excel;charset=utf-8'
  );
};

export const createAuditEntry = (params: {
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
}): AuditLogEntry => ({
  id: uid(),
  timestamp: new Date().toISOString(),
  ...params,
});

export const exportAuditLogToCSV = (project: Project): void => {
  const headers = [
    'TIMESTAMP',
    'USER',
    'ROLE',
    'ACTION',
    'DOCUMENT NUMBER',
    'DESCRIPTION',
    'FIELD',
    'PREVIOUS VALUE',
    'NEW VALUE',
    'SUMMARY',
  ];
  const entries = project.auditLog || [];
  const rows = entries.map((e) =>
    [
      e.timestamp,
      e.user,
      e.userRole,
      e.action.toUpperCase(),
      e.documentNumber || '—',
      e.description || '',
      e.field || '',
      e.oldValue ?? '',
      e.newValue ?? '',
      e.summary,
    ].map(encodeCell)
  );
  const content =
    '\uFEFF' +
    [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  downloadFile(
    `${project.code || 'MIDP'}_Audit_Log.csv`,
    content,
    'text/csv;charset=utf-8'
  );
};
