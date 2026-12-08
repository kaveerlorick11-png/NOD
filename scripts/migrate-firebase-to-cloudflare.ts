import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createNodeD1Database, createNodeR2Bucket } from '../server/nodeAdapters';
import {
  defaultPermissionsForRole,
  deterministicUidForEmail,
  emailToKey,
  enterpriseToLegacyRole,
  normalizeEnterpriseRole,
  normalizeLegacyRole,
  sanitizePermissions,
  type EnterpriseRole,
  type LegacyUserRole,
} from '../worker/auth';
import type { D1Database, D1PreparedStatement, R2Bucket } from '../worker/env';

const NAMING_KEYS = [
  'project',
  'phase',
  'element',
  'spatial',
  'level',
  'informationType',
  'originator',
  'projectRole',
  'number',
] as const;

export interface FirebaseAttachmentFixture {
  id?: string;
  projectId: string;
  deliverableId?: string;
  category?: string;
  fileName: string;
  contentType?: string;
  base64Data?: string;
  gcsPath?: string;
}

export interface FirebaseMigrationSnapshot {
  orgId?: string;
  orgName?: string;
  members?: Array<Record<string, unknown>>;
  appSettings?: Record<string, unknown> | null;
  userPreferences?: Array<Record<string, unknown>>;
  backupSnapshots?: Array<Record<string, unknown>>;
  projects?: Array<Record<string, unknown>>;
  attachments?: FirebaseAttachmentFixture[];
}

export interface MigrationOptions {
  db?: D1Database;
  bucket?: R2Bucket;
  emitSqlPath?: string;
  dryRun?: boolean;
  sourceSystem?: string;
  gcsBucketName?: string;
}

export interface MigrationSummary {
  runId: string;
  sourceSystem: string;
  dryRun: boolean;
  counts: {
    organisations: number;
    users: number;
    projects: number;
    projectMembers: number;
    namingConventions: number;
    deliverables: number;
    auditLogs: number;
    cdeConfigs: number;
    pwDocuments: number;
    pwFolders: number;
    pwEnvironments: number;
    pwMappings: number;
    pwSyncHistory: number;
    pwPlaceholderRequests: number;
    pwAuditLogs: number;
    backupSnapshots: number;
    userPreferences: number;
    storedFiles: number;
  };
  checksumSha256: string;
  sqlStatementsCount: number;
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'boolean') return val ? '1' : '0';
  const s = String(val).replace(/'/g, "''");
  return `'${s}'`;
}

function formatSql(template: string, params: unknown[]): string {
  let idx = 0;
  return template.replace(/\?/g, () => {
    const val = idx < params.length ? params[idx] : null;
    idx += 1;
    return sqlLiteral(val);
  });
}

