import {
  AppState,
  AuditAction,
  AuditLogEntry,
  DEFAULT_CODES,
  Deliverable,
  FIELDS,
  NAMING_KEYS,
  NamingKey,
  Project,
  UserPermissions,
  UserRole,
  WorkspaceUser,
} from '../types';

export const STORAGE_KEY = 'nod_midp_web_prototype_v2';
export const LEGACY_KEY = 'nod_midp_web_prototype_v1';

export const uid = (): string => {
  return globalThis.crypto?.randomUUID?.() || 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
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

  for (const key of NAMING_KEYS) {
    if (!Array.isArray(p.codeLists[key])) {
      p.codeLists[key] = [...DEFAULT_CODES[key]];
    }
    const fromRows = p.rows.map((r) => r[key] as string);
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
    packageItemNo: 1,
    type: 'DR',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00101',
    description: 'Road Layout',
    status: 'Shared',
    workstage: 'Detailed Design',
    package: 'Phase A',
    packageSequence: 1,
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
    packageItemNo: 2,
    type: 'M3',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-M3-NOD-CE-00201',
    description: 'Civil 3D Model',
    status: 'In Progress',
    workstage: 'Detailed Design',
    package: 'Phase A',
    packageSequence: 2,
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
    packageItemNo: 3,
    type: 'DR',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-DR-NOD-EL-00301',
    description: 'Street Lighting Layout',
    status: 'In Progress',
    workstage: 'Detailed Design',
    package: 'Phase A',
    packageSequence: 3,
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
    packageItemNo: 4,
    type: 'M3',
    documentNumber: 'CDRSOS-0000-XX-ZZ-000-M3-NOD-LA-00401',
    description: 'Landscape Model',
    status: 'Not Started',
    workstage: 'Detailed Design',
    package: 'Phase B',
    packageSequence: 1,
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

export const createDeliverable = (
  projectCode: string,
  overrides: Partial<Deliverable> = {}
): Deliverable => {
  const d: Deliverable = {
    _id: uid(),
    packageItemNo: '',
    type: overrides.informationType || overrides.type || 'DR',
    documentNumber: '',
    description: '',
    status: 'Not Started',
    workstage: '',
    package: '',
    packageSequence: '',
    programmeReference: '',
    dateIssued: '',
    revisionIssued: '',
    cdeDocumentRevision: overrides.cdeDocumentRevision || '',
    cdeDocumentUrl: overrides.cdeDocumentUrl || '',
    exchangeFormats: '',
    project: projectCode,
    phase: '',
    element: '',
    spatial: '',
    level: '',
    informationType: overrides.type || overrides.informationType || 'DR',
    originator: '',
    projectRole: '',
    number: '',
    purposeCode: '',
    acceptanceCode: '',
    revision: '',
    referenceModel: '',
    ...overrides,
  };

  if (d.documentNumber) {
    const parts = String(d.documentNumber).split('-');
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

export const newProject = (
  name: string,
  code: string,
  rawRows: Partial<Deliverable>[] = []
): Project => {
  const cleanCode = namingSegment(code) || 'PROJ';
  const rows: Deliverable[] = rawRows.map((r) =>
    createDeliverable(cleanCode, {
      ...r,
      _id: r._id || uid(),
    })
  );

  const proj: Project = {
    id: uid(),
    name: name.trim(),
    code: cleanCode,
    rows,
    auditLog: [],
  };
  ensureCodeLists(proj);
  return proj;
};

export const loadInitialState = (): AppState => {
  let loaded: AppState | null = null;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      loaded = JSON.parse(saved);
    }
  } catch (err) {
    console.warn('Error reading from localStorage:', err);
  }

  if (!loaded || !Array.isArray(loaded.projects) || loaded.projects.length === 0) {
    let legacyRows: Partial<Deliverable>[] | null = null;
    let legacyName = 'Cork Docklands Roads, Streets and Open Spaces';
    let legacyCode = 'CDRSOS';

    try {
      const legacyRaw = localStorage.getItem(LEGACY_KEY);
      if (legacyRaw) {
        const parsedLegacy = JSON.parse(legacyRaw);
        if (Array.isArray(parsedLegacy?.rows)) {
          legacyRows = parsedLegacy.rows;
          if (parsedLegacy.project) legacyName = parsedLegacy.project;
          if (parsedLegacy.projectCode) legacyCode = parsedLegacy.projectCode;
        }
      }
    } catch {
      // ignore
    }

    const first = newProject(legacyName, legacyCode, legacyRows || DEMO_ROWS);
    const p2 = newProject('Kildare Sarto Road Social Housing', 'SARTO');
    const p3 = newProject('Vartry Water Treatment Plant', 'VARTRY');
    const p4 = newProject('Botanical Gardens Aquatic House', 'AQUATIC');

    loaded = {
      projects: [first, p2, p3, p4],
      activeProjectId: first.id,
    };
  }

  // Ensure all projects and deliverables have required fields & codeLists
  for (const p of loaded.projects) {
    ensureCodeLists(p);
    if (!Array.isArray(p.auditLog)) {
      p.auditLog = [];
    }
    p.rows = p.rows.map((r) => {
      const d = createDeliverable(p.code, r);
      if (!d.documentNumber && buildNumber(d)) {
        d.documentNumber = buildNumber(d);
      }
      return d;
    });
  }

  if (!loaded.projects.some((p) => p.id === loaded.activeProjectId)) {
    loaded.activeProjectId = loaded.projects[0].id;
  }

  // Ensure workspace users & activeUserId exist
  if (!Array.isArray(loaded.users) || loaded.users.length === 0) {
    loaded.users = createDefaultUsers();
  } else {
    loaded.users = loaded.users.map((u) => ({
      ...u,
      permissions: {
        ...defaultPermissionsForRole(u.role),
        ...(u.permissions || {}),
        // Enforce that only Administrator users can create new projects
        canCreateProject: u.role === 'Administrator' ? (u.permissions?.canCreateProject ?? true) : false,
      },
    }));
  }

  if (!loaded.activeUserId || !loaded.users.some((u) => u.id === loaded.activeUserId)) {
    loaded.activeUserId = loaded.users[0].id;
  }

  const validProjectIds = new Set(loaded.projects.map((p) => p.id));

  if (!Array.isArray(loaded.favoriteProjectIds)) {
    loaded.favoriteProjectIds = loaded.projects.slice(0, 2).map((p) => p.id);
  } else {
    loaded.favoriteProjectIds = loaded.favoriteProjectIds.filter((id) =>
      validProjectIds.has(id)
    );
  }

  if (!Array.isArray(loaded.recentProjectIds)) {
    loaded.recentProjectIds = [loaded.activeProjectId];
  } else {
    loaded.recentProjectIds = loaded.recentProjectIds.filter((id) =>
      validProjectIds.has(id)
    );
    if (loaded.recentProjectIds.length === 0) {
      loaded.recentProjectIds = [loaded.activeProjectId];
    }
  }

  return loaded;
};

export const defaultPermissionsForRole = (role: UserRole): UserPermissions => {
  if (role === 'Administrator') {
    return {
      canCreateProject: true,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: true,
      canImportExport: true,
      canManageSettings: true,
    };
  }
  if (role === 'Contributor') {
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
    canImportExport: true,
    canManageSettings: false,
  };
};

export const createDefaultUsers = (): WorkspaceUser[] => {
  const now = new Date().toISOString();
  return [
    {
      id: uid(),
      name: 'Kaveer Lorick',
      email: 'kaveerlorick11@gmail.com',
      role: 'Administrator',
      team: 'Information Management',
      permissions: defaultPermissionsForRole('Administrator'),
      addedAt: now,
    },
    {
      id: uid(),
      name: 'Sarah Chen',
      email: 's.chen@nod-delivery.com',
      role: 'Contributor',
      team: 'Civil Engineering',
      permissions: defaultPermissionsForRole('Contributor'),
      addedAt: now,
    },
    {
      id: uid(),
      name: "Liam O'Connor",
      email: 'l.oconnor@nod-delivery.com',
      role: 'Viewer',
      team: 'Electrical',
      permissions: defaultPermissionsForRole('Viewer'),
      addedAt: now,
    },
  ];
};

export const saveState = (state: AppState): boolean => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.error('Failed to save to localStorage:', e);
    return false;
  }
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
