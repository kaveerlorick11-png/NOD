import type { EnterpriseRole, UserPermissions, UserRole } from '../types';

export const NON_GOOGLE_SIGNIN_DOMAINS = ['nodwyer.com'] as const;

export function isNonGoogleEmail(email: string): boolean {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = clean.slice(atIdx + 1);
  return NON_GOOGLE_SIGNIN_DOMAINS.some(
    (allowed) => domain === allowed || domain.endsWith(`.${allowed}`)
  );
}

export interface SessionUser {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  emailVerified: boolean;
  role?: UserRole;
  enterpriseRole?: EnterpriseRole;
  permissions?: UserPermissions;
  orgId?: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface ApiErrorInfo {
  code?: string | null;
  error: string;
  operationType?: OperationType;
  path?: string | null;
}

// In-memory session bearer token ONLY (never persisted in localStorage/sessionStorage)
let inMemoryBearerToken: string | null = null;
let currentSessionUser: SessionUser | null = null;
const authListeners = new Set<(user: SessionUser | null) => void>();

function notifyAuthListeners(user: SessionUser | null): void {
  currentSessionUser = user;
  authListeners.forEach((cb) => {
    try {
      cb(user);
    } catch {
      // ignore subscriber exceptions
    }
  });
}

export function getAuthBearerToken(): string | null {
  return inMemoryBearerToken;
}

export function setAuthBearerToken(token: string | null): void {
  inMemoryBearerToken = token && token.trim() ? token.trim() : null;
}

export async function authorizedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (inMemoryBearerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}

export async function apiRequestJson<T = Record<string, unknown>>(
  url: string,
  options?: {
    method?: string;
    body?: unknown;
    operationType?: OperationType;
  }
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  let body: BodyInit | undefined;
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const resp = await authorizedFetch(url, {
    method: options?.method || 'GET',
    headers,
    body,
  });

  const text = await resp.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { error: text || `HTTP ${resp.status}` };
  }

  if (!resp.ok || parsed.ok === false) {
    const code = typeof parsed.code === 'string' ? parsed.code : `http-${resp.status}`;
    const msg = typeof parsed.error === 'string' ? parsed.error : `Request failed (HTTP ${resp.status})`;
    const err = new Error(
      JSON.stringify({
        code,
        error: msg,
        operationType: options?.operationType || OperationType.WRITE,
        path: url,
      })
    ) as Error & { code?: string };
    err.code = code;
    throw err;
  }

  return parsed as T;
}

export function formatApiError(
  err: unknown,
  fallback = 'Operation failed.'
): string {
  if (!err) return fallback;
  const rawCode =
    typeof err === 'object' && 'code' in err
      ? (err as { code?: unknown }).code
      : null;
  const directCode = typeof rawCode === 'string' && rawCode ? rawCode : '';
  const rawMsg = err instanceof Error ? err.message : String(err || '');

  if (!rawMsg) {
    return directCode ? `[${directCode}] ${fallback}` : fallback;
  }

  try {
    const parsed = JSON.parse(rawMsg) as Partial<ApiErrorInfo>;
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      const codePrefix = parsed.code ? `[${parsed.code}] ` : '';
      const opTarget =
        parsed.operationType || parsed.path
          ? ` (${[parsed.operationType, parsed.path].filter(Boolean).join(' ')})`
          : '';
      return `${codePrefix}${parsed.error}${opTarget}`;
    }
  } catch {
    // Plain error
  }

  if (directCode && !rawMsg.includes(directCode)) {
    return `[${directCode}] ${rawMsg}`;
  }
  return rawMsg;
}

export const formatFirebaseError = formatApiError;

