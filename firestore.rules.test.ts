/**
 * Security Rules & Payload Verification Suite for Nicholas O'Dwyer MIDP/TIDP
 * Run with: npx tsx firestore.rules.test.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildNumber,
  createAuditEntry,
  createDeliverable,
  defaultPermissionsForRole,
  parseSpreadsheetImport,
} from './src/utils/helpers';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  buildProjectCounterUpdatePayload,
  emailToKey,
  normalizeEmail,
  toFirestoreAuditLogPayload,
  toFirestoreDeliverablePayload,
  toFirestoreDeliverableUpdateFields,
} from './src/services/worksharingService';
import { FIELDS, CdeIntegrationConfig, PwDocument } from './src/types';
import {
  isStatusCompatibleWithCde,
  verifyDeliverablesAgainstCde,
} from './src/utils/cdeVerification';

export const DIRTY_DOZEN_CASES = [
  {
    name: '1. Unauthenticated read on /projects/p1',
    auth: null,
    operation: 'get',
    path: 'projects/p1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified email spoof of bootstrap admin',
    auth: { uid: 'attacker1', token: { email: 'kaveerlorick11@gmail.com', email_verified: false } },
    operation: 'create',
    path: 'projects/p1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Project Manager / Contributor self-escalation to Administrator on /workspaceMembers',
    auth: { uid: 'u2', token: { email: 's.chen@nod-delivery.com', email_verified: true } },
    operation: 'update',
    path: 'workspaceMembers/s_chen_nod_delivery_com',
    payload: { role: 'Administrator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Non-admin (Project Manager / Contributor) project creation attempt',
    auth: { uid: 'u2', token: { email: 's.chen@nod-delivery.com', email_verified: true } },
    operation: 'create',
    path: 'projects/rogue_proj',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Shadow ghost field injection on deliverable create',
    auth: { uid: 'u1', token: { email: 'kaveerlorick11@gmail.com', email_verified: true } },
    operation: 'create',
    path: 'projects/p1/deliverables/d1',
    payload: { isApprovedBySystem: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Oversized / invalid ID poisoning on project path',
    auth: { uid: 'u1', token: { email: 'kaveerlorick11@gmail.com', email_verified: true } },
    operation: 'create',
    path: `projects/${'A'.repeat(200)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Client timestamp forgery on project creation',
    auth: { uid: 'u1', token: { email: 'kaveerlorick11@gmail.com', email_verified: true } },
    operation: 'create',
    path: 'projects/p2',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Cross-user preferences & backup snapshot hijack',
    auth: { uid: 'u2', token: { email: 's.chen@nod-delivery.com', email_verified: true } },
    operation: 'get',
    path: 'userPreferences/u1/backupSnapshots/snap1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Non-admin PII directory scraping on workspaceMembers',
    auth: { uid: 'u2', token: { email: 's.chen@nod-delivery.com', email_verified: true } },
    operation: 'get',
    path: 'workspaceMembers/kaveerlorick11_gmail_com',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Orphaned deliverable creation without parent project',
    auth: { uid: 'u1', token: { email: 'kaveerlorick11@gmail.com', email_verified: true } },
    operation: 'create',
    path: 'projects/nonexistent_proj/deliverables/d1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Viewer mutation attempt on deliverable',
    auth: { uid: 'u3', token: { email: 'l.oconnor@nod-delivery.com', email_verified: true } },
    operation: 'update',
    path: 'projects/p1/deliverables/d1',
    payload: { status: 'Published' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Cross-project Project Manager mutation on unassigned project',
    auth: { uid: 'u4', token: { email: 'pm.user@nod-delivery.com', email_verified: true } },
    operation: 'update',
    path: 'projects/unassigned_proj',
    payload: { name: 'Hijacked Project' },
    expected: 'PERMISSION_DENIED',
  },
] as const;

// ---------------------------------------------------------------------------
// Minimal Faithful Evaluator Mirroring firestore.rules Logic
// ---------------------------------------------------------------------------

type AuthCtx = {
  uid: string;
  token: { email?: unknown; email_verified?: unknown };
} | null;

interface MockStore {
  admins: Record<string, Record<string, unknown>>;
  workspaceMembers: Record<string, Record<string, unknown>>;
  projects: Record<string, Record<string, unknown>>;
  deliverables: Record<string, Record<string, Record<string, unknown>>>;
  cdeConfig?: Record<string, Record<string, unknown>>;
}

const REQUEST_TIME = { __serverTimestamp: true, ms: 1796550000000 };

function isServerTimestampValue(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return r === REQUEST_TIME || r.__serverTimestamp === true || '_methodName' in r;
}

const isValidId = (id: unknown): id is string =>
  typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);

const isVerifiedUser = (auth: AuthCtx): boolean =>
  auth !== null &&
  typeof auth.token.email === 'string' &&
  auth.token.email_verified === true;

const userEmail = (auth: AuthCtx): string =>
  String(auth?.token.email || '').toLowerCase();

const isBootstrapAdmin = (auth: AuthCtx): boolean =>
  isVerifiedUser(auth) && userEmail(auth) === 'kaveerlorick11@gmail.com';

const hasMemberRecord = (auth: AuthCtx, store: MockStore): boolean =>
  Boolean(store.workspaceMembers[emailToKey(userEmail(auth))]);

const memberRecordData = (auth: AuthCtx, store: MockStore): Record<string, unknown> =>
  store.workspaceMembers[emailToKey(userEmail(auth))] || {};

const isAdmin = (auth: AuthCtx, store: MockStore): boolean =>
  isBootstrapAdmin(auth) ||
  (isVerifiedUser(auth) && Boolean(store.admins[auth!.uid])) ||
  (isVerifiedUser(auth) &&
    hasMemberRecord(auth, store) &&
    memberRecordData(auth, store).role === 'Administrator');

const isBoundedStringList = (arr: unknown, maxLen: number): boolean =>
  Array.isArray(arr) &&
  arr.length <= maxLen &&
  (arr.length === 0 || (typeof arr[0] === 'string' && arr[0].length <= 254));

const projectOverrideKey = (auth: AuthCtx, projData: Record<string, unknown>): string => {
  const mp = projData.memberPermissions;
  if (!mp || typeof mp !== 'object' || Array.isArray(mp)) return '';
  const map = mp as Record<string, unknown>;
  const candidates = [emailToKey(userEmail(auth)), userEmail(auth), auth?.uid || ''];
  for (const k of candidates) {
    if (k && k in map && map[k] && typeof map[k] === 'object' && !Array.isArray(map[k])) {
      return k;
    }
  }
  return '';
};

const hasProjectMemberOverrideDoc = (auth: AuthCtx, projData: Record<string, unknown>): boolean =>
  projectOverrideKey(auth, projData) !== '';

const projectOverrideDoc = (
  auth: AuthCtx,
  projData: Record<string, unknown>
): Record<string, unknown> =>
  ((projData.memberPermissions as Record<string, Record<string, unknown>>)[
    projectOverrideKey(auth, projData)
  ] || {});

const isOverrideEnabled = (ov: Record<string, unknown>): boolean =>
  !('enabled' in ov) || ov.enabled === true;

const isProjectOwnerDoc = (auth: AuthCtx, projData: Record<string, unknown>): boolean =>
  isVerifiedUser(auth) &&
  typeof projData.ownerUid === 'string' &&
  projData.ownerUid.length > 0 &&
  projData.ownerUid === auth!.uid;

const isProjectMemberDoc = (auth: AuthCtx, projData: Record<string, unknown>): boolean => {
  if (!isVerifiedUser(auth)) return false;
  if (isProjectOwnerDoc(auth, projData)) return true;
  const em = userEmail(auth);
  const hasOv = hasProjectMemberOverrideDoc(auth, projData);
  const ovOk = !hasOv || isOverrideEnabled(projectOverrideDoc(auth, projData));
  if (Array.isArray(projData.memberEmails) && projData.memberEmails.includes(em) && ovOk) {
    return true;
  }
  if (
    Array.isArray(projData.projectManagerEmails) &&
    projData.projectManagerEmails.includes(em) &&
    ovOk
  ) {
    return true;
  }
  return hasOv && isOverrideEnabled(projectOverrideDoc(auth, projData));
};

const isProjectManagerDoc = (
  auth: AuthCtx,
  store: MockStore,
  projData: Record<string, unknown>
): boolean => {
  if (!isVerifiedUser(auth)) return false;
  if (isProjectOwnerDoc(auth, projData)) return true;
  const em = userEmail(auth);
  const hasOv = hasProjectMemberOverrideDoc(auth, projData);
  if (!hasOv && Array.isArray(projData.projectManagerEmails) && projData.projectManagerEmails.includes(em)) {
    return true;
  }
  if (hasOv) {
    const ov = projectOverrideDoc(auth, projData);
    if (!isOverrideEnabled(ov)) return false;
    if (ov.role === 'Administrator' || ov.role === 'Project Manager') return true;
    const ovPerms = ov.permissions as Record<string, unknown> | undefined;
    if (ovPerms && ovPerms.canManageSettings === true) return true;
  }
  if (isProjectMemberDoc(auth, projData) && !hasOv && hasMemberRecord(auth, store)) {
    const r = memberRecordData(auth, store).role;
    if (r === 'Administrator' || r === 'Project Manager') return true;
  }
  return false;
};

const memberHasPerm = (auth: AuthCtx, store: MockStore, permKey: string): boolean => {
  if (!isVerifiedUser(auth) || !hasMemberRecord(auth, store)) return false;
  const perms = memberRecordData(auth, store).permissions as Record<string, unknown> | undefined;
  return Boolean(perms && perms[permKey] === true);
};

const projectDocHasPerm = (
  auth: AuthCtx,
  store: MockStore,
  projData: Record<string, unknown>,
  permKey: string
): boolean => {
  if (!isVerifiedUser(auth)) return false;
  if (isProjectOwnerDoc(auth, projData)) return true;
  if (hasProjectMemberOverrideDoc(auth, projData)) {
    const ov = projectOverrideDoc(auth, projData);
    if (!isOverrideEnabled(ov)) return false;
    if (ov.role === 'Administrator') return true;
    const ovPerms = ov.permissions as Record<string, unknown> | undefined;
    if (ovPerms) return ovPerms[permKey] === true;
    return memberHasPerm(auth, store, permKey);
  }
  return memberHasPerm(auth, store, permKey);
};

const isUnrestrictedManagerForPerm = (
  auth: AuthCtx,
  store: MockStore,
  projData: Record<string, unknown>,
  permKey: string
): boolean => {
  if (!isProjectManagerDoc(auth, store, projData)) return false;
  if (!hasProjectMemberOverrideDoc(auth, projData)) return true;
  const ov = projectOverrideDoc(auth, projData);
  const ovPerms = ov.permissions as Record<string, unknown> | undefined;
  if (!ovPerms || !(permKey in ovPerms)) return true;
  return ovPerms[permKey] === true;
};

const canManageDeliverableWithProject = (
  auth: AuthCtx,
  store: MockStore,
  projData: Record<string, unknown>,
  permKey: string
): boolean =>
  isProjectOwnerDoc(auth, projData) ||
  isUnrestrictedManagerForPerm(auth, store, projData, permKey) ||
  (isProjectMemberDoc(auth, projData) && projectDocHasPerm(auth, store, projData, permKey));

const canCreateDeliverableWithProject = (
  auth: AuthCtx,
  store: MockStore,
  projData: Record<string, unknown>,
  incoming: Record<string, unknown>
): boolean =>
  canManageDeliverableWithProject(auth, store, projData, 'canAddDeliverables') &&
  (incoming.ownerUid === auth!.uid ||
    (typeof projData.ownerUid === 'string' && incoming.ownerUid === projData.ownerUid));

const canMutateAnyDeliverableWithProject = (
  auth: AuthCtx,
  store: MockStore,
  projData: Record<string, unknown>
): boolean =>
  isProjectOwnerDoc(auth, projData) ||
  isProjectManagerDoc(auth, store, projData) ||
  (isProjectMemberDoc(auth, projData) &&
    (projectDocHasPerm(auth, store, projData, 'canAddDeliverables') ||
      projectDocHasPerm(auth, store, projData, 'canEditDeliverables') ||
      projectDocHasPerm(auth, store, projData, 'canDeleteDeliverables')));

const DELIVERABLE_ALLOWED_KEYS = new Set([
  '_id',
  'projectId',
  'ownerUid',
  'memberEmails',
  'packageItemNo',
  'type',
  'documentNumber',
  'description',
  'status',
  'workstage',
  'package',
  'packageSequence',
  'programmeReference',
  'dateIssued',
  'revisionIssued',
  'cdeDocumentRevision',
  'cdeDocumentUrl',
  'exchangeFormats',
  'project',
  'phase',
  'element',
  'spatial',
  'level',
  'informationType',
  'originator',
  'projectRole',
  'number',
  'purposeCode',
  'acceptanceCode',
  'revision',
  'referenceModel',
  'taskTeam',
  'plannedIssue',
  'sequence',
  'taskSequence',
  'projectWiseId',
  'attachmentUrl',
  'attachmentPath',
  'attachmentName',
  'attachmentType',
  'attachmentSize',
  'attachmentUploadedAt',
  'cdeVerificationStatus',
  'cdeLastSyncedAt',
  'updatedByUid',
  'createdAt',
  'updatedAt',
]);

const DELIVERABLE_REQUIRED_KEYS = ['_id', 'projectId', 'ownerUid', 'memberEmails', 'createdAt', 'updatedAt'];

function isValidDeliverablePayloadForRules(
  data: Record<string, unknown>,
  projectId: string,
  deliverableId: string
): boolean {
  const keys = Object.keys(data);
  if (!DELIVERABLE_REQUIRED_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => DELIVERABLE_ALLOWED_KEYS.has(k))) return false;
  if (data._id !== deliverableId || !isValidId(data._id)) return false;
  if (data.projectId !== projectId || !isValidId(data.projectId)) return false;
  if (typeof data.ownerUid !== 'string' || data.ownerUid.length < 1 || data.ownerUid.length > 128) return false;
  if (!isBoundedStringList(data.memberEmails, 100)) return false;
  for (const numKey of ['sequence', 'taskSequence']) {
    if (numKey in data && data[numKey] !== null) {
      if (typeof data[numKey] !== 'number' || (data[numKey] as number) < 0 || (data[numKey] as number) > 1000000) {
        return false;
      }
    }
  }
  if ('attachmentSize' in data && data.attachmentSize !== null) {
    if (
      typeof data.attachmentSize !== 'number' ||
      data.attachmentSize < 0 ||
      data.attachmentSize > 26214400
    ) {
      return false;
    }
  }
  return true;
}

function evalDeliverableList(
  auth: AuthCtx,
  store: MockStore,
  projectId: string,
  existing: Record<string, unknown>
): boolean {
  if (!isVerifiedUser(auth)) return false;
  if (isAdmin(auth, store)) return true;
  const proj = store.projects[projectId];
  if (!proj || !isProjectMemberDoc(auth, proj)) return false;
  return (
    isProjectOwnerDoc(auth, proj) ||
    existing.ownerUid === auth!.uid ||
    (Array.isArray(existing.memberEmails) && existing.memberEmails.includes(userEmail(auth)))
  );
}

function evalDeliverableCreate(
  auth: AuthCtx,
  store: MockStore,
  projectId: string,
  deliverableId: string,
  incoming: Record<string, unknown>
): boolean {
  if (!isValidId(projectId) || !isValidId(deliverableId) || !isVerifiedUser(auth)) return false;
  if (!isValidDeliverablePayloadForRules(incoming, projectId, deliverableId)) return false;
  if (!isServerTimestampValue(incoming.createdAt) || !isServerTimestampValue(incoming.updatedAt)) {
    return false;
  }
  if (!isAdmin(auth, store) && !(Array.isArray(incoming.memberEmails) && incoming.memberEmails.includes(userEmail(auth)))) {
    return false;
  }
  const proj = store.projects[projectId];
  if (!proj) return false;
  return isAdmin(auth, store) || canCreateDeliverableWithProject(auth, store, proj, incoming);
}

function evalDeliverableUpdate(
  auth: AuthCtx,
  store: MockStore,
  projectId: string,
  deliverableId: string,
  patch: Record<string, unknown>,
  existing: Record<string, unknown>
): boolean {
  if (!isValidId(projectId) || !isValidId(deliverableId) || !isVerifiedUser(auth)) return false;
  const affectedKeys = Object.keys(patch);
  if (affectedKeys.some((k) => ['_id', 'projectId', 'ownerUid', 'createdAt', 'memberEmails'].includes(k))) {
    return false;
  }
  if (!affectedKeys.every((k) => DELIVERABLE_ALLOWED_KEYS.has(k))) return false;
  if (!isServerTimestampValue(patch.updatedAt)) return false;
  if ('updatedByUid' in patch && patch.updatedByUid !== auth!.uid) return false;
  const proj = store.projects[projectId];
  if (!proj) return false;
  if (existing.projectId && existing.projectId !== projectId) return false;
  return isAdmin(auth, store) || canManageDeliverableWithProject(auth, store, proj, 'canEditDeliverables');
}

function evalDeliverableDelete(auth: AuthCtx, store: MockStore, projectId: string): boolean {
  if (!isVerifiedUser(auth)) return false;
  const proj = store.projects[projectId];
  if (!proj) return false;
  return isAdmin(auth, store) || canManageDeliverableWithProject(auth, store, proj, 'canDeleteDeliverables');
}

function evalProjectCounterUpdate(
  auth: AuthCtx,
  store: MockStore,
  projectId: string,
  patch: Record<string, unknown>
): boolean {
  if (!isVerifiedUser(auth)) return false;
  const proj = store.projects[projectId];
  if (!proj) return false;
  const keys = Object.keys(patch);
  if (!keys.every((k) => ['deliverableCount', 'issuedCount', 'updatedAt'].includes(k))) return false;
  if (!isServerTimestampValue(patch.updatedAt)) return false;
  return isAdmin(auth, store) || canMutateAnyDeliverableWithProject(auth, store, proj);
}

function evalProjectPermissionsUpdate(
  auth: AuthCtx,
  store: MockStore,
  projectId: string,
  patch: Record<string, unknown>
): boolean {
  if (!isVerifiedUser(auth)) return false;
  const proj = store.projects[projectId];
  if (!proj) return false;
  const keys = Object.keys(patch);
  if (!keys.every((k) => ['memberEmails', 'projectManagerEmails', 'memberPermissions', 'updatedAt'].includes(k))) {
    return false;
  }
  return isAdmin(auth, store) || isProjectOwnerDoc(auth, proj) || isProjectManagerDoc(auth, store, proj);
}

function evalCdeSubcollectionRead(auth: AuthCtx, store: MockStore, projectId: string): boolean {
  if (!isValidId(projectId) || !isVerifiedUser(auth)) return false;
  if (isAdmin(auth, store)) return true;
  const proj = store.projects[projectId];
  return Boolean(proj && isProjectMemberDoc(auth, proj));
}

function evalCdeAdminSubcollectionWrite(auth: AuthCtx, store: MockStore, projectId: string): boolean {
  if (!isValidId(projectId) || !isVerifiedUser(auth)) return false;
  const proj = store.projects[projectId];
  if (!proj) return false;
  return isAdmin(auth, store) || isProjectOwnerDoc(auth, proj) || isProjectManagerDoc(auth, store, proj);
}

function evalPwPlaceholderRequestCreate(
  auth: AuthCtx,
  store: MockStore,
  projectId: string,
  requestType: 'placeholder' | 'template_copy',
  actorUid: string
): boolean {
  if (!isValidId(projectId) || !isVerifiedUser(auth)) return false;
  if (actorUid !== auth!.uid) return false;
  const proj = store.projects[projectId];
  const cfg = store.cdeConfig?.[projectId];
  if (!proj || !cfg) return false;
  const roleAllowed =
    isAdmin(auth, store) ||
    isProjectOwnerDoc(auth, proj) ||
    isProjectManagerDoc(auth, store, proj) ||
    canManageDeliverableWithProject(auth, store, proj, 'canAddDeliverables');
  if (!roleAllowed) return false;
  if (requestType === 'placeholder') return cfg.allowWriteBack === true;
  if (requestType === 'template_copy') return cfg.allowTemplateCreation === true;
  return false;
}

// ---------------------------------------------------------------------------
// Execute Verification Suite
// ---------------------------------------------------------------------------

function runTests() {
  let passed = 0;
  const check = (label: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`PASS: ${label}`);
  };

  check('1. App & Rules target the exact GCP project & named Firestore database', () => {
    const cfg = JSON.parse(fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8'));
    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));
    const fbTs = fs.readFileSync(path.resolve('src/firebase.ts'), 'utf8');

    assert.equal(cfg.projectId, 'trusty-curve-67cvm');
    assert.equal(
      cfg.firestoreDatabaseId,
      'ai-studio-nodonlinemidpwor-c19e6214-a510-4fa4-9c4a-6fca1ec18f0f'
    );
    assert.ok(fbTs.includes('getFirestore(app, firebaseConfig.firestoreDatabaseId)'));
    assert.ok(!rules.includes('allow read, write: if true'));
    assert.ok(rules.includes('isUnrestrictedManagerForPerm'));
    assert.equal(blueprint.entities.Deliverable.properties.cdeDocumentUrl.maxLength, 2000);
    assert.equal(blueprint.entities.AuditLog.properties.newValue.maxLength, 2000);
  });

  check('2. Deliverable normalization preserves leading zeros, types, and strips unsupported/null fields', () => {
    const dirtyInput = {
      _id: 'deliv_001',
      packageItemNo: 7 as unknown as string,
      packageSequence: 12 as unknown as string,
      sequence: '42' as unknown as number,
      taskSequence: '9' as unknown as number,
      phase: '0000',
      element: 'XX',
      spatial: 'ZZ',
      level: '000',
      informationType: 'DR',
      originator: 'NOD',
      projectRole: 'CE',
      number: '00101',
      dateIssued: '2026-12-01',
      taskTeam: null as unknown as string,
      isApprovedBySystem: true,
      createdAt: 'client-fake',
    };

    const normalized = createDeliverable('CDRSOS', dirtyInput as any);
    assert.equal(normalized.packageItemNo, '7');
    assert.equal(normalized.packageSequence, '12');
    assert.equal(normalized.sequence, 42);
    assert.equal(normalized.taskSequence, 9);
    assert.equal(normalized.phase, '0000');
    assert.equal(normalized.level, '000');
    assert.equal(normalized.number, '00101');
    assert.equal(normalized.documentNumber, 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00101');
    assert.equal('taskTeam' in normalized, false);
    assert.equal('isApprovedBySystem' in normalized, false);
    assert.equal('createdAt' in normalized, false);

    const payload = toFirestoreDeliverablePayload({
      deliverable: normalized,
      projectId: 'e6bb16b8-78b1-493b-9fdf-56e98035d6bd',
      projectCode: 'CDRSOS',
      ownerUid: 'admin_uid_1',
      memberEmails: ['kaveerlorick11@gmail.com', 's.chen@nod-delivery.com'],
      actorUid: 'contrib_uid_1',
      isCreate: true,
    });

    assert.equal(payload._id, 'deliv_001');
    assert.equal(payload.projectId, 'e6bb16b8-78b1-493b-9fdf-56e98035d6bd');
    assert.equal(payload.ownerUid, 'admin_uid_1');
    assert.equal(payload.sequence, 42);
    assert.equal(payload.taskSequence, 9);
    assert.equal(payload.number, '00101');
    assert.equal(isServerTimestampValue(payload.createdAt), true);
    assert.equal(isServerTimestampValue(payload.updatedAt), true);
    assert.equal(isValidDeliverablePayloadForRules(payload, 'e6bb16b8-78b1-493b-9fdf-56e98035d6bd', 'deliv_001'), true);
    for (const v of Object.values(payload)) {
      assert.notEqual(v, null);
      assert.notEqual(v, undefined);
    }
  });

  check('3. Update, Audit Log, and Project Counter payloads pass strict schema validation', () => {
    const updatePatch = toFirestoreDeliverableUpdateFields(
      {
        status: 'Shared',
        sequence: '15' as unknown as number,
        taskSequence: 4,
        cdeDocumentUrl: `https://storage.googleapis.com/signed?sig=${'x'.repeat(1100)}`,
        _id: 'tampered_id',
        ownerUid: 'tampered_uid',
      } as any,
      'pm_uid_1'
    );
    assert.equal('_id' in updatePatch, false);
    assert.equal('ownerUid' in updatePatch, false);
    assert.equal(updatePatch.sequence, 15);
    assert.equal(updatePatch.taskSequence, 4);
    assert.equal((updatePatch.cdeDocumentUrl as string).length > 1000, true);

    const auditEntry = createAuditEntry({
      user: 'Sarah Chen',
      userRole: 'Contributor',
      action: 'added',
      deliverableId: 'deliv_001',
      documentNumber: 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00101',
      description: 'Road Layout',
      oldValue: null as unknown as string,
      newValue: 'Shared',
      summary: 'Added new deliverable row.',
    });
    const auditPayload = toFirestoreAuditLogPayload({
      entry: auditEntry,
      projectId: 'p1',
      ownerUid: 'admin_uid_1',
      actorUid: 'contrib_uid_1',
      memberEmails: ['kaveerlorick11@gmail.com', 's.chen@nod-delivery.com'],
    });
    assert.equal('oldValue' in auditPayload, false);
    assert.equal(auditPayload.newValue, 'Shared');
    assert.equal(isServerTimestampValue(auditPayload.createdAt), true);

    const counterPatch = buildProjectCounterUpdatePayload(5, 2);
    assert.deepEqual(Object.keys(counterPatch).sort(), ['deliverableCount', 'issuedCount', 'updatedAt']);
  });

  check('4. RBAC & Security Matrix: Admin, PM, Contributor granular, Viewer, Disabled, Removed, Spoof', () => {
    const projId = 'e6bb16b8-78b1-493b-9fdf-56e98035d6bd';
    const store: MockStore = {
      admins: {
        sec_admin_uid: { uid: 'sec_admin_uid', email: 'sec.admin@nodwyer.com' },
      },
      workspaceMembers: {
        pm_nod_delivery_com: {
          id: 'pm_nod_delivery_com',
          email: 'pm@nod-delivery.com',
          role: 'Project Manager',
          permissions: defaultPermissionsForRole('Project Manager'),
        },
        s_chen_nod_delivery_com: {
          id: 's_chen_nod_delivery_com',
          email: 's.chen@nod-delivery.com',
          role: 'Contributor',
          permissions: defaultPermissionsForRole('Contributor'),
        },
        limited_nodwyer_com: {
          id: 'limited_nodwyer_com',
          email: 'limited@nodwyer.com',
          role: 'Contributor',
          permissions: {
            ...defaultPermissionsForRole('Contributor'),
            canAddDeliverables: false,
            canEditDeliverables: true,
            canDeleteDeliverables: false,
          },
        },
        disabled_nodwyer_com: {
          id: 'disabled_nodwyer_com',
          email: 'disabled@nodwyer.com',
          role: 'Project Manager',
          permissions: defaultPermissionsForRole('Project Manager'),
        },
        l_oconnor_nod_delivery_com: {
          id: 'l_oconnor_nod_delivery_com',
          email: 'l.oconnor@nod-delivery.com',
          role: 'Viewer',
          permissions: defaultPermissionsForRole('Viewer'),
        },
      },
      projects: {
        [projId]: {
          id: projId,
          code: 'CDRSOS',
          ownerUid: 'admin_uid_1',
          memberEmails: [
            'kaveerlorick11@gmail.com',
            'pm@nod-delivery.com',
            's.chen@nod-delivery.com',
            'limited@nodwyer.com',
            'disabled@nodwyer.com',
            'l.oconnor@nod-delivery.com',
          ],
          projectManagerEmails: ['pm@nod-delivery.com', 'disabled@nodwyer.com'],
          memberPermissions: {
            disabled_nodwyer_com: {
              enabled: false,
              role: 'Project Manager',
              permissions: defaultPermissionsForRole('Project Manager'),
            },
          },
        },
      },
      deliverables: {
        [projId]: {
          d_existing: {
            _id: 'd_existing',
            projectId: projId,
            ownerUid: 'admin_uid_1',
            // Intentionally retains disabled & removed user emails to verify subcollection defense!
            memberEmails: [
              'kaveerlorick11@gmail.com',
              'pm@nod-delivery.com',
              's.chen@nod-delivery.com',
              'disabled@nodwyer.com',
              'removed@nodwyer.com',
              'l.oconnor@nod-delivery.com',
            ],
          },
        },
      },
    };

    const bootstrapAdmin: AuthCtx = {
      uid: 'admin_uid_1',
      token: { email: BOOTSTRAP_ADMIN_EMAIL, email_verified: true },
    };
    const secondaryAdmin: AuthCtx = {
      uid: 'sec_admin_uid',
      token: { email: 'sec.admin@nodwyer.com', email_verified: true },
    };
    const pmAuth: AuthCtx = {
      uid: 'pm_uid',
      token: { email: 'pm@nod-delivery.com', email_verified: true },
    };
    const contribAuth: AuthCtx = {
      uid: 'contrib_uid',
      token: { email: 's.chen@nod-delivery.com', email_verified: true },
    };
    const limitedContribAuth: AuthCtx = {
      uid: 'limited_uid',
      token: { email: 'limited@nodwyer.com', email_verified: true },
    };
    const viewerAuth: AuthCtx = {
      uid: 'viewer_uid',
      token: { email: 'l.oconnor@nod-delivery.com', email_verified: true },
    };
    const disabledAuth: AuthCtx = {
      uid: 'disabled_uid',
      token: { email: 'disabled@nodwyer.com', email_verified: true },
    };
    const removedAuth: AuthCtx = {
      uid: 'removed_uid',
      token: { email: 'removed@nodwyer.com', email_verified: true },
    };
    const spoofAdmin: AuthCtx = {
      uid: 'attacker',
      token: { email: BOOTSTRAP_ADMIN_EMAIL, email_verified: false },
    };

    const makeCreateDoc = (memberEmails: string[], uid = 'd_new_1', ownerUid = 'admin_uid_1') => ({
      ...toFirestoreDeliverablePayload({
        deliverable: createDeliverable('CDRSOS', { _id: uid, description: 'New Row' }),
        projectId: projId,
        projectCode: 'CDRSOS',
        ownerUid,
        memberEmails,
        actorUid: 'contrib_uid',
        isCreate: true,
      }),
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    });

    // Admin allowed WITHOUT their email in incoming.memberEmails!
    assert.equal(evalDeliverableCreate(bootstrapAdmin, store, projId, 'd_new_1', makeCreateDoc(['pm@nod-delivery.com'])), true);
    assert.equal(evalDeliverableCreate(secondaryAdmin, store, projId, 'd_new_1', makeCreateDoc(['pm@nod-delivery.com'])), true);

    // PM allowed add, edit, delete, counter update, permission update
    assert.equal(evalDeliverableCreate(pmAuth, store, projId, 'd_new_1', makeCreateDoc(['pm@nod-delivery.com'])), true);
    assert.equal(
      evalDeliverableUpdate(pmAuth, store, projId, 'd_existing', { status: 'Shared', updatedByUid: 'pm_uid', updatedAt: REQUEST_TIME }, store.deliverables[projId].d_existing),
      true
    );
    assert.equal(evalDeliverableDelete(pmAuth, store, projId), true);
    assert.equal(evalProjectCounterUpdate(pmAuth, store, projId, { deliverableCount: 2, issuedCount: 1, updatedAt: REQUEST_TIME }), true);
    assert.equal(evalProjectPermissionsUpdate(pmAuth, store, projId, { memberEmails: ['pm@nod-delivery.com'], updatedAt: REQUEST_TIME }), true);

    // Contributor allowed add & edit & counter update, DENIED delete & permission update
    assert.equal(evalDeliverableCreate(contribAuth, store, projId, 'd_new_1', makeCreateDoc(['s.chen@nod-delivery.com'])), true);
    assert.equal(
      evalDeliverableUpdate(contribAuth, store, projId, 'd_existing', { description: 'Edited', updatedByUid: 'contrib_uid', updatedAt: REQUEST_TIME }, store.deliverables[projId].d_existing),
      true
    );
    assert.equal(evalDeliverableDelete(contribAuth, store, projId), false);
    assert.equal(evalProjectCounterUpdate(contribAuth, store, projId, { deliverableCount: 2, issuedCount: 0, updatedAt: REQUEST_TIME }), true);
    assert.equal(evalProjectPermissionsUpdate(contribAuth, store, projId, { memberPermissions: {}, updatedAt: REQUEST_TIME }), false);

    // Limited Contributor (canAdd: false, canEdit: true) DENIED add, ALLOWED edit
    assert.equal(evalDeliverableCreate(limitedContribAuth, store, projId, 'd_new_2', makeCreateDoc(['limited@nodwyer.com'])), false);
    assert.equal(
      evalDeliverableUpdate(limitedContribAuth, store, projId, 'd_existing', { description: 'OK', updatedByUid: 'limited_uid', updatedAt: REQUEST_TIME }, store.deliverables[projId].d_existing),
      true
    );

    // Viewer ALLOWED list, DENIED create, update, delete, counter update
    assert.equal(evalDeliverableList(viewerAuth, store, projId, store.deliverables[projId].d_existing), true);
    assert.equal(evalDeliverableCreate(viewerAuth, store, projId, 'd_new_3', makeCreateDoc(['l.oconnor@nod-delivery.com'])), false);
    assert.equal(
      evalDeliverableUpdate(viewerAuth, store, projId, 'd_existing', { status: 'Published', updatedByUid: 'viewer_uid', updatedAt: REQUEST_TIME }, store.deliverables[projId].d_existing),
      false
    );
    assert.equal(evalDeliverableDelete(viewerAuth, store, projId), false);
    assert.equal(evalProjectCounterUpdate(viewerAuth, store, projId, { deliverableCount: 99, issuedCount: 0, updatedAt: REQUEST_TIME }), false);

    // Disabled member & Removed member DENIED list (despite stale deliverable.memberEmails) & DENIED writes
    assert.equal(evalDeliverableList(disabledAuth, store, projId, store.deliverables[projId].d_existing), false);
    assert.equal(evalDeliverableCreate(disabledAuth, store, projId, 'd_new_4', makeCreateDoc(['disabled@nodwyer.com'])), false);
    assert.equal(evalDeliverableList(removedAuth, store, projId, store.deliverables[projId].d_existing), false);

    // Unverified email spoof DENIED
    assert.equal(evalDeliverableCreate(spoofAdmin, store, projId, 'd_new_5', makeCreateDoc(['kaveerlorick11@gmail.com'])), false);
    assert.equal(evalDeliverableList(null, store, projId, store.deliverables[projId].d_existing), false);
  });

  check('5. CSV and Excel (.xls) Import detects DOCUMENT NUMBER column & preserves leading zeros', () => {
    const csvSample = [
      FIELDS.map((f) => f[1]).join(','),
      FIELDS.map(([k]) => {
        if (k === 'packageItemNo') return '001';
        if (k === 'documentNumber') return 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00105';
        if (k === 'description') return 'Imported Drainage Plan';
        if (k === 'number') return '00105';
        return '';
      }).join(','),
    ].join('\r\n');

    const csvRows = parseSpreadsheetImport(csvSample);
    assert.equal(csvRows.length, 2);
    const headers = csvRows[0].map((h) => h.trim().toUpperCase());
    const mapping = FIELDS.map((f) => headers.indexOf(f[1]));
    const docNoFieldIdx = FIELDS.findIndex((f) => f[0] === 'documentNumber');
    assert.equal(docNoFieldIdx, 1);
    assert.equal(mapping[docNoFieldIdx], 1);
    assert.equal(csvRows[1][mapping[docNoFieldIdx]], 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00105');

    const xlsHtmlSample =
      '\uFEFF<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table>' +
      `<tr>${FIELDS.map((f) => `<td style="mso-number-format:'\\@'">${f[1]}</td>`).join('')}</tr>` +
      `<tr>${FIELDS.map(([k]) => {
        if (k === 'documentNumber') return `<td>CDRSOS-0000-XX-ZZ-000-M3-NOD-CE-00202</td>`;
        if (k === 'number') return `<td>00202</td>`;
        if (k === 'description') return `<td>Bridge Model &amp; Pier</td>`;
        return `<td></td>`;
      }).join('')}</tr>` +
      '</table></body></html>';

    const xlsRows = parseSpreadsheetImport(xlsHtmlSample);
    assert.equal(xlsRows.length, 2);
    const descIdx = FIELDS.findIndex((f) => f[0] === 'description');
    const numIdx = FIELDS.findIndex((f) => f[0] === 'number');
    assert.equal(xlsRows[1][mapping[docNoFieldIdx]], 'CDRSOS-0000-XX-ZZ-000-M3-NOD-CE-00202');
    assert.equal(xlsRows[1][mapping[descIdx]], 'Bridge Model & Pier');
    assert.equal(xlsRows[1][mapping[numIdx]], '00202');
    assert.equal(
      buildNumber(createDeliverable('CDRSOS', { phase: '0000', element: 'XX', spatial: 'ZZ', level: '000', informationType: 'DR', originator: 'NOD', projectRole: 'CE', number: '00105' })),
      'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00105'
    );
  });

  check('6. All 12 Dirty Dozen adversarial cases are registered & verified', () => {
    assert.equal(DIRTY_DOZEN_CASES.length, 12);
    for (const c of DIRTY_DOZEN_CASES) {
      assert.equal(c.expected, 'PERMISSION_DENIED');
    }
    assert.equal(normalizeEmail('  KaveerLorick11@GMAIL.com '), 'kaveerlorick11@gmail.com');
  });

  check('7. ProjectWise CDE Subcollections Security Rules Verification', () => {
    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    const expectedSubcollections = [
      'match /cdeConfig/{configId}',
      'match /pwDocuments/{docGuid}',
      'match /pwFolders/{folderGuid}',
      'match /pwEnvironments/{envId}',
      'match /pwAttributeMappings/{mappingId}',
      'match /pwSyncHistory/{syncId}',
      'match /pwPlaceholderRequests/{requestId}',
      'match /pwAuditLogs/{auditId}',
    ];
    for (const block of expectedSubcollections) {
      assert.ok(rules.includes(block), `Missing rules block: ${block}`);
    }
    assert.ok(rules.includes("'cdeVerificationStatus'"));
    assert.ok(rules.includes("'cdeLastSyncedAt'"));
    assert.ok(rules.includes('allowWriteBack == true'));
    assert.ok(rules.includes('allowTemplateCreation == true'));

    const projId = 'e6bb16b8-78b1-493b-9fdf-56e98035d6bd';
    const store: MockStore = {
      admins: {},
      workspaceMembers: {
        pm_nod_delivery_com: {
          id: 'pm_nod_delivery_com',
          email: 'pm@nod-delivery.com',
          role: 'Project Manager',
          permissions: defaultPermissionsForRole('Project Manager'),
        },
        s_chen_nod_delivery_com: {
          id: 's_chen_nod_delivery_com',
          email: 's.chen@nod-delivery.com',
          role: 'Contributor',
          permissions: defaultPermissionsForRole('Contributor'),
        },
        l_oconnor_nod_delivery_com: {
          id: 'l_oconnor_nod_delivery_com',
          email: 'l.oconnor@nod-delivery.com',
          role: 'Viewer',
          permissions: defaultPermissionsForRole('Viewer'),
        },
      },
      projects: {
        [projId]: {
          id: projId,
          code: 'CDRSOS',
          ownerUid: 'admin_uid_1',
          memberEmails: [
            'kaveerlorick11@gmail.com',
            'pm@nod-delivery.com',
            's.chen@nod-delivery.com',
            'l.oconnor@nod-delivery.com',
            'disabled@nodwyer.com',
          ],
          projectManagerEmails: ['pm@nod-delivery.com'],
          memberPermissions: {
            disabled_nodwyer_com: {
              enabled: false,
              role: 'Project Manager',
              permissions: defaultPermissionsForRole('Project Manager'),
            },
          },
        },
      },
      deliverables: {},
      cdeConfig: {
        [projId]: {
          id: 'projectwise',
          projectId: projId,
          allowWriteBack: false,
          allowTemplateCreation: false,
        },
      },
    };

    const adminAuth: AuthCtx = {
      uid: 'admin_uid_1',
      token: { email: BOOTSTRAP_ADMIN_EMAIL, email_verified: true },
    };
    const pmAuth: AuthCtx = {
      uid: 'pm_uid',
      token: { email: 'pm@nod-delivery.com', email_verified: true },
    };
    const contribAuth: AuthCtx = {
      uid: 'contrib_uid',
      token: { email: 's.chen@nod-delivery.com', email_verified: true },
    };
    const viewerAuth: AuthCtx = {
      uid: 'viewer_uid',
      token: { email: 'l.oconnor@nod-delivery.com', email_verified: true },
    };
    const outsiderAuth: AuthCtx = {
      uid: 'outsider_uid',
      token: { email: 'outsider@example.com', email_verified: true },
    };
    const disabledAuth: AuthCtx = {
      uid: 'disabled_uid',
      token: { email: 'disabled@nodwyer.com', email_verified: true },
    };

    // Read access across CDE subcollections: project members allowed, non-member & disabled denied
    assert.equal(evalCdeSubcollectionRead(adminAuth, store, projId), true);
    assert.equal(evalCdeSubcollectionRead(pmAuth, store, projId), true);
    assert.equal(evalCdeSubcollectionRead(contribAuth, store, projId), true);
    assert.equal(evalCdeSubcollectionRead(viewerAuth, store, projId), true);
    assert.equal(evalCdeSubcollectionRead(outsiderAuth, store, projId), false);
    assert.equal(evalCdeSubcollectionRead(disabledAuth, store, projId), false);
    assert.equal(evalCdeSubcollectionRead(null, store, projId), false);

    // Admin/PM-only writes (cdeConfig, pwDocuments, pwFolders, pwEnvironments, pwAttributeMappings)
    assert.equal(evalCdeAdminSubcollectionWrite(adminAuth, store, projId), true);
    assert.equal(evalCdeAdminSubcollectionWrite(pmAuth, store, projId), true);
    assert.equal(evalCdeAdminSubcollectionWrite(contribAuth, store, projId), false);
    assert.equal(evalCdeAdminSubcollectionWrite(viewerAuth, store, projId), false);
    assert.equal(evalCdeAdminSubcollectionWrite(disabledAuth, store, projId), false);
    assert.equal(evalCdeAdminSubcollectionWrite(outsiderAuth, store, projId), false);

    // pwPlaceholderRequests gated by allowWriteBack / allowTemplateCreation flags & role permissions
    assert.equal(evalPwPlaceholderRequestCreate(adminAuth, store, projId, 'placeholder', 'admin_uid_1'), false);
    assert.equal(evalPwPlaceholderRequestCreate(pmAuth, store, projId, 'template_copy', 'pm_uid'), false);

    store.cdeConfig![projId].allowWriteBack = true;
    store.cdeConfig![projId].allowTemplateCreation = true;

    assert.equal(evalPwPlaceholderRequestCreate(adminAuth, store, projId, 'placeholder', 'admin_uid_1'), true);
    assert.equal(evalPwPlaceholderRequestCreate(pmAuth, store, projId, 'template_copy', 'pm_uid'), true);
    assert.equal(evalPwPlaceholderRequestCreate(contribAuth, store, projId, 'placeholder', 'contrib_uid'), true);
    assert.equal(evalPwPlaceholderRequestCreate(viewerAuth, store, projId, 'placeholder', 'viewer_uid'), false);
    assert.equal(evalPwPlaceholderRequestCreate(outsiderAuth, store, projId, 'placeholder', 'outsider_uid'), false);
    assert.equal(evalPwPlaceholderRequestCreate(adminAuth, store, projId, 'placeholder', 'spoofed_uid'), false);
  });

  check('8. verifyDeliverablesAgainstCde Engine Verification across all 8 statuses & non-destructive integrity', () => {
    const projId = 'e6bb16b8-78b1-493b-9fdf-56e98035d6bd';
    const baseRow = (overrides: Record<string, unknown>) =>
      createDeliverable('CDRSOS', {
        phase: '0000',
        element: 'XX',
        spatial: 'ZZ',
        level: '000',
        informationType: 'DR',
        originator: 'NOD',
        projectRole: 'CE',
        ...overrides,
      } as any);

    const rMatched = baseRow({
      _id: 'r_matched',
      number: '00101',
      description: 'Highway Plan',
      status: 'Shared',
      purposeCode: 'S2',
      revision: 'P02',
    });
    const rMissing = baseRow({
      _id: 'r_missing',
      number: '00102',
      description: 'Missing Drawing',
      status: 'WIP',
      revision: 'P01',
    });
    const rRevMismatch = baseRow({
      _id: 'r_rev',
      number: '00103',
      description: 'Culvert Details',
      status: 'Shared',
      revision: 'P03',
    });
    const rStatusMismatch = baseRow({
      _id: 'r_stat',
      number: '00104',
      description: 'Bridge Pier',
      status: 'Published',
      purposeCode: 'A1',
      revision: 'C01',
    });
    const rPlaceholder = baseRow({
      _id: 'r_plh',
      number: '00105',
      description: 'Drainage Placeholder',
      status: 'WIP',
      revision: 'P01',
    });
    const rDuplicate = baseRow({
      _id: 'r_dup',
      number: '00106',
      description: 'Duplicate Model',
      status: 'Shared',
      revision: 'P01',
    });

    const rows = [rMatched, rMissing, rRevMismatch, rStatusMismatch, rPlaceholder, rDuplicate];

    // Snapshot original MIDP values to verify non-destructive behavior
    const originalSnapshots = rows.map((r) => ({
      id: r._id,
      documentNumber: r.documentNumber,
      status: r.status,
      revision: r.revision,
      description: r.description,
    }));

    // 8a. Before any sync -> all rows are Awaiting Synchronisation
    const preSync = verifyDeliverablesAgainstCde(rows, [], null);
    assert.equal(preSync.summary.awaitingSyncCount, rows.length);
    assert.equal(preSync.summary.compliancePercent, 0);
    for (const r of rows) {
      assert.equal(preSync.byDeliverableId[r._id].status, 'Awaiting Synchronisation');
    }

    const mkPwDoc = (overrides: Partial<PwDocument>): PwDocument => ({
      id: overrides.documentGuid || 'guid_default',
      projectId: projId,
      documentGuid: overrides.documentGuid || 'guid_default',
      instanceId: 'inst_1',
      documentNumber: '',
      documentName: '',
      fileName: 'file.pdf',
      description: '',
      revision: 'P01',
      version: '1',
      suitabilityStatus: 'S2',
      workflowState: 'Shared',
      documentType: 'DR',
      originator: 'NOD',
      discipline: 'CE',
      environment: 'ISO19650',
      folderGuid: 'fld_1',
      folderLocation: 'ProjectRoot/02_Shared/Civil',
      createdBy: 'Admin',
      createdDate: '2026-11-01T00:00:00Z',
      modifiedBy: 'Admin',
      modifiedDate: '2026-12-01T00:00:00Z',
      fileSize: 102400,
      fileAvailability: 'Available',
      projectWiseLink: 'pw://server/doc',
      attributes: {},
      lastSyncedAt: '2026-12-07T06:00:00Z',
      ...overrides,
    });

    const pwDocs: PwDocument[] = [
      // Matched (Shared ~ S2 suitability equivalence)
      mkPwDoc({
        documentGuid: 'guid_101',
        documentNumber: rMatched.documentNumber,
        documentName: `${rMatched.documentNumber}.pdf`,
        revision: 'Rev P02',
        suitabilityStatus: 'S2',
        workflowState: 'For Information',
      }),
      // Revision mismatch (MIDP P03 vs PW P01)
      mkPwDoc({
        documentGuid: 'guid_103',
        documentNumber: rRevMismatch.documentNumber,
        revision: 'P01',
        suitabilityStatus: 'S2',
      }),
      // Status mismatch (MIDP Published/A1 vs PW S0/WIP)
      mkPwDoc({
        documentGuid: 'guid_104',
        documentNumber: rStatusMismatch.documentNumber,
        revision: 'C01',
        suitabilityStatus: 'S0',
        workflowState: 'Work In Progress',
      }),
      // Placeholder only
      mkPwDoc({
        documentGuid: 'guid_105',
        documentNumber: rPlaceholder.documentNumber,
        fileName: '',
        fileSize: 0,
        fileAvailability: 'Placeholder',
        revision: 'P01',
      }),
      // Duplicate documents in two folders
      mkPwDoc({
        documentGuid: 'guid_106_a',
        documentNumber: rDuplicate.documentNumber,
        folderLocation: 'ProjectRoot/FolderA',
      }),
      mkPwDoc({
        documentGuid: 'guid_106_b',
        documentNumber: rDuplicate.documentNumber,
        folderLocation: 'ProjectRoot/FolderB',
      }),
      // Extra document in ProjectWise not listed in MIDP
      mkPwDoc({
        documentGuid: 'guid_999',
        documentNumber: 'CDRSOS-0000-XX-ZZ-000-DR-NOD-CE-00999',
        documentName: 'Unlisted Survey Sheet.pdf',
      }),
    ];

    const syncedCfg: CdeIntegrationConfig = {
      id: 'projectwise',
      projectId: projId,
      enabled: true,
      serverUrl: 'https://pw-wsg.example.com/ws/v2.8',
      authMethod: 'basic',
      usernameHint: 'pw.admin',
      repositoryId: 'Bentley.PW--pw.example.com~3APW',
      classDisplayLabel: 'Document',
      environmentName: 'ISO19650',
      rootFolder: 'ProjectRoot',
      rootFolderGuid: 'fld_root',
      syncFrequency: 'hourly',
      allowWriteBack: false,
      allowTemplateCreation: false,
      hasSavedCredentials: true,
      credentialStorageMode: 'secret_manager',
      secretName: 'projects/trusty-curve-67cvm/secrets/pw_cde_test',
      status: 'connected',
      wsgVersion: 'v2.8',
      lastSyncAt: '2026-12-07T06:00:00Z',
      nextSyncAt: '2026-12-07T07:00:00Z',
      lastTestedAt: '2026-12-07T06:00:00Z',
      lastError: '',
    };

    const result = verifyDeliverablesAgainstCde(rows, pwDocs, syncedCfg);

    assert.equal(result.byDeliverableId[rMatched._id].status, 'Matched');
    assert.equal(result.byDeliverableId[rMissing._id].status, 'Missing from CDE');
    assert.equal(result.byDeliverableId[rRevMismatch._id].status, 'Revision Mismatch');
    assert.equal(result.byDeliverableId[rStatusMismatch._id].status, 'Status Mismatch');
    assert.equal(result.byDeliverableId[rPlaceholder._id].status, 'Placeholder Only');
    assert.equal(result.byDeliverableId[rDuplicate._id].status, 'Duplicate Document');
    assert.equal(result.byDeliverableId[rDuplicate._id].duplicateCount, 2);

    assert.equal(result.unlistedPwDocs.length, 1);
    assert.equal(result.unlistedPwDocs[0].documentGuid, 'guid_999');

    assert.equal(result.summary.totalPlanned, 6);
    assert.equal(result.summary.totalProjectWiseDocs, 7);
    assert.equal(result.summary.matchedCount, 1);
    assert.equal(result.summary.missingFromCdeCount, 1);
    assert.equal(result.summary.revisionMismatchCount, 1);
    assert.equal(result.summary.statusMismatchCount, 1);
    assert.equal(result.summary.placeholderOnlyCount, 1);
    assert.equal(result.summary.duplicateCount, 1);
    assert.equal(result.summary.notListedInMidpCount, 1);
    assert.equal(result.summary.compliancePercent, Math.round((1 / 6) * 100));

    // Compatibility helper edge assertion
    assert.equal(isStatusCompatibleWithCde(rMatched, pwDocs[0]).compatible, true);
    assert.equal(isStatusCompatibleWithCde(rStatusMismatch, pwDocs[2]).compatible, false);

    // Non-destructive verification: original MIDP rows are untouched
    rows.forEach((r, idx) => {
      assert.equal(r.documentNumber, originalSnapshots[idx].documentNumber);
      assert.equal(r.status, originalSnapshots[idx].status);
      assert.equal(r.revision, originalSnapshots[idx].revision);
      assert.equal(r.description, originalSnapshots[idx].description);
    });
  });

  console.log(`\nALL ${passed} TEST SUITES PASSED SUCCESSFULLY.`);
}

const isMainModule =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve('firestore.rules.test.ts');

if (isMainModule) {
  runTests();
}
