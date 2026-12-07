// Pure Web-Standard Bentley ProjectWise WSG Client (compatible with Cloudflare Workers & Node 22)

export type ProjectWiseAuthMethod = 'basic' | 'ims_oauth' | 'windows_sso' | 'wsg_token';

export interface ProjectWiseCredentials {
  authMethod: ProjectWiseAuthMethod;
  username?: string;
  password?: string;
  oauthToken?: string;
  clientId?: string;
  clientSecret?: string;
  tokenUrl?: string;
  scope?: string;
  updatedAt?: string;
}

export interface WsgConnectionInput {
  serverUrl: string;
  repositoryId: string;
  classDisplayLabel?: string;
  environmentName?: string;
  rootFolder?: string;
  rootFolderGuid?: string;
}

export interface WsgAttributeMappingRule {
  pwAttribute: string;
  midpField: string;
  direction: 'pw_to_midp' | 'midp_to_pw' | 'bidirectional';
  enabled: boolean;
}

export interface NormalizedPwDocument {
  id: string;
  documentGuid: string;
  instanceId: string;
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
  fileAvailability: 'Available' | 'Placeholder' | 'Missing';
  projectWiseLink: string;
  attributes: Record<string, string>;
}

export interface NormalizedPwFolder {
  id: string;
  instanceId: string;
  folderGuid: string;
  folderName: string;
  parentGuid: string;
  fullFolderPath: string;
  environment: string;
}

export interface NormalizedPwEnvironment {
  id: string;
  environmentName: string;
  wsgClassName: string;
  displayLabel: string;
  attributes: Array<{
    name: string;
    displayLabel: string;
    typeName: string;
    readOnly: boolean;
  }>;
}

interface WsgInstance {
  instanceId?: string;
  className?: string;
  schemaName?: string;
  properties?: Record<string, unknown>;
}

function isBlockedIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const cleaned = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!cleaned.includes(':')) return false;
  if (
    cleaned === '::' ||
    cleaned === '::1' ||
    cleaned.startsWith('::ffff:127.') ||
    cleaned.startsWith('::ffff:10.') ||
    cleaned.startsWith('::ffff:169.254.') ||
    cleaned.startsWith('::ffff:192.168.') ||
    cleaned.startsWith('fe80:') ||
    cleaned.startsWith('fc') ||
    cleaned.startsWith('fd')
  ) {
    return true;
  }
  return false;
}

export function validateExternalHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Enter a valid http:// or https:// server URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Server URL must start with https:// or http://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in server URLs are not permitted.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    isBlockedIpv4(host) ||
    isBlockedIpv6(host)
  ) {
    throw new Error('Private, loopback, or metadata addresses are not permitted.');
  }
  return parsed;
}

export function validateWsgUrl(rawUrl: string): URL {
  return validateExternalHttpUrl(rawUrl);
}

function normalizeWsgBase(serverUrl: string): string {
  const parsed = validateWsgUrl(serverUrl);
  const str = parsed.toString().replace(/\/+$/, '');
  if (/\/ws\/v\d+(\.\d+)?$/i.test(str) || /\/ws$/i.test(str)) {
    return str;
  }
  return `${str}/ws/v2.8`;
}

function pickProp(props: Record<string, unknown>, ...candidates: string[]): string {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(props)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const c of candidates) {
    if (c in props && props[c] !== null && props[c] !== undefined && String(props[c]).trim() !== '') {
      return String(props[c]).trim();
    }
    const lc = c.toLowerCase();
    if (lowerMap.has(lc)) {
      const val = lowerMap.get(lc);
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function resolveWsgHeaders(creds: ProjectWiseCredentials | null): Promise<Record<string, string>> {
  if (!creds) {
    throw new Error('Configuration Required: ProjectWise authentication credentials have not been configured.');
  }
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  if (creds.authMethod === 'wsg_token' && creds.oauthToken) {
    const token = creds.oauthToken.trim();
    headers.Authorization = /^bearer\s+/i.test(token) ? token : `Bearer ${token}`;
    return headers;
  }

  if (creds.authMethod === 'ims_oauth') {
    if (creds.oauthToken) {
      const token = creds.oauthToken.trim();
      headers.Authorization = /^bearer\s+/i.test(token) ? token : `Bearer ${token}`;
      return headers;
    }
    if (creds.tokenUrl && creds.clientId && creds.clientSecret) {
      const tokenEndpoint = validateWsgUrl(creds.tokenUrl).toString();
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      });
      if (creds.scope) body.set('scope', creds.scope);
      const tokenResp = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: body.toString(),
        signal: AbortSignal.timeout(12000),
      });
      if (!tokenResp.ok) {
        throw new Error(`Bentley IMS OAuth token request failed with HTTP ${tokenResp.status}.`);
      }
      const tokenJson = (await tokenResp.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        throw new Error('Bentley IMS OAuth response did not contain an access_token.');
      }
      headers.Authorization = `Bearer ${tokenJson.access_token}`;
      return headers;
    }
    throw new Error('Configuration Required: IMS OAuth token or client credentials are required.');
  }

  if (!creds.username || !creds.password) {
    throw new Error('Configuration Required: ProjectWise username and password are required.');
  }
  headers.Authorization = `Basic ${encodeBase64Utf8(`${creds.username}:${creds.password}`)}`;
  return headers;
}