export async function loadCurrentSession(): Promise<{
  authenticated: boolean;
  user: SessionUser | null;
  unprovisionedEmail?: string;
  cfAccessConfigured?: boolean;
}> {
  const resp = await authorizedFetch('/api/auth/session', { method: 'GET' });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    authenticated?: boolean;
    user?: SessionUser | null;
    unprovisionedEmail?: string;
    cfAccessConfigured?: boolean;
    error?: string;
  };
  if (resp.status === 403 && data.unprovisionedEmail) {
    return {
      authenticated: false,
      user: {
        uid: '',
        email: data.unprovisionedEmail,
        displayName: data.unprovisionedEmail,
        emailVerified: true,
      },
      unprovisionedEmail: data.unprovisionedEmail,
      cfAccessConfigured: data.cfAccessConfigured,
    };
  }
  const user = data.authenticated && data.user ? data.user : null;
  currentSessionUser = user;
  return {
    authenticated: Boolean(user),
    user,
    cfAccessConfigured: data.cfAccessConfigured,
  };
}

export function onSessionAuthChanged(
  callback: (user: SessionUser | null) => void
): () => void {
  authListeners.add(callback);
  let active = true;

  if (currentSessionUser) {
    callback(currentSessionUser);
  } else {
    void loadCurrentSession()
      .then((res) => {
        if (!active) return;
        notifyAuthListeners(res.user);
      })
      .catch(() => {
        if (active) callback(null);
      });
  }

  return () => {
    active = false;
    authListeners.delete(callback);
  };
}

export async function checkEmailAccess(email: string): Promise<{
  provisioned: boolean;
  needsPasswordSetup: boolean;
}> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  return apiRequestJson<{ provisioned: boolean; needsPasswordSetup: boolean }>(
    '/api/auth/check-email',
    {
      method: 'POST',
      body: { email: cleanEmail },
      operationType: OperationType.GET,
    }
  );
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<SessionUser> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const data = await apiRequestJson<{
    ok: true;
    token: string;
    user: SessionUser;
  }>('/api/auth/login', {
    method: 'POST',
    body: { email: cleanEmail, password },
    operationType: OperationType.GET,
  });
  setAuthBearerToken(data.token);
  notifyAuthListeners(data.user);
  return data.user;
}

export async function registerWithEmailPassword(
  email: string,
  password: string,
  displayName?: string
): Promise<SessionUser> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const data = await apiRequestJson<{
    ok: true;
    token: string;
    user: SessionUser;
  }>('/api/auth/register', {
    method: 'POST',
    body: { email: cleanEmail, password, displayName },
    operationType: OperationType.CREATE,
  });
  setAuthBearerToken(data.token);
  notifyAuthListeners(data.user);
  return data.user;
}

export async function reloadSessionUser(): Promise<SessionUser | null> {
  const res = await loadCurrentSession();
  notifyAuthListeners(res.user);
  return res.user;
}

export async function signOutUser(): Promise<void> {
  await authorizedFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  setAuthBearerToken(null);
  notifyAuthListeners(null);
}

export function getEmailFromPendingLink(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('invitedEmail') || params.get('invite') || '').trim().toLowerCase();
}

export async function testConnection(): Promise<void> {
  await fetch('/api/health', { method: 'GET' });
}

export async function openProtectedR2File(
  fileUrl: string,
  fallbackFileName = 'document',
  options?: { inline?: boolean }
): Promise<void> {
  if (!fileUrl) return;
  const trimmed = fileUrl.trim();
  const isInternalProtected = trimmed.startsWith('/api/files/');
  if (!isInternalProtected) {
    const a = document.createElement('a');
    a.href = trimmed;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  const targetUrl =
    options?.inline && !trimmed.includes('inline=')
      ? `${trimmed}${trimmed.includes('?') ? '&' : '?'}inline=1`
      : trimmed;

  const resp = await authorizedFetch(targetUrl, { method: 'GET' });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(text || `Unable to download protected file (HTTP ${resp.status}).`);
  }

  const blob = await resp.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  if (options?.inline) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  } else {
    a.download = fallbackFileName;
  }
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}