function asPreserveString(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

/**
 * Read-only extraction from Firebase Firestore & Storage (never mutates or deletes Firebase data).
 */
async function loadSnapshotFromFirebaseAdmin(
  firebaseProjectId?: string
): Promise<{ snapshot: FirebaseMigrationSnapshot; gcsBucket?: { file: (p: string) => { download: () => Promise<[Buffer]> } } }> {
  const [{ cert, getApps, initializeApp }, { getFirestore }, { getStorage }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/firestore'),
    import('firebase-admin/storage'),
  ]);

  const app = getApps().length
    ? getApps()[0]
    : (() => {
        const serviceJsonRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        if (serviceJsonRaw) {
          const credObj = JSON.parse(serviceJsonRaw);
          return initializeApp({
            credential: cert(credObj),
            projectId: firebaseProjectId || credObj.project_id,
            storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${firebaseProjectId || credObj.project_id}.appspot.com`,
          });
        }
        return initializeApp({
          ...(firebaseProjectId ? { projectId: firebaseProjectId } : {}),
          ...(process.env.FIREBASE_STORAGE_BUCKET ? { storageBucket: process.env.FIREBASE_STORAGE_BUCKET } : {}),
        });
      })();

  const db = getFirestore(app);
  type DocLike = { id: string; data: () => Record<string, unknown> };
  const [membersSnap, settingsDoc, prefsSnap, backupsSnap, projectsSnap] = await Promise.all([
    db.collection('workspace_members').get(),
    db.collection('app_settings').doc('default').get().catch(() => null),
    db.collection('user_preferences').get(),
    db.collection('backup_snapshots').get().catch(() => ({ docs: [] as DocLike[] })),
    db.collection('projects').get(),
  ]);

  const members = membersSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() }));
  const userPreferences = prefsSnap.docs.map((d: DocLike) => ({ userUid: d.id, ...d.data() }));
  const backupSnapshots = backupsSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() }));

  const projects: Array<Record<string, unknown>> = [];
  for (const pDoc of projectsSnap.docs) {
    const pData = pDoc.data() as Record<string, unknown>;
    const pid = pDoc.id;

    const [
      delivsSnap,
      auditsSnap,
      cdeCfgDoc,
      pwDocsSnap,
      pwFoldersSnap,
      pwEnvsSnap,
      pwMapsSnap,
      pwHistSnap,
      pwPhSnap,
      pwAuditsSnap,
    ] = await Promise.all([
      db.collection('projects').doc(pid).collection('deliverables').get(),
      db.collection('projects').doc(pid).collection('audit_logs').get(),
      db.collection('projects').doc(pid).collection('cde_integrations').doc('projectwise').get().catch(() => null),
      db.collection('projects').doc(pid).collection('pw_documents').get(),
      db.collection('projects').doc(pid).collection('pw_folders').get(),
      db.collection('projects').doc(pid).collection('pw_environments').get(),
      db.collection('projects').doc(pid).collection('pw_attribute_mappings').get(),
      db.collection('projects').doc(pid).collection('pw_sync_history').get(),
      db.collection('projects').doc(pid).collection('pw_placeholder_requests').get(),
      db.collection('projects').doc(pid).collection('pw_audit_logs').get(),
    ]);

    projects.push({
      ...pData,
      id: pid,
      rows: delivsSnap.docs.map((d: DocLike) => ({ _id: d.id, ...d.data() })),
      auditLog: auditsSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      cdeConfig: cdeCfgDoc && cdeCfgDoc.exists ? { id: cdeCfgDoc.id, ...cdeCfgDoc.data() } : null,
      pwDocuments: pwDocsSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      pwFolders: pwFoldersSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      pwEnvironments: pwEnvsSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      pwMappings: pwMapsSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      pwSyncHistory: pwHistSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      pwPlaceholderRequests: pwPhSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
      pwAuditLogs: pwAuditsSnap.docs.map((d: DocLike) => ({ id: d.id, ...d.data() })),
    });
  }

  let gcsBucket: { file: (p: string) => { download: () => Promise<[Buffer]> } } | undefined;
  try {
    gcsBucket = getStorage(app).bucket() as unknown as {
      file: (p: string) => { download: () => Promise<[Buffer]> };
    };
  } catch {
    gcsBucket = undefined;
  }

  return {
    snapshot: {
      orgId: 'org_nod',
      orgName: "Nicholas O'Dwyer",
      members,
      appSettings: settingsDoc && settingsDoc.exists ? (settingsDoc.data() as Record<string, unknown>) : null,
      userPreferences,
      backupSnapshots,
      projects,
    },
    gcsBucket,
  };
}

export async function migrateSnapshotData(
  snapshot: FirebaseMigrationSnapshot,
  options: MigrationOptions = {},
  gcsBucket?: { file: (p: string) => { download: () => Promise<[Buffer]> } }
): Promise<MigrationSummary> {
  const runId = `mig_${crypto.randomBytes(6).toString('hex')}`;
  const orgId = asPreserveString(snapshot.orgId, 'org_nod') || 'org_nod';
  const orgName = asPreserveString(snapshot.orgName, "Nicholas O'Dwyer") || "Nicholas O'Dwyer";
  const now = new Date().toISOString();

  const counts = {
    organisations: 1,
    users: 0,
    projects: 0,
    projectMembers: 0,
    namingConventions: 0,
    deliverables: 0,
    auditLogs: 0,
    cdeConfigs: 0,
    pwDocuments: 0,
    pwFolders: 0,
    pwEnvironments: 0,
    pwMappings: 0,
    pwSyncHistory: 0,
    pwPlaceholderRequests: 0,
    pwAuditLogs: 0,
    backupSnapshots: 0,
    userPreferences: 0,
    storedFiles: 0,
  };

  const sqlLines: string[] = [
    '-- Nicholas O\'Dwyer Firebase -> Cloudflare D1 Migration',
    `-- Run ID: ${runId}`,
    `-- Generated At: ${now}`,
    'PRAGMA foreign_keys = ON;',
  ];
  const dbStatements: D1PreparedStatement[] = [];

  const pushStmt = (sql: string, params: unknown[]) => {
    sqlLines.push(`${formatSql(sql, params)};`);
    if (options.db && !options.dryRun) {
      dbStatements.push(options.db.prepare(sql).bind(...params));
    }
  };

  // 1. Organisation
  pushStmt(
    `INSERT OR REPLACE INTO organisations (id, name, slug, primary_domain, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [orgId, orgName, 'nicholas-odwyer', 'nodwyer.com', now, now]
  );

  // 2. Users / Workspace Members
  const userUidByEmail = new Map<string, string>();
  for (const m of snapshot.members || []) {
    const email = asPreserveString(m.email).trim().toLowerCase();
    if (!email || !email.includes('@')) continue;
    const role: LegacyUserRole = normalizeLegacyRole(m.role);
    const enterpriseRole: EnterpriseRole = normalizeEnterpriseRole(m.enterpriseRole, role);
    const perms = sanitizePermissions(m.permissions, role, enterpriseRole);
    const uid = asPreserveString(m.uid) || (await deterministicUidForEmail(email));
    const id = asPreserveString(m.id) || emailToKey(email);
    const name = asPreserveString(m.name || m.displayName || email.split('@')[0]);
    const team = asPreserveString(m.team);
    const addedAt = asPreserveString(m.addedAt, now);

    userUidByEmail.set(email, uid);
    counts.users += 1;

    pushStmt(
      `INSERT OR REPLACE INTO users (
         id, uid, org_id, email, name, role, enterprise_role, team, permissions_json,
         email_verified, enabled, auth_provider, added_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'cloudflare-access', ?, ?)`,
      [id, uid, orgId, email, name, role, enterpriseRole, team, JSON.stringify(perms), addedAt, now]
    );
  }

  // 3. App Settings
  if (snapshot.appSettings) {
    const s = snapshot.appSettings;
    pushStmt(
      `INSERT OR REPLACE INTO app_settings (
         id, org_id, server_label, environment, realtime_sync_enabled,
         presence_heartbeat_seconds, enforce_unique_doc_numbers, audit_trail_enabled,
         auto_backup_policy_enabled, default_backup_format, require_revision_on_shared,
         webhook_url, active_cloud_server_id, custom_cloud_servers_json, updated_by_uid, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'default',
        orgId,
        asPreserveString(s.serverLabel, 'NOD Cloudflare Workers Cluster'),
        asPreserveString(s.environment, 'production'),
        s.realtimeSyncEnabled !== false ? 1 : 0,
        Number(s.presenceHeartbeatSeconds || 60),
        s.enforceUniqueDocNumbers !== false ? 1 : 0,
        s.auditTrailEnabled !== false ? 1 : 0,
        s.autoBackupPolicyEnabled !== false ? 1 : 0,
        asPreserveString(s.defaultBackupFormat, 'json'),
        s.requireRevisionOnShared !== false ? 1 : 0,
        asPreserveString(s.webhookUrl),
        asPreserveString(s.activeCloudServerId, 'cf-workers-primary'),
        JSON.stringify(Array.isArray(s.customCloudServers) ? s.customCloudServers : []),
        asPreserveString(s.updatedByUid),
        now,
      ]
    );
  }

  // 4. User Preferences
  for (const pref of snapshot.userPreferences || []) {
    const userUid = asPreserveString(pref.userUid || pref.uid || pref.id);
    if (!userUid) continue;
    counts.userPreferences += 1;
    pushStmt(
      `INSERT OR REPLACE INTO user_preferences (
         user_uid, active_environment, active_project_id, favorite_project_ids_json,
         recent_project_ids_json, backup_settings_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        userUid,
        pref.activeEnvironment === 'testing' ? 'testing' : 'production',
        asPreserveString(pref.activeProjectId),
        JSON.stringify(Array.isArray(pref.favoriteProjectIds) ? pref.favoriteProjectIds : []),
        JSON.stringify(Array.isArray(pref.recentProjectIds) ? pref.recentProjectIds : []),
        JSON.stringify(pref.backupSettings && typeof pref.backupSettings === 'object' ? pref.backupSettings : {}),
        now,
      ]
    );
  }

  // 5. Backup Snapshots
  for (const snap of snapshot.backupSnapshots || []) {
    const snapId = asPreserveString(snap.id) || `snap_${crypto.randomBytes(6).toString('hex')}`;
    const userUid = asPreserveString(snap.userUid || snap.ownerUid || 'migrated');
    const dataJson = asPreserveString(snap.dataJson || (snap.data ? JSON.stringify(snap.data) : '{}'));
    const sizeBytes = Number(snap.sizeBytes || Buffer.byteLength(dataJson, 'utf8'));
    counts.backupSnapshots += 1;
    pushStmt(
      `INSERT OR REPLACE INTO backup_snapshots (
         id, user_uid, label, project_count, deliverable_count, size_bytes, r2_key, data_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        snapId,
        userUid,
        asPreserveString(snap.label, 'Migrated Firebase Backup'),
        Number(snap.projectCount || 0),
        Number(snap.deliverableCount || 0),
        sizeBytes,
        '',
        dataJson,
        asPreserveString(snap.createdAt, now),
      ]
    );
  }

  // 6. Projects, Members, Naming Conventions, Deliverables, Audit Logs, CDE
  const attachmentsByDeliverable = new Map<string, FirebaseAttachmentFixture[]>();
  for (const att of snapshot.attachments || []) {
    if (!att.projectId || !att.fileName) continue;
    const key = `${att.projectId}::${att.deliverableId || ''}`;
    if (!attachmentsByDeliverable.has(key)) attachmentsByDeliverable.set(key, []);
    attachmentsByDeliverable.get(key)!.push(att);
  }

  for (const proj of snapshot.projects || []) {
    const pid = asPreserveString(proj.id) || `proj_${crypto.randomBytes(6).toString('hex')}`;
    const code = asPreserveString(proj.code || 'PROJ').toUpperCase();
    const rows = Array.isArray(proj.rows) ? (proj.rows as Array<Record<string, unknown>>) : [];
    const issuedCount = rows.filter((r) =>
      ['shared', 'published', 'accepted'].includes(asPreserveString(r.status).toLowerCase())
    ).length;
    const ownerUid = asPreserveString(proj.ownerUid, 'migrated_owner');

    counts.projects += 1;
    pushStmt(
      `INSERT OR REPLACE INTO projects (
         id, org_id, name, code, environment, client_name, information_manager, standard,
         owner_uid, project_wise_json, deliverable_count, issued_count, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        pid,
        orgId,
        asPreserveString(proj.name, code),
        code,
        proj.environment === 'testing' ? 'testing' : 'production',
        asPreserveString(proj.clientName),
        asPreserveString(proj.informationManager),
        asPreserveString(proj.standard, 'ISO 19650-2:2018 (National Annex)'),
        ownerUid,
        JSON.stringify(proj.projectWise && typeof proj.projectWise === 'object' ? proj.projectWise : {}),
        rows.length,
        issuedCount,
        asPreserveString(proj.createdAt, now),
        now,
      ]
    );

    // Project Members
    const memberPerms = (proj.memberPermissions && typeof proj.memberPermissions === 'object'
      ? proj.memberPermissions
      : {}) as Record<string, Record<string, unknown>>;
    const pmEmails = new Set(
      (Array.isArray(proj.projectManagerEmails) ? proj.projectManagerEmails : []).map((e) =>
        String(e).trim().toLowerCase()
      )
    );
    const memberEmails = new Set(
      (Array.isArray(proj.memberEmails) ? proj.memberEmails : []).map((e) =>
        String(e).trim().toLowerCase()
      )
    );
    for (const key of Object.keys(memberPerms)) {
      const ov = memberPerms[key];
      const email = asPreserveString(ov.email).trim().toLowerCase();
      if (email) memberEmails.add(email);
    }

    for (const email of memberEmails) {
      if (!email || !email.includes('@')) continue;
      const key = emailToKey(email);
      const ov = memberPerms[key] || memberPerms[email] || {};
      const role: LegacyUserRole = pmEmails.has(email)
        ? 'Project Manager'
        : normalizeLegacyRole(ov.role);
      const enterpriseRole = normalizeEnterpriseRole(ov.enterpriseRole, role);
      const perms = sanitizePermissions(ov.permissions, role, enterpriseRole);
      const enabled = ov.enabled !== false ? 1 : 0;
      const isPm = enabled && (pmEmails.has(email) || role === 'Project Manager' || role === 'Administrator') ? 1 : 0;
      const uid = userUidByEmail.get(email) || (await deterministicUidForEmail(email));

      counts.projectMembers += 1;
      pushStmt(
        `INSERT OR REPLACE INTO project_members (
           id, project_id, user_email, user_id, role, enterprise_role, enabled, is_project_manager, permissions_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `${pid}__${key}`,
          pid,
          email,
          uid,
          role,
          enterpriseRole,
          enabled,
          isPm,
          JSON.stringify(perms),
          now,
          now,
        ]
      );
    }

    // Naming Conventions
    const codeLists = (proj.codeLists && typeof proj.codeLists === 'object'
      ? proj.codeLists
      : {}) as Record<string, unknown>;
    for (const key of NAMING_KEYS) {
      const vals = Array.isArray(codeLists[key])
        ? codeLists[key].map((v) => asPreserveString(v))
        : key === 'project'
        ? [code]
        : [];
      counts.namingConventions += 1;
      pushStmt(
        `INSERT OR REPLACE INTO naming_conventions (id, project_id, container_key, code_values_json, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [`${pid}__${key}`, pid, key, JSON.stringify(vals), now]
      );
    }

    // Deliverables (STRICT leading-zero string preservation)
    for (let idx = 0; idx < rows.length; idx += 1) {
      const d = rows[idx];
      const delivId = asPreserveString(d._id || d.id) || `deliv_${crypto.randomBytes(6).toString('hex')}`;
      const seq = Number.isFinite(Number(d.sequence)) ? Number(d.sequence) : idx + 1;
      const taskSeq = Number.isFinite(Number(d.taskSequence)) ? Number(d.taskSequence) : idx + 1;
      const attSize =
        d.attachmentSize !== undefined && d.attachmentSize !== null && Number.isFinite(Number(d.attachmentSize))
          ? Number(d.attachmentSize)
          : null;

      counts.deliverables += 1;
      pushStmt(
        `INSERT OR REPLACE INTO deliverables (
           id, project_id, owner_uid, package_item_no, type, document_number, description,
           status, workstage, package, package_sequence, programme_reference, date_issued,
           revision_issued, cde_document_revision, cde_document_url, exchange_formats,
           project_code, phase, element, spatial, level, information_type, originator,
           project_role, number_code, purpose_code, acceptance_code, revision, reference_model,
           attachment_url, attachment_path, attachment_name, attachment_type, attachment_size,
           attachment_uploaded_at, task_team, planned_issue, sequence, task_sequence,
           project_wise_id, cde_verification_status, cde_last_synced_at, updated_by_uid,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          delivId,
          pid,
          asPreserveString(d.ownerUid, ownerUid),
          asPreserveString(d.packageItemNo),
          asPreserveString(d.type, 'DR'),
          asPreserveString(d.documentNumber),
          asPreserveString(d.description),
          asPreserveString(d.status, 'Not Started'),
          asPreserveString(d.workstage),
          asPreserveString(d.package),
          asPreserveString(d.packageSequence),
          asPreserveString(d.programmeReference),
          asPreserveString(d.dateIssued),
          asPreserveString(d.revisionIssued),
          asPreserveString(d.cdeDocumentRevision),
          asPreserveString(d.cdeDocumentUrl),
          asPreserveString(d.exchangeFormats),
          asPreserveString(d.project, code),
          asPreserveString(d.phase),
          asPreserveString(d.element),
          asPreserveString(d.spatial),
          asPreserveString(d.level),
          asPreserveString(d.informationType),
          asPreserveString(d.originator),
          asPreserveString(d.projectRole),
          asPreserveString(d.number),
          asPreserveString(d.purposeCode),
          asPreserveString(d.acceptanceCode),
          asPreserveString(d.revision),
          asPreserveString(d.referenceModel),
          asPreserveString(d.attachmentUrl),
          asPreserveString(d.attachmentPath),
          asPreserveString(d.attachmentName),
          asPreserveString(d.attachmentType),
          attSize,
          asPreserveString(d.attachmentUploadedAt),
          asPreserveString(d.taskTeam),
          asPreserveString(d.plannedIssue),
          seq,
          taskSeq,
          asPreserveString(d.projectWiseId),
          asPreserveString(d.cdeVerificationStatus),
          asPreserveString(d.cdeLastSyncedAt),
          asPreserveString(d.updatedByUid, ownerUid),
          asPreserveString(d.createdAt, now),
          asPreserveString(d.updatedAt, now),
        ]
      );

      // Migrate deliverable attachments from fixture or GCS
      const linkedAtts = attachmentsByDeliverable.get(`${pid}::${delivId}`) || [];
      if (
        linkedAtts.length === 0 &&
        asPreserveString(d.attachmentPath) &&
        gcsBucket &&
        !options.dryRun
      ) {
        linkedAtts.push({
          projectId: pid,
          deliverableId: delivId,
          fileName: asPreserveString(d.attachmentName, 'document.bin'),
          contentType: asPreserveString(d.attachmentType, 'application/octet-stream'),
          gcsPath: asPreserveString(d.attachmentPath),
        });
      }

      for (const att of linkedAtts) {
        let bytes: Buffer | null = null;
        if (att.base64Data) {
          bytes = Buffer.from(att.base64Data.replace(/^data:[^;]+;base64,/, ''), 'base64');
        } else if (att.gcsPath && gcsBucket) {
          const [downloaded] = await gcsBucket.file(att.gcsPath).download();
          bytes = downloaded;
        }
        if (!bytes || bytes.length === 0) continue;

        const fileId = att.id || `fil_${crypto.randomBytes(6).toString('hex')}`;
        const safeName = att.fileName.replace(/[^a-zA-Z0-9._\-]/g, '_');
        const category = att.category || 'attachment';
        const r2Key = `${orgId}/${pid}/${category}/${fileId}_${safeName}`;
        const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

        if (options.bucket && !options.dryRun) {
          await options.bucket.put(r2Key, new Uint8Array(bytes), {
            httpMetadata: {
              contentType: att.contentType || 'application/octet-stream',
              contentDisposition: `attachment; filename="${safeName}"`,
            },
            customMetadata: {
              orgId,
              projectId: pid,
              deliverableId: delivId,
              migratedFrom: 'firebase-storage',
            },
          });
        }

        counts.storedFiles += 1;
        pushStmt(
          `INSERT OR REPLACE INTO stored_files (
             id, org_id, project_id, deliverable_id, category, r2_key, file_name,
             content_type, size_bytes, sha256, uploaded_by_uid, uploaded_by_email, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            fileId,
            orgId,
            pid,
            delivId,
            category,
            r2Key,
            safeName,
            att.contentType || 'application/octet-stream',
            bytes.length,
            sha256,
            ownerUid,
            'migration@nodwyer.com',
            now,
            now,
          ]
        );

        pushStmt(
          `UPDATE deliverables SET attachment_url = ?, attachment_path = ?, attachment_name = ?, attachment_type = ?, attachment_size = ? WHERE id = ? AND project_id = ?`,
          [
            `/api/files/${fileId}/download`,
            r2Key,
            safeName,
            att.contentType || 'application/octet-stream',
            bytes.length,
            delivId,
            pid,
          ]
        );
      }
    }

    // Audit Logs
    const auditLogs = Array.isArray(proj.auditLog) ? (proj.auditLog as Array<Record<string, unknown>>) : [];
    for (const a of auditLogs) {
      const aid = asPreserveString(a.id) || `aud_${crypto.randomBytes(6).toString('hex')}`;
      const action =
        a.action === 'added' || a.action === 'edited' || a.action === 'deleted' ? a.action : 'edited';
      const ts = asPreserveString(a.timestamp, now);
      counts.auditLogs += 1;
      pushStmt(
        `INSERT OR REPLACE INTO audit_logs (
           id, project_id, timestamp, user_name, user_role, action, deliverable_id,
           document_number, description, field_name, old_value, new_value, summary, actor_uid, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          aid,
          pid,
          ts,
          asPreserveString(a.user, 'System'),
          asPreserveString(a.userRole, 'Administrator'),
          action,
          asPreserveString(a.deliverableId),
          asPreserveString(a.documentNumber),
          asPreserveString(a.description),
          asPreserveString(a.field),
          asPreserveString(a.oldValue),
          asPreserveString(a.newValue),
          asPreserveString(a.summary),
          asPreserveString(a.actorUid, ownerUid),
          ts,
        ]
      );
    }

    // ProjectWise CDE Config
    const cdeCfg = proj.cdeConfig as Record<string, unknown> | null | undefined;
    if (cdeCfg && typeof cdeCfg === 'object') {
      counts.cdeConfigs += 1;
      pushStmt(
        `INSERT OR REPLACE INTO cde_configs (
           project_id, enabled, server_url, auth_method, username_hint, repository_id,
           class_display_label, environment_name, root_folder, root_folder_guid,
           sync_frequency, allow_write_back, allow_template_creation, has_saved_credentials,
           credential_storage_mode, secret_name, status, wsg_version, last_sync_at,
           next_sync_at, last_tested_at, last_error, updated_by_uid, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          pid,
          cdeCfg.enabled ? 1 : 0,
          asPreserveString(cdeCfg.serverUrl),
          asPreserveString(cdeCfg.authMethod, 'basic'),
          asPreserveString(cdeCfg.usernameHint),
          asPreserveString(cdeCfg.repositoryId),
          asPreserveString(cdeCfg.classDisplayLabel, 'Document'),
          asPreserveString(cdeCfg.environmentName),
          asPreserveString(cdeCfg.rootFolder),
          asPreserveString(cdeCfg.rootFolderGuid),
          asPreserveString(cdeCfg.syncFrequency, 'manual'),
          cdeCfg.allowWriteBack ? 1 : 0,
          cdeCfg.allowTemplateCreation ? 1 : 0,
          0, // Credentials must be re-entered into encrypted Workers Secret vault if upgrading from GSM
          'none',
          asPreserveString(cdeCfg.secretName),
          cdeCfg.enabled ? 'configuration_required' : 'disconnected',
          asPreserveString(cdeCfg.wsgVersion),
          asPreserveString(cdeCfg.lastSyncAt),
          asPreserveString(cdeCfg.nextSyncAt),
          asPreserveString(cdeCfg.lastTestedAt),
          asPreserveString(cdeCfg.lastError),
          ownerUid,
          now,
          now,
        ]
      );
    }

    // ProjectWise Documents
    for (const d of (Array.isArray(proj.pwDocuments) ? proj.pwDocuments : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(d.id || d.documentGuid) || `pwd_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwDocuments += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_documents (
           id, project_id, document_guid, instance_id, document_number, document_name, file_name,
           description, revision, version, suitability_status, workflow_state, document_type,
           originator, discipline, environment, folder_guid, folder_location, created_by,
           created_date, modified_by, modified_date, file_size, file_availability,
           project_wise_link, attributes_json, last_synced_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(d.documentGuid, id),
          asPreserveString(d.instanceId),
          asPreserveString(d.documentNumber),
          asPreserveString(d.documentName),
          asPreserveString(d.fileName),
          asPreserveString(d.description),
          asPreserveString(d.revision),
          asPreserveString(d.version),
          asPreserveString(d.suitabilityStatus),
          asPreserveString(d.workflowState),
          asPreserveString(d.documentType),
          asPreserveString(d.originator),
          asPreserveString(d.discipline),
          asPreserveString(d.environment),
          asPreserveString(d.folderGuid),
          asPreserveString(d.folderLocation),
          asPreserveString(d.createdBy),
          asPreserveString(d.createdDate),
          asPreserveString(d.modifiedBy),
          asPreserveString(d.modifiedDate),
          Number(d.fileSize || 0),
          asPreserveString(d.fileAvailability, 'Missing'),
          asPreserveString(d.projectWiseLink),
          JSON.stringify(d.attributes && typeof d.attributes === 'object' ? d.attributes : {}),
          asPreserveString(d.lastSyncedAt, now),
          now,
        ]
      );
    }

    // ProjectWise Folders
    for (const f of (Array.isArray(proj.pwFolders) ? proj.pwFolders : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(f.id || f.folderGuid) || `pwf_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwFolders += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_folders (
           id, project_id, instance_id, folder_guid, folder_name, parent_guid, full_folder_path, environment, last_synced_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(f.instanceId),
          asPreserveString(f.folderGuid, id),
          asPreserveString(f.folderName),
          asPreserveString(f.parentGuid),
          asPreserveString(f.fullFolderPath),
          asPreserveString(f.environment),
          asPreserveString(f.lastSyncedAt, now),
          now,
        ]
      );
    }

    // ProjectWise Environments
    for (const e of (Array.isArray(proj.pwEnvironments) ? proj.pwEnvironments : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(e.id || e.environmentName) || `pwe_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwEnvironments += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_environments (
           id, project_id, environment_name, wsg_class_name, display_label, attributes_json, last_synced_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(e.environmentName),
          asPreserveString(e.wsgClassName),
          asPreserveString(e.displayLabel),
          JSON.stringify(Array.isArray(e.attributes) ? e.attributes : []),
          asPreserveString(e.lastSyncedAt, now),
          now,
        ]
      );
    }

    // ProjectWise Attribute Mappings
    for (const mp of (Array.isArray(proj.pwMappings) ? proj.pwMappings : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(mp.id) || `pwm_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwMappings += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_attribute_mappings (
           id, project_id, pw_attribute, pw_display_label, midp_field, direction, enabled, updated_by_uid, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(mp.pwAttribute),
          asPreserveString(mp.pwDisplayLabel),
          asPreserveString(mp.midpField),
          asPreserveString(mp.direction, 'pw_to_midp'),
          mp.enabled !== false ? 1 : 0,
          ownerUid,
          now,
          now,
        ]
      );
    }

    // ProjectWise Sync History
    for (const h of (Array.isArray(proj.pwSyncHistory) ? proj.pwSyncHistory : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(h.id) || `pwh_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwSyncHistory += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_sync_history (
           id, project_id, sync_scope, trigger_type, status, started_at, completed_at,
           documents_processed, folders_processed, environments_processed, retry_count, error_message, summary, actor_uid
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(h.syncScope, 'all'),
          asPreserveString(h.triggerType, 'manual'),
          asPreserveString(h.status, 'completed'),
          asPreserveString(h.startedAt, now),
          asPreserveString(h.completedAt),
          Number(h.documentsProcessed || 0),
          Number(h.foldersProcessed || 0),
          Number(h.environmentsProcessed || 0),
          Number(h.retryCount || 0),
          asPreserveString(h.errorMessage),
          asPreserveString(h.summary),
          ownerUid,
        ]
      );
    }

    // ProjectWise Placeholder Requests
    for (const ph of (Array.isArray(proj.pwPlaceholderRequests) ? proj.pwPlaceholderRequests : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(ph.id) || `pwp_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwPlaceholderRequests += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_placeholder_requests (
           id, project_id, request_type, deliverable_id, document_number, document_name,
           destination_folder_guid, destination_folder_path, template_folder_guid, template_document_guid,
           environment_name, status, resulting_guid, resulting_url, error_message, requested_by, actor_uid, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(ph.requestType, 'placeholder'),
          asPreserveString(ph.deliverableId),
          asPreserveString(ph.documentNumber),
          asPreserveString(ph.documentName),
          asPreserveString(ph.destinationFolderGuid),
          asPreserveString(ph.destinationFolderPath),
          asPreserveString(ph.templateFolderGuid),
          asPreserveString(ph.templateDocumentGuid),
          asPreserveString(ph.environmentName),
          asPreserveString(ph.status, 'completed'),
          asPreserveString(ph.resultingGuid),
          asPreserveString(ph.resultingUrl),
          asPreserveString(ph.errorMessage),
          asPreserveString(ph.requestedBy, 'Migration'),
          ownerUid,
          now,
          now,
        ]
      );
    }

    // ProjectWise Audit Logs
    for (const pa of (Array.isArray(proj.pwAuditLogs) ? proj.pwAuditLogs : []) as Array<Record<string, unknown>>) {
      const id = asPreserveString(pa.id) || `pwa_${crypto.randomBytes(6).toString('hex')}`;
      counts.pwAuditLogs += 1;
      pushStmt(
        `INSERT OR REPLACE INTO pw_audit_logs (
           id, project_id, timestamp, user_name, user_role, event_type, target, status, error_message, summary, actor_uid
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          pid,
          asPreserveString(pa.timestamp, now),
          asPreserveString(pa.user, 'System'),
          asPreserveString(pa.userRole, 'Administrator'),
          asPreserveString(pa.eventType, 'sync_completed'),
          asPreserveString(pa.target),
          asPreserveString(pa.status, 'success'),
          asPreserveString(pa.errorMessage),
          asPreserveString(pa.summary),
          ownerUid,
        ]
      );
    }
  }

  const checksumSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify({ counts, orgId, projects: (snapshot.projects || []).map((p) => p.id) }))
    .digest('hex');

  const summaryPayload = {
    counts,
    checksumSha256,
    nonDestructiveSourceRead: true,
    dryRun: Boolean(options.dryRun),
  };

  pushStmt(
    `INSERT OR REPLACE INTO migration_runs (id, source_system, status, summary_json, started_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      runId,
      options.sourceSystem || 'firebase',
      options.dryRun ? 'dry_run_completed' : 'completed',
      JSON.stringify(summaryPayload),
      now,
      new Date().toISOString(),
    ]
  );

  if (options.db && !options.dryRun && dbStatements.length > 0) {
    for (let i = 0; i < dbStatements.length; i += 75) {
      await options.db.batch(dbStatements.slice(i, i + 75));
    }
  }

  if (options.emitSqlPath) {
    await fs.mkdir(path.dirname(path.resolve(options.emitSqlPath)), { recursive: true });
    await fs.writeFile(path.resolve(options.emitSqlPath), `${sqlLines.join('\n')}\n`, 'utf8');
  }

  return {
    runId,
    sourceSystem: options.sourceSystem || 'firebase',
    dryRun: Boolean(options.dryRun),
    counts,
    checksumSha256,
    sqlStatementsCount: sqlLines.length,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputPath = typeof args.input === 'string' ? args.input : undefined;
  const sqlitePath = typeof args.sqlite === 'string' ? args.sqlite : undefined;
  const r2Dir =
    typeof args['r2-dir'] === 'string'
      ? args['r2-dir']
      : sqlitePath
      ? path.join(path.dirname(path.resolve(sqlitePath)), 'r2-information-management-files')
      : undefined;
  const emitSqlPath = typeof args['emit-sql'] === 'string' ? args['emit-sql'] : undefined;
  const firebaseProjectId = typeof args.project === 'string' ? args.project : undefined;
  const dryRun = Boolean(args['dry-run']);

  let snapshot: FirebaseMigrationSnapshot;
  let gcsBucket: { file: (p: string) => { download: () => Promise<[Buffer]> } } | undefined;

  if (inputPath) {
    const raw = await fs.readFile(path.resolve(inputPath), 'utf8');
    snapshot = JSON.parse(raw) as FirebaseMigrationSnapshot;
  } else {
    const live = await loadSnapshotFromFirebaseAdmin(firebaseProjectId);
    snapshot = live.snapshot;
    gcsBucket = live.gcsBucket;
  }

  let db: D1Database | undefined;
  let bucket: R2Bucket | undefined;
  if (sqlitePath && !dryRun) {
    const migrationSql = fsSync.readFileSync(
      path.resolve(process.cwd(), 'migrations', '0001_initial_schema.sql'),
      'utf8'
    );
    db = createNodeD1Database(path.resolve(sqlitePath), migrationSql);
  }
  if (r2Dir && !dryRun) {
    bucket = createNodeR2Bucket(path.resolve(r2Dir));
  }

  const summary = await migrateSnapshotData(
    snapshot,
    {
      db,
      bucket,
      emitSqlPath,
      dryRun,
      sourceSystem: inputPath ? 'firebase-export-json' : 'firebase-admin-readonly',
    },
    gcsBucket
  );

  console.log(JSON.stringify({ ok: true, ...summary }, null, 2));
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith('migrate-firebase-to-cloudflare.ts');

if (isDirectEntry) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
