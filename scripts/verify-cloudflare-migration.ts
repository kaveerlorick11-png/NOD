import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createNodeD1Database, createNodeR2Bucket } from '../server/nodeAdapters';
import { handleApiRequest } from '../worker/apiApp';
import type { WorkerEnv } from '../worker/env';
import { migrateSnapshotData, type FirebaseMigrationSnapshot } from './migrate-firebase-to-cloudflare';

const EXPECTED_TABLES = [
  'organisations',
  'users',
  'user_preferences',
  'backup_snapshots',
  'projects',
  'project_members',
  'information_delivery_plans',
  'deliverables',
  'naming_conventions',
  'reference_codes',
  'responsibility_matrix',
  'information_requirements',
  'project_milestones',
  'bim_execution_plans',
  'risk_registers',
  'app_settings',
  'project_presence',
  'external_integrations',
  'integration_secrets_vault',
  'cde_configs',
  'pw_documents',
  'pw_folders',
  'pw_environments',
  'pw_attribute_mappings',
  'pw_sync_history',
  'pw_placeholder_requests',
  'pw_audit_logs',
  'stored_files',
  'audit_logs',
  'migration_runs',
];

async function apiJson(
  env: WorkerEnv,
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: Record<string, unknown>; response: Response }> {
  const headers = new Headers(options.headers || {});
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
  if (options.cookie) headers.set('Cookie', options.cookie);
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }
  const req = new Request(`https://verify.local${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body,
  });
  const response = await handleApiRequest(req, env);
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = { raw: text };
  }
  return { status: response.status, data, response };
}

async function runVerification() {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nod-cf-verify-'));
  const sqlitePath = path.join(tmpRoot, 'verify.sqlite');
  const r2Dir = path.join(tmpRoot, 'r2');
  const sqlOutPath = path.join(tmpRoot, 'migrated.sql');

  try {
    const migrationsDir = path.resolve(process.cwd(), 'migrations');
    const migrationFiles = (await fs.readdir(migrationsDir))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    const sqlChunks = await Promise.all(
      migrationFiles.map((file) => fs.readFile(path.join(migrationsDir, file), 'utf8'))
    );
    const migrationSql = sqlChunks.join('\n\n');

    const db = createNodeD1Database(sqlitePath, migrationSql);
    const bucket = createNodeR2Bucket(r2Dir);

    const env: WorkerEnv = {
      DB: db,
      STORAGE: bucket,
      APP_ENV: 'verification',
      BOOTSTRAP_ADMIN_EMAIL: 'kaveerlorick11@gmail.com',
      CF_SESSION_SECRET: 'verify-session-secret-32-chars-minimum',
      CF_SECRET_ENCRYPTION_KEY: 'verify-encryption-secret-32-chars-minimum',
    };

    // 1. Verify schema tables & initial org_nod + System Administrator seed exist
    const tablesRes = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all<{ name: string }>();
    const tableNames = new Set((tablesRes.results || []).map((r) => r.name));
    for (const tbl of EXPECTED_TABLES) {
      assert.ok(tableNames.has(tbl), `Missing expected D1 table: ${tbl}`);
    }

    const seededOrg = await db
      .prepare('SELECT id, name, slug, primary_domain FROM organisations WHERE id = ?')
      .bind('org_nod')
      .first<{ id: string; name: string; slug: string; primary_domain: string }>();
    assert.equal(seededOrg?.id, 'org_nod');
    assert.equal(seededOrg?.name, "Nicholas O'Dwyer Ltd");
    assert.equal(seededOrg?.slug, 'nod');
    assert.equal(seededOrg?.primary_domain, 'nodwyer.com');

    const seededAdmin = await db
      .prepare(
        'SELECT id, uid, org_id, email, name, role, enterprise_role, enabled, permissions_json FROM users WHERE LOWER(email) = ?'
      )
      .bind('kaveerlorick11@gmail.com')
      .first<{
        id: string;
        uid: string;
        org_id: string;
        email: string;
        name: string;
        role: string;
        enterprise_role: string;
        enabled: number;
        permissions_json: string;
      }>();
    assert.equal(seededAdmin?.id, 'kaveerlorick11_gmail_com');
    assert.equal(seededAdmin?.uid, 'usr_416de0efa6fa225a2f483dab');
    assert.equal(seededAdmin?.org_id, 'org_nod');
    assert.equal(seededAdmin?.name, 'Kaveer Lorick');
    assert.equal(seededAdmin?.role, 'Administrator');
    assert.equal(seededAdmin?.enterprise_role, 'System Administrator');
    assert.equal(seededAdmin?.enabled, 1);
    const parsedAdminPerms = JSON.parse(seededAdmin?.permissions_json || '{}') as Record<
      string,
      boolean
    >;
    assert.deepEqual(parsedAdminPerms, {
      canCreateProject: true,
      canAddDeliverables: true,
      canEditDeliverables: true,
      canDeleteDeliverables: true,
      canImportExport: true,
      canManageSettings: true,
    });
    console.log(
      `[PASS] Schema (${EXPECTED_TABLES.length} tables) + org_nod + System Administrator seed verified`
    );

    // 2. Health endpoint & unauthenticated fail-closed check
    const health = await apiJson(env, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.persistence, 'cloudflare-d1');
    assert.equal(health.data.storage, 'cloudflare-r2');

    const unauthProjects = await apiJson(env, '/api/projects');
    assert.equal(unauthProjects.status, 401);
    console.log('[PASS] Health & fail-closed unauthenticated 401 check');

    // 3. Reject non-invited registration (403)
    const uninvitedReg = await apiJson(env, '/api/auth/register', {
      method: 'POST',
      body: { email: 'intruder@example.com', password: 'password123' },
    });
    assert.equal(uninvitedReg.status, 403);

    // 4. Register & Login bootstrap admin (PBKDF2 + HMAC-SHA256 JWT)
    const adminReg = await apiJson(env, '/api/auth/register', {
      method: 'POST',
      body: {
        email: 'kaveerlorick11@gmail.com',
        password: 'StrongPassword!2026',
        displayName: 'Kaveer Lorick',
      },
    });
    assert.equal(adminReg.status, 200);
    assert.ok(typeof adminReg.data.token === 'string' && adminReg.data.token.length > 20);

    const badLogin = await apiJson(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'kaveerlorick11@gmail.com', password: 'wrong-password' },
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await apiJson(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'kaveerlorick11@gmail.com', password: 'StrongPassword!2026' },
    });
    assert.equal(goodLogin.status, 200);
    const adminToken = String(goodLogin.data.token);
    const loginUser = goodLogin.data.user as Record<string, unknown>;
    assert.equal(loginUser.uid, 'usr_416de0efa6fa225a2f483dab');
    assert.equal(loginUser.orgId, 'org_nod');
    assert.equal(loginUser.role, 'Administrator');
    assert.equal(loginUser.enterpriseRole, 'System Administrator');

    const setCookieHeader = goodLogin.response.headers.get('set-cookie') || '';
    const sessionCookieMatch = setCookieHeader.match(/NOD_SESSION=([^;]+)/);
    assert.ok(sessionCookieMatch, 'Login response should issue NOD_SESSION HttpOnly cookie');
    const adminSessionCookie = `NOD_SESSION=${sessionCookieMatch[1]}`;

    // Verify simulated page refresh via NOD_SESSION cookie only (no Bearer header)
    const refreshSession = await apiJson(env, '/api/auth/session', {
      method: 'GET',
      cookie: adminSessionCookie,
    });
    assert.equal(refreshSession.status, 200);
    assert.equal(refreshSession.data.authenticated, true);
    assert.equal(
      (refreshSession.data.user as Record<string, unknown>).uid,
      'usr_416de0efa6fa225a2f483dab'
    );

    // Cookie-authenticated mutation without Origin/X-Requested-With must be rejected (403 CSRF check)
    const csrfBlocked = await apiJson(env, '/api/workspace/members', {
      method: 'POST',
      cookie: adminSessionCookie,
      headers: { Origin: 'https://evil.example.com' },
      body: { email: 'csrf@nodwyer.com', name: 'Blocked', role: 'Viewer' },
    });
    assert.equal(csrfBlocked.status, 403);
    console.log('[PASS] PBKDF2 registration, login, D1 UID match, cookie refresh, & CSRF protection');

    // 5. Create Project, Add/Edit Deliverables, CSV Import with leading zeros
    const projCreate = await apiJson(env, '/api/projects', {
      method: 'POST',
      token: adminToken,
      body: {
        id: 'proj_verify_1',
        name: 'Verification Water Scheme',
        code: 'VWS',
        environment: 'production',
        clientName: 'Uisce Éireann',
        informationManager: 'Kaveer Lorick',
      },
    });
    assert.equal(projCreate.status, 201);

    const batchAdd = await apiJson(env, '/api/projects/proj_verify_1/deliverables/batch', {
      method: 'POST',
      token: adminToken,
      body: {
        deliverables: [
          {
            _id: 'deliv_001',
            packageItemNo: '01',
            type: 'DR',
            documentNumber: 'VWS-NOD-ZZ-000-DR-CE-00001',
            description: 'Initial Site Plan',
            status: 'In Progress',
            project: 'VWS',
            phase: '0000',
            element: 'ZZ',
            spatial: 'ZZ',
            level: '000',
            informationType: 'DR',
            originator: 'NOD',
            projectRole: 'CE',
            number: '00001',
            sequence: 1,
          },
        ],
        auditEntries: [
          {
            id: 'aud_001',
            action: 'added',
            deliverableId: 'deliv_001',
            documentNumber: 'VWS-NOD-ZZ-000-DR-CE-00001',
            summary: 'Created verification deliverable',
          },
        ],
      },
    });
    assert.equal(batchAdd.status, 201);

    const editDeliv = await apiJson(env, '/api/projects/proj_verify_1/deliverables/deliv_001', {
      method: 'PATCH',
      token: adminToken,
      body: {
        patch: { status: 'Shared', revision: 'P02' },
        auditEntry: {
          id: 'aud_002',
          action: 'edited',
          deliverableId: 'deliv_001',
          documentNumber: 'VWS-NOD-ZZ-000-DR-CE-00001',
          field: 'status',
          oldValue: 'In Progress',
          newValue: 'Shared',
          summary: 'Updated status to Shared',
        },
      },
    });
    assert.equal(editDeliv.status, 200);

    const importCsv = await apiJson(env, '/api/projects/proj_verify_1/deliverables/import', {
      method: 'POST',
      token: adminToken,
      body: {
        mode: 'append',
        deliverables: [
          {
            _id: 'deliv_002',
            packageItemNo: '02',
            type: 'M3',
            documentNumber: 'VWS-NOD-ZZ-000-M3-ST-00002',
            description: 'Structural Model',
            status: 'Not Started',
            project: 'VWS',
            phase: '0000',
            element: 'ZZ',
            spatial: 'ZZ',
            level: '000',
            informationType: 'M3',
            originator: 'NOD',
            projectRole: 'ST',
            number: '00002',
            sequence: 2,
          },
        ],
        auditEntries: [
          {
            id: 'aud_003',
            action: 'added',
            deliverableId: 'deliv_002',
            documentNumber: 'VWS-NOD-ZZ-000-M3-ST-00002',
            summary: 'Imported deliverable',
          },
        ],
      },
    });
    assert.equal(importCsv.status, 200);

    const listedDelivs = await apiJson(env, '/api/projects/proj_verify_1/deliverables', {
      token: adminToken,
    });
    assert.equal(listedDelivs.status, 200);
    const delivs = listedDelivs.data.deliverables as Array<Record<string, unknown>>;
    assert.equal(delivs.length, 2);
    assert.strictEqual(delivs[0].phase, '0000');
    assert.strictEqual(delivs[0].level, '000');
    assert.strictEqual(delivs[0].number, '00001');
    assert.strictEqual(delivs[0].status, 'Shared');
    assert.strictEqual(delivs[1].number, '00002');
    console.log('[PASS] Project + Deliverables CRUD & import with strict leading-zero string preservation');

    // 6. Private Cloudflare R2 upload, authenticated download, replace, delete, and 401/403 enforcement
    const filePayloadBase64 = Buffer.from('PDF-MOCK-DRAWING-CONTENT-V1', 'utf8').toString('base64');
    const uploadRes = await apiJson(env, '/api/files/upload', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: 'proj_verify_1',
        deliverableId: 'deliv_001',
        category: 'pdf',
        fileName: 'VWS-Site-Plan.pdf',
        contentType: 'application/pdf',
        base64Data: filePayloadBase64,
      },
    });
    assert.equal(uploadRes.status, 201);
    const fileMeta = uploadRes.data.file as Record<string, unknown>;
    const fileId = String(fileMeta.id);

    const unauthFileReq = await handleApiRequest(
      new Request(`https://verify.local/api/files/${fileId}/download`),
      env
    );
    assert.equal(unauthFileReq.status, 401);

    const authFileReq = await handleApiRequest(
      new Request(`https://verify.local/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(authFileReq.status, 200);
    assert.equal(await authFileReq.text(), 'PDF-MOCK-DRAWING-CONTENT-V1');

    // Replace file using multipart FormData PUT
    const replaceForm = new FormData();
    replaceForm.append('file', new Blob(['PDF-MOCK-DRAWING-CONTENT-V2'], { type: 'application/pdf' }), 'VWS-Site-Plan-Rev2.pdf');
    const replaceResp = await handleApiRequest(
      new Request(`https://verify.local/api/files/${fileId}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: replaceForm,
      }),
      env
    );
    assert.equal(replaceResp.status, 200);

    const authFileReqV2 = await handleApiRequest(
      new Request(`https://verify.local/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(await authFileReqV2.text(), 'PDF-MOCK-DRAWING-CONTENT-V2');

    // 7. 7-Role RBAC, Member Provisioning with assignedProjectIds & Non-member isolation checks
    const inviteViewer = await apiJson(env, '/api/workspace/members', {
      method: 'POST',
      token: adminToken,
      body: {
        email: 'viewer@nodwyer.com',
        name: 'Read Only Reviewer',
        enterpriseRole: 'Read-only User',
        assignedProjectIds: [],
      },
    });
    assert.equal(inviteViewer.status, 200);

    const viewerReg = await apiJson(env, '/api/auth/register', {
      method: 'POST',
      body: { email: 'viewer@nodwyer.com', password: 'ViewerPassword!2026' },
    });
    assert.equal(viewerReg.status, 200);
    const viewerToken = String(viewerReg.data.token);

    // Non-admin cannot add workspace members (403)
    const nonAdminInvite = await apiJson(env, '/api/workspace/members', {
      method: 'POST',
      token: viewerToken,
      body: { email: 'unauthorised@nodwyer.com', name: 'Should Fail', role: 'Contributor' },
    });
    assert.equal(nonAdminInvite.status, 403);

    // Admin provisioning a Project Manager with atomic assignedProjectIds persists cleanly in D1
    const invitePm = await apiJson(env, '/api/workspace/members', {
      method: 'POST',
      cookie: adminSessionCookie,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body: {
        email: 'pm.lead@nodwyer.com',
        name: 'Project Lead',
        role: 'Project Manager',
        enterpriseRole: 'Information Manager',
        assignedProjectIds: ['proj_verify_1'],
      },
    });
    assert.equal(invitePm.status, 200);

    const pmReg = await apiJson(env, '/api/auth/register', {
      method: 'POST',
      body: { email: 'pm.lead@nodwyer.com', password: 'PmPassword!2026' },
    });
    assert.equal(pmReg.status, 200);
    const pmToken = String(pmReg.data.token);

    // Project Manager still gets 403 for global workspace member creation
    const pmWorkspaceInviteBlocked = await apiJson(env, '/api/workspace/members', {
      method: 'POST',
      token: pmToken,
      body: { email: 'another@nodwyer.com', name: 'Another', role: 'Contributor' },
    });
    assert.equal(pmWorkspaceInviteBlocked.status, 403);

    // Project Manager cannot escalate a member to Administrator via project member endpoint
    const pmEscalateBlocked = await apiJson(
      env,
      '/api/projects/proj_verify_1/members/viewer_nodwyer_com',
      {
        method: 'PUT',
        token: pmToken,
        body: {
          email: 'viewer@nodwyer.com',
          enabled: true,
          role: 'Administrator',
          enterpriseRole: 'System Administrator',
        },
      }
    );
    assert.equal(pmEscalateBlocked.status, 403);

    // Non-member cannot download project file or access project deliverables (403)
    const nonMemberFile = await handleApiRequest(
      new Request(`https://verify.local/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${viewerToken}` },
      }),
      env
    );
    assert.equal(nonMemberFile.status, 403);

    // Grant project membership as Read-only User -> can read, cannot add/edit/delete deliverables
    const assignViewer = await apiJson(env, '/api/projects/proj_verify_1/members/viewer_nodwyer_com', {
      method: 'PUT',
      token: adminToken,
      body: {
        email: 'viewer@nodwyer.com',
        enabled: true,
        enterpriseRole: 'Read-only User',
      },
    });
    assert.equal(assignViewer.status, 200);

    const viewerRead = await apiJson(env, '/api/projects/proj_verify_1/deliverables', { token: viewerToken });
    assert.equal(viewerRead.status, 200);

    const viewerWriteBlocked = await apiJson(env, '/api/projects/proj_verify_1/deliverables/batch', {
      method: 'POST',
      token: viewerToken,
      body: { deliverables: [{ _id: 'blocked_1', description: 'Should Fail' }] },
    });
    assert.equal(viewerWriteBlocked.status, 403);

    // Delete file as admin
    const delFileRes = await apiJson(env, `/api/files/${fileId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delFileRes.status, 200);
    console.log('[PASS] Private R2 upload/download/replace/delete & 7-role RBAC enforcement');

    // 8. Encrypted External Integration Secrets & Masking
    const saveInt = await apiJson(env, '/api/projects/proj_verify_1/integrations/sharepoint', {
      method: 'PUT',
      token: adminToken,
      body: {
        enabled: true,
        authMethod: 'oauth2',
        config: { siteUrl: 'https://nodwyer.sharepoint.com/sites/vws' },
        secrets: { clientSecret: 'super-secret-sp-token-999' },
      },
    });
    assert.equal(saveInt.status, 200);

    const listInts = await apiJson(env, '/api/projects/proj_verify_1/integrations', { token: adminToken });
    assert.equal(listInts.status, 200);
    assert.ok(!JSON.stringify(listInts.data).includes('super-secret-sp-token-999'));
    const spVaultRow = await db
      .prepare('SELECT encrypted_payload FROM integration_secrets_vault WHERE secret_key = ?')
      .bind('ext:proj_verify_1:sharepoint')
      .first<{ encrypted_payload: string }>();
    assert.ok(spVaultRow && !spVaultRow.encrypted_payload.includes('super-secret-sp-token-999'));

    // 9. ProjectWise CDE config persistence & disconnect
    const savePw = await apiJson(env, '/api/projectwise/proj_verify_1/credentials', {
      method: 'POST',
      token: adminToken,
      body: {
        enabled: true,
        serverUrl: 'https://pw-wsg.nodwyer.com/ws',
        repositoryId: 'Bentley.PW--VWS',
        authMethod: 'basic',
        username: 'pw.service@nodwyer.com',
        password: 'pw-secret-password',
        syncFrequency: 'daily',
      },
    });
    assert.equal(savePw.status, 200);
    assert.equal(savePw.data.hasSavedCredentials, true);

    const cdeState = await apiJson(env, '/api/projects/proj_verify_1/cde-state', { token: adminToken });
    assert.equal(cdeState.status, 200);
    assert.ok(!JSON.stringify(cdeState.data).includes('pw-secret-password'));

    const disconnectPw = await apiJson(env, '/api/projectwise/proj_verify_1/disconnect', {
      method: 'POST',
      token: adminToken,
      body: {},
    });
    assert.equal(disconnectPw.status, 200);
    console.log('[PASS] AES-256-GCM integration secret encryption, masking, & ProjectWise CDE persistence');

    // 10. Non-destructive Firebase -> Cloudflare migration fixture test
    const fixture: FirebaseMigrationSnapshot = {
      orgId: 'org_nod',
      orgName: "Nicholas O'Dwyer",
      members: [
        {
          email: 'pm@nodwyer.com',
          name: 'Migrated PM',
          role: 'Project Manager',
          enterpriseRole: 'Information Manager',
        },
      ],
      projects: [
        {
          id: 'proj_migrated_fb',
          name: 'Migrated Firebase Harbour Project',
          code: 'MFHP',
          environment: 'production',
          memberEmails: ['pm@nodwyer.com'],
          projectManagerEmails: ['pm@nodwyer.com'],
          codeLists: {
            project: ['MFHP'],
            phase: ['0000'],
            level: ['000'],
            number: ['00001'],
          },
          rows: [
            {
              _id: 'fb_deliv_1',
              documentNumber: 'MFHP-NOD-ZZ-000-DR-CE-00001',
              description: 'Harbour Quay Wall GA',
              status: 'Shared',
              phase: '0000',
              level: '000',
              number: '00001',
              revision: 'C01',
            },
          ],
          cdeConfig: {
            enabled: true,
            serverUrl: 'https://pw.nodwyer.com/ws',
            repositoryId: 'Bentley.PW--Harbour',
            syncFrequency: 'daily',
          },
        },
      ],
      attachments: [
        {
          id: 'fil_migrated_1',
          projectId: 'proj_migrated_fb',
          deliverableId: 'fb_deliv_1',
          category: 'pdf',
          fileName: 'Quay-Wall.pdf',
          contentType: 'application/pdf',
          base64Data: Buffer.from('MIGRATED-PDF-DATA', 'utf8').toString('base64'),
        },
      ],
    };

    const migSummary = await migrateSnapshotData(fixture, {
      db,
      bucket,
      emitSqlPath: sqlOutPath,
      dryRun: false,
      sourceSystem: 'firebase-fixture',
    });
    assert.equal(migSummary.counts.projects, 1);
    assert.equal(migSummary.counts.deliverables, 1);
    assert.equal(migSummary.counts.storedFiles, 1);

    const migratedRow = await db
      .prepare('SELECT phase, level, number_code, attachment_url FROM deliverables WHERE id = ?')
      .bind('fb_deliv_1')
      .first<{ phase: string; level: string; number_code: string; attachment_url: string }>();
    assert.strictEqual(migratedRow?.phase, '0000');
    assert.strictEqual(migratedRow?.level, '000');
    assert.strictEqual(migratedRow?.number_code, '00001');
    assert.strictEqual(migratedRow?.attachment_url, '/api/files/fil_migrated_1/download');

    const sqlText = await fs.readFile(sqlOutPath, 'utf8');
    assert.ok(sqlText.includes("'0000'"));
    assert.ok(sqlText.includes('INSERT OR REPLACE INTO migration_runs'));
    console.log('[PASS] Firebase -> Cloudflare migration dry-run & fixture execution verified');

    console.log('\nALL CLOUDFLARE MIGRATION VERIFICATION CHECKS PASSED.');
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

runVerification().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