async function wsgFetchJson<T>(
  url: string,
  headers: Record<string, string>,
  init?: { method?: string; body?: unknown; timeoutMs?: number }
): Promise<{ status: number; data: T }> {
  const resp = await fetch(url, {
    method: init?.method || 'GET',
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(init?.timeoutMs ?? 20000),
  });
  const text = await resp.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { rawText: text.slice(0, 400) };
  }
  if (!resp.ok) {
    const errObj = parsed as { errorMessage?: string; message?: string; error?: string; errorId?: string };
    const detail = errObj.errorMessage || errObj.message || errObj.error || `WSG returned HTTP ${resp.status}`;
    throw new Error(`ProjectWise WSG HTTP ${resp.status}: ${detail}`);
  }
  return { status: resp.status, data: parsed as T };
}

export async function testProjectWiseWsgConnection(
  connection: WsgConnectionInput,
  creds: ProjectWiseCredentials | null
) {
  const start = performance.now();
  if (!connection.serverUrl.trim()) {
    return { ok: false, status: 'configuration_required' as const, message: 'Configuration Required: Enter a ProjectWise WSG URL.' };
  }
  const baseUrl = normalizeWsgBase(connection.serverUrl);
  if (!creds) {
    return {
      ok: false,
      status: 'configuration_required' as const,
      message: 'Configuration Required: Enter ProjectWise credentials before testing the connection.',
    };
  }
  const headers = await resolveWsgHeaders(creds);
  const repoResp = await wsgFetchJson<{ instances?: WsgInstance[] }>(
    `${baseUrl}/Repositories`,
    headers,
    { timeoutMs: 12000 }
  );
  const repos = (repoResp.data.instances || []).map((inst) => ({
    id: String(inst.instanceId || inst.properties?.RepositoryId || ''),
    description: pickProp(inst.properties || {}, 'Description', 'DisplayLabel', 'Name') || String(inst.instanceId || ''),
  }));
  let discoveredClasses: string[] = [];
  if (connection.repositoryId.trim()) {
    try {
      const schemaResp = await wsgFetchJson<{ schemas?: Array<{ classes?: Array<{ name?: string; displayLabel?: string }> }> }>(
        `${baseUrl}/Repositories/${encodeURIComponent(connection.repositoryId.trim())}/MetaSchema`,
        headers,
        { timeoutMs: 12000 }
      );
      for (const schema of schemaResp.data.schemas || []) {
        for (const cls of schema.classes || []) {
          if (cls.name) discoveredClasses.push(cls.displayLabel ? `${cls.name} (${cls.displayLabel})` : cls.name);
        }
      }
    } catch {
      // optional
    }
  }
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  return {
    ok: true,
    status: 'connected' as const,
    httpStatus: repoResp.status,
    latencyMs,
    wsgVersion: /v\d+\.\d+/i.exec(baseUrl)?.[0] || 'v2.8',
    repositoriesFound: repos,
    discoveredClasses: discoveredClasses.slice(0, 60),
    message: `Connected to ProjectWise WSG (${repos.length} repository/ies discovered in ${latencyMs} ms).`,
  };
}

