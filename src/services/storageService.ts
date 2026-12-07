import type { StoredFileCategory, StoredFileRecord } from '../types';
import {
  apiRequestJson,
  authorizedFetch,
  openProtectedR2File,
  OperationType,
} from './authClient';

export interface UploadedDeliverableFile {
  fileId?: string;
  attachmentUrl: string;
  attachmentPath: string;
  attachmentName: string;
  attachmentType: string;
  attachmentSize: number;
  attachmentUploadedAt: string;
  backend: 'cloudflare-r2';
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'dwg',
  'dxf',
  'ifc',
  'rvt',
  'rfa',
  'nwd',
  'nwc',
  'dgn',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'txt',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'zip',
]);

function sanitizeFileName(rawName: string): string {
  const base = String(rawName || 'document')
    .replace(/[^a-zA-Z0-9._\-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 140);
  return base || 'document';
}

export function validateDeliverableFile(file: File): void {
  if (!file) {
    throw new Error('Select a file to upload.');
  }
  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 25 MB maximum upload size.');
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file type ".${ext}". Allowed: PDF, DWG, IFC, RVT, DGN, Office, CSV, images, ZIP.`
    );
  }
}

export async function uploadDeliverableDocument(params: {
  projectId: string;
  deliverableId?: string;
  file: File;
  category?: StoredFileCategory;
  linkToDeliverable?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<UploadedDeliverableFile> {
  const { projectId, deliverableId = '', file, category, linkToDeliverable = true, onProgress } = params;
  validateDeliverableFile(file);

  const safeName = sanitizeFileName(file.name);
  const form = new FormData();
  form.append('projectId', projectId);
  if (deliverableId) form.append('deliverableId', deliverableId);
  if (category) form.append('category', category);
  form.append('linkToDeliverable', linkToDeliverable ? 'true' : 'false');
  form.append('file', file, safeName);

  onProgress?.(30);
  const resp = await authorizedFetch('/api/files/upload', {
    method: 'POST',
    body: form,
  });

  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    file?: { id?: string };
    attachmentUrl?: string;
    attachmentPath?: string;
    attachmentName?: string;
    attachmentType?: string;
    attachmentSize?: number;
    attachmentUploadedAt?: string;
  };

  if (!resp.ok || data.ok === false || !data.attachmentUrl) {
    throw new Error(data.error || `Upload to Cloudflare R2 failed (HTTP ${resp.status}).`);
  }

  onProgress?.(100);
  return {
    fileId: data.file?.id,
    attachmentUrl: data.attachmentUrl,
    attachmentPath: data.attachmentPath || '',
    attachmentName: data.attachmentName || safeName,
    attachmentType: data.attachmentType || file.type || 'application/octet-stream',
    attachmentSize: Number(data.attachmentSize || file.size),
    attachmentUploadedAt: data.attachmentUploadedAt || new Date().toISOString(),
    backend: 'cloudflare-r2',
  };
}

export async function listProjectStoredFiles(
  projectId: string,
  options?: { category?: StoredFileCategory; deliverableId?: string }
): Promise<StoredFileRecord[]> {
  if (!projectId) return [];
  const qs = new URLSearchParams();
  if (options?.category) qs.set('category', options.category);
  if (options?.deliverableId) qs.set('deliverableId', options.deliverableId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiRequestJson<{ ok: true; files: StoredFileRecord[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/files${suffix}`,
    { method: 'GET', operationType: OperationType.LIST }
  );
  return Array.isArray(res.files) ? res.files : [];
}

export async function replaceStoredFile(fileId: string, file: File): Promise<void> {
  validateDeliverableFile(file);
  const form = new FormData();
  form.append('file', file, sanitizeFileName(file.name));
  const resp = await authorizedFetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'PUT',
    body: form,
  });
  const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `Failed to replace file (HTTP ${resp.status}).`);
  }
}

export async function deleteStoredFile(fileId: string): Promise<void> {
  await apiRequestJson(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    operationType: OperationType.DELETE,
  });
}

export async function deleteDeliverableAttachment(
  attachmentPath: string | undefined,
  projectId?: string
): Promise<void> {
  if (!attachmentPath || !projectId) return;
  try {
    const files = await listProjectStoredFiles(projectId);
    const match = files.find((f) => f.r2Key === attachmentPath);
    if (match) {
      await deleteStoredFile(match.id);
    }
  } catch {
    // Ignore cleanup errors for missing files
  }
}

export async function downloadProtectedProjectFile(
  fileUrl: string,
  fileName = 'document',
  inline = false
): Promise<void> {
  await openProtectedR2File(fileUrl, fileName, { inline });
}