export async function syncProjectWiseEnvironments(
  connection: WsgConnectionInput,
  creds: ProjectWiseCredentials
): Promise<NormalizedPwEnvironment[]> {
  if (!connection.serverUrl.trim() || !connection.repositoryId.trim()) {
    throw new Error('Configuration Required: ProjectWise WSG URL and Repository ID are required.');
  }
  const baseUrl = normalizeWsgBase(connection.serverUrl);
  const headers = await resolveWsgHeaders(creds);
  const repoEnc = encodeURIComponent(connection.repositoryId.trim());
  const url = `${baseUrl}/Repositories/${repoEnc}/MetaSchema`;
  const resp = await wsgFetchJson<{
    schemas?: Array<{
      name?: string;
      classes?: Array<{
        name?: string;
        displayLabel?: string;
        properties?: Array<{ name?: string; displayLabel?: string; typeName?: string; isReadOnly?: boolean }>;
      }>;
    }>;
  }>(url, headers);

  const out: NormalizedPwEnvironment[] = [];
  for (const schema of resp.data.schemas || []) {
    const schemaName = schema.name || 'PW_WSG';
    for (const cls of schema.classes || []) {
      const className = cls.name || '';
      if (!className) continue;
      const isEnvOrDoc =
        schemaName.toLowerCase().includes('pw') ||
        className.toLowerCase().includes('doc') ||
        className.toLowerCase().includes('env') ||
        (connection.environmentName && className.toLowerCase().includes(connection.environmentName.toLowerCase()));
      if (!isEnvOrDoc) continue;
      const attrs = (cls.properties || []).slice(0, 120).map((p) => ({
        name: String(p.name || ''),
        displayLabel: String(p.displayLabel || p.name || ''),
        typeName: String(p.typeName || 'string'),
        readOnly: Boolean(p.isReadOnly),
      }));
      out.push({
        id: `${schemaName}_${className}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120),
        environmentName: String(cls.displayLabel || className),
        wsgClassName: `${schemaName}.${className}`,
        displayLabel: String(cls.displayLabel || className),
        attributes: attrs,
      });
    }
  }
  return out;
}

export async function syncProjectWiseFolders(
  connection: WsgConnectionInput,
  creds: ProjectWiseCredentials
): Promise<NormalizedPwFolder[]> {
  if (!connection.serverUrl.trim() || !connection.repositoryId.trim()) {
    throw new Error('Configuration Required: ProjectWise WSG URL and Repository ID are required.');
  }
  const baseUrl = normalizeWsgBase(connection.serverUrl);
  const headers = await resolveWsgHeaders(creds);
  const repoEnc = encodeURIComponent(connection.repositoryId.trim());
  const filterParts: string[] = [];
  if (connection.rootFolderGuid?.trim()) {
    filterParts.push(`ParentGuid+eq+'${connection.rootFolderGuid.trim().replace(/'/g, "''")}'`);
  }
  const filterQuery = filterParts.length > 0 ? `&$filter=${filterParts.join('+and+')}` : '';

  const all: NormalizedPwFolder[] = [];
  let skip = 0;
  const top = 250;
  for (let page = 0; page < 10; page += 1) {
    const url = `${baseUrl}/Repositories/${repoEnc}/PW_WSG/Project?$top=${top}&$skip=${skip}${filterQuery}`;
    const resp = await wsgFetchJson<{ instances?: WsgInstance[] }>(url, headers);
    const batch = resp.data.instances || [];
    for (const inst of batch) {
      const props = inst.properties || {};
      const folderGuid = pickProp(props, 'FolderGuid', 'ProjectGuid', 'Guid') || String(inst.instanceId || '');
      if (!folderGuid) continue;
      const folderName = pickProp(props, 'Name', 'DisplayLabel', 'Description') || folderGuid;
      const parentGuid = pickProp(props, 'ParentGuid', 'ParentFolderGuid');
      const fullPath = pickProp(props, 'FullPath', 'FolderPath', 'Path') || (connection.rootFolder ? `${connection.rootFolder}/${folderName}` : folderName);
      all.push({
        id: folderGuid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120),
        instanceId: String(inst.instanceId || folderGuid),
        folderGuid,
        folderName,
        parentGuid,
        fullFolderPath: fullPath,
        environment: pickProp(props, 'Environment', 'EnvironmentName') || connection.environmentName || '',
      });
    }
    if (batch.length < top) break;
    skip += top;
  }
  return all;
}

export async function syncProjectWiseDocuments(
  connection: WsgConnectionInput,
  creds: ProjectWiseCredentials,
  options?: { modifiedSince?: string; resolvedWsgClass?: string; mappings?: WsgAttributeMappingRule[] }
): Promise<NormalizedPwDocument[]> {
  if (!connection.serverUrl.trim() || !connection.repositoryId.trim()) {
    throw new Error('Configuration Required: ProjectWise WSG URL and Repository ID are required.');
  }
  const baseUrl = normalizeWsgBase(connection.serverUrl);
  const headers = await resolveWsgHeaders(creds);
  const repoEnc = encodeURIComponent(connection.repositoryId.trim());
  const wsgClassPath = (options?.resolvedWsgClass || 'PW_WSG/Document').replace('.', '/');

  const filters: string[] = [];
  if (options?.modifiedSince) {
    filters.push(`ModifyDate+gt+datetime'${options.modifiedSince.replace(/'/g, '')}'`);
  }
  const filterQuery = filters.length > 0 ? `&$filter=${filters.join('+and+')}` : '';

  const docs: NormalizedPwDocument[] = [];
  let skip = 0;
  const top = 200;
  for (let page = 0; page < 15; page += 1) {
    const url = `${baseUrl}/Repositories/${repoEnc}/${wsgClassPath}?$top=${top}&$skip=${skip}${filterQuery}`;
    const resp = await wsgFetchJson<{ instances?: WsgInstance[] }>(url, headers);
    const batch = resp.data.instances || [];
    for (const inst of batch) {
      const props = inst.properties || {};
      const docGuid = pickProp(props, 'DocumentGuid', 'Guid', 'InstanceGuid') || String(inst.instanceId || '');
      if (!docGuid) continue;

      const fileName = pickProp(props, 'FileName', 'File_Name', 'Name');
      const documentName = pickProp(props, 'DocumentName', 'Name', 'Title') || fileName || docGuid;
      const docNumberRaw = pickProp(
        props,
        'DocumentNumber',
        'Document_Number',
        'DocNumber',
        'DocumentCode',
        'Code',
        'TB_DOCUMENT_NUMBER'
      );
      const documentNumber = docNumberRaw || documentName.replace(/\.[a-z0-9]{1,5}$/i, '');
      const fileSize = Number(props.FileSize ?? props.Size ?? 0) || 0;
      const hasFile = Boolean(fileName && fileSize > 0);
      const isPlaceholder =
        Boolean(props.IsPlaceholder) || (!fileName && fileSize === 0) || pickProp(props, 'FileStatus').toLowerCase() === 'placeholder';

      const attributes: Record<string, string> = {};
      for (const [k, v] of Object.entries(props)) {
        if (v !== null && v !== undefined && typeof v !== 'object') {
          attributes[k.slice(0, 80)] = String(v).slice(0, 300);
        }
      }

      if (Array.isArray(options?.mappings)) {
        for (const rule of options.mappings) {
          if (rule.enabled && (rule.direction === 'pw_to_midp' || rule.direction === 'bidirectional')) {
            const val = pickProp(props, rule.pwAttribute);
            if (val) attributes[`mapped:${rule.midpField}`] = val.slice(0, 300);
          }
        }
      }

      const folderGuid = pickProp(props, 'FolderGuid', 'ParentGuid', 'ProjectGuid');
      const folderLocation = pickProp(props, 'FolderPath', 'FullPath', 'Path') || connection.rootFolder || '';

      docs.push({
        id: docGuid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120),
        documentGuid: docGuid,
        instanceId: String(inst.instanceId || docGuid),
        documentNumber,
        documentName,
        fileName,
        description: pickProp(props, 'Description', 'Title', 'DocumentDescription') || documentName,
        revision: pickProp(props, 'Revision', 'Rev', 'DocumentRevision'),
        version: pickProp(props, 'Version', 'VersionString', 'SequenceNumber'),
        suitabilityStatus: pickProp(props, 'Suitability', 'SuitabilityCode', 'StatusCode', 'PurposeCode'),
        workflowState: pickProp(props, 'State', 'WorkflowState', 'WorkFlowStateName', 'Status'),
        documentType: pickProp(props, 'DocumentType', 'InformationType', 'Type'),
        originator: pickProp(props, 'Originator', 'DisciplineOriginator'),
        discipline: pickProp(props, 'Discipline', 'ProjectRole', 'Role'),
        environment: pickProp(props, 'Environment', 'EnvironmentName') || connection.environmentName || '',
        folderGuid,
        folderLocation,
        createdBy: pickProp(props, 'Creator', 'CreatedBy'),
        createdDate: pickProp(props, 'CreateDate', 'CreatedDate'),
        modifiedBy: pickProp(props, 'Updater', 'ModifiedBy', 'LastModifiedBy'),
        modifiedDate: pickProp(props, 'ModifyDate', 'ModifiedDate', 'LastModifiedDate'),
        fileSize,
        fileAvailability: isPlaceholder ? 'Placeholder' : hasFile ? 'Available' : 'Missing',
        projectWiseLink: pickProp(props, 'Url', 'WebUrl', 'ProjectWiseUrl') || `${baseUrl}/Repositories/${repoEnc}/PW_WSG/Document/${encodeURIComponent(docGuid)}`,
        attributes,
      });
    }
    if (batch.length < top) break;
    skip += top;
  }
  return docs;
}

export async function createProjectWisePlaceholder(
  connection: WsgConnectionInput,
  creds: ProjectWiseCredentials,
  input: {
    documentNumber: string;
    documentName: string;
    description?: string;
    destinationFolderGuid: string;
    environmentName?: string;
    attributes?: Record<string, string>;
  }
) {
  const baseUrl = normalizeWsgBase(connection.serverUrl);
  const headers = await resolveWsgHeaders(creds);
  const repoEnc = encodeURIComponent(connection.repositoryId.trim());
  const url = `${baseUrl}/Repositories/${repoEnc}/PW_WSG/Document`;
  const payload = {
    instance: {
      className: 'Document',
      schemaName: 'PW_WSG',
      properties: {
        Name: input.documentName || input.documentNumber,
        DocumentNumber: input.documentNumber,
        Description: input.description || input.documentName || input.documentNumber,
        ParentGuid: input.destinationFolderGuid,
        Environment: input.environmentName || connection.environmentName || undefined,
        ...(input.attributes || {}),
      },
    },
  };
  const resp = await wsgFetchJson<{ instance?: WsgInstance }>(url, headers, { method: 'POST', body: payload });
  const props = resp.data.instance?.properties || {};
  const guid = pickProp(props, 'DocumentGuid', 'Guid') || String(resp.data.instance?.instanceId || '');
  return {
    resultingGuid: guid,
    resultingUrl: pickProp(props, 'Url', 'WebUrl') || `${url}/${encodeURIComponent(guid)}`,
  };
}

export async function createProjectWiseFromTemplate(
  connection: WsgConnectionInput,
  creds: ProjectWiseCredentials,
  input: {
    templateDocumentGuid: string;
    destinationFolderGuid: string;
    newDocumentNumber: string;
    newDocumentTitle: string;
    environmentName?: string;
    attributes?: Record<string, string>;
  }
) {
  const baseUrl = normalizeWsgBase(connection.serverUrl);
  const headers = await resolveWsgHeaders(creds);
  const repoEnc = encodeURIComponent(connection.repositoryId.trim());
  const url = `${baseUrl}/Repositories/${repoEnc}/PW_WSG/Document/${encodeURIComponent(input.templateDocumentGuid)}/$copy`;
  const payload = {
    destinationFolderGuid: input.destinationFolderGuid,
    properties: {
      Name: input.newDocumentTitle || input.newDocumentNumber,
      DocumentNumber: input.newDocumentNumber,
      Description: input.newDocumentTitle,
      Environment: input.environmentName || connection.environmentName || undefined,
      ...(input.attributes || {}),
    },
  };
  const resp = await wsgFetchJson<{ instance?: WsgInstance }>(url, headers, { method: 'POST', body: payload });
  const props = resp.data.instance?.properties || {};
  const guid = pickProp(props, 'DocumentGuid', 'Guid') || String(resp.data.instance?.instanceId || '');
  return {
    resultingGuid: guid,
    resultingUrl: pickProp(props, 'Url', 'WebUrl') || `${baseUrl}/Repositories/${repoEnc}/PW_WSG/Document/${encodeURIComponent(guid)}`,
  };
}
