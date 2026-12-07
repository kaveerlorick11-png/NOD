import {
  CdeComplianceSummary,
  CdeDeliverableVerification,
  CdeIntegrationConfig,
  CdeVerificationStatus,
  Deliverable,
  Project,
  PwDocument,
} from '../types';
import { downloadFile } from './helpers';

export interface CdeStatusVisualMeta {
  label: string;
  badgeClass: string;
  shortCode: string;
  glyph: string;
}

export const CDE_STATUS_META: Record<CdeVerificationStatus, CdeStatusVisualMeta> = {
  Matched: {
    label: 'Matched',
    badgeClass: 'bg-[#eefaf4] text-[#146445] border-[#9fd8b9]',
    shortCode: 'OK',
    glyph: '✓',
  },
  'Missing from CDE': {
    label: 'Missing from CDE',
    badgeClass: 'bg-[#fef2f2] text-[#9f1d28] border-[#f5b7be]',
    shortCode: 'MISS',
    glyph: '✕',
  },
  'Revision Mismatch': {
    label: 'Revision Mismatch',
    badgeClass: 'bg-[#fff8e7] text-[#855400] border-[#eec772]',
    shortCode: 'REV!',
    glyph: '△',
  },
  'Status Mismatch': {
    label: 'Status Mismatch',
    badgeClass: 'bg-[#fff3e6] text-[#9a4600] border-[#f2c08f]',
    shortCode: 'STAT!',
    glyph: '◈',
  },
  'Placeholder Only': {
    label: 'Placeholder Only',
    badgeClass: 'bg-[#edf6ff] text-[#1c5580] border-[#a5cbe9]',
    shortCode: 'PLH',
    glyph: '○',
  },
  'Duplicate Document': {
    label: 'Duplicate Document',
    badgeClass: 'bg-[#fdf2fa] text-[#831843] border-[#e7afd2]',
    shortCode: 'DUP',
    glyph: '⊞',
  },
  'Not Listed in MIDP': {
    label: 'Not Listed in MIDP',
    badgeClass: 'bg-[#f4f6f9] text-[#334a64] border-[#c4d1df]',
    shortCode: 'EXTRA',
    glyph: '+',
  },
  'Awaiting Synchronisation': {
    label: 'Awaiting Synchronisation',
    badgeClass: 'bg-[#f8fafc] text-[#52657a] border-[#d3dde8]',
    shortCode: 'WAIT',
    glyph: '◷',
  },
};

function normCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function stripExtension(value: string): string {
  return value.replace(/\.[A-Z0-9]{1,5}$/i, '').trim().toUpperCase();
}

function canonicalRevision(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/^REV[\s:.\-]*/i, '');
}

/**
 * Normalizes ISO 19650 suitability codes & MIDP statuses into comparable canonical buckets
 * while preserving exact string comparisons when non-standard states are used.
 */
function canonicalStatusBucket(value: unknown): string {
  const s = String(value ?? '').trim().toUpperCase();
  if (!s) return '';

  if (
    s === 'S0' ||
    s === 'WIP' ||
    s === 'WORK IN PROGRESS' ||
    s === 'IN PROGRESS' ||
    s === 'IN DESIGN' ||
    s === 'DRAFT'
  ) {
    return 'WIP';
  }
  if (
    s === 'S1' ||
    s === 'S2' ||
    s === 'S3' ||
    s === 'S4' ||
    s === 'SHARED' ||
    s === 'FOR COORDINATION' ||
    s === 'FOR INFORMATION' ||
    s === 'FOR REVIEW' ||
    s === 'SUITABLE FOR REVIEW' ||
    s === 'FOR APPROVAL'
  ) {
    return 'SHARED';
  }
  if (
    s === 'A1' ||
    s === 'A2' ||
    s === 'A3' ||
    s === 'A4' ||
    s === 'A5' ||
    s === 'PUBLISHED' ||
    s === 'ACCEPTED' ||
    s === 'APPROVED' ||
    s === 'ISSUED' ||
    s === 'AS BUILT'
  ) {
    return 'PUBLISHED';
  }
  if (s === 'ON HOLD' || s === 'HOLD' || s === 'ARCHIVED' || s === 'OBSOLETE') {
    return 'HOLD';
  }
  if (s === 'NOT STARTED' || s === 'PLANNED') {
    return 'PLANNED';
  }
  return s;
}

export function isStatusCompatibleWithCde(
  row: Deliverable,
  doc: PwDocument
): { compatible: boolean; detail: string } {
  const pwSuitability = (doc.suitabilityStatus || '').trim();
  const pwWorkflow = (doc.workflowState || '').trim();
  const midpStatus = (row.status || '').trim();
  const midpPurpose = (row.purposeCode || '').trim();

  // If ProjectWise did not provide either suitability or workflow state, we cannot flag a mismatch
  if (!pwSuitability && !pwWorkflow) {
    return { compatible: true, detail: '' };
  }

  // Exact match check against purposeCode or status first
  const pwSet = new Set([normCode(pwSuitability), normCode(pwWorkflow)].filter(Boolean));
  if (
    (midpPurpose && pwSet.has(normCode(midpPurpose))) ||
    (midpStatus && pwSet.has(normCode(midpStatus)))
  ) {
    return { compatible: true, detail: '' };
  }

  const rowBuckets = new Set(
    [canonicalStatusBucket(midpStatus), canonicalStatusBucket(midpPurpose)].filter(Boolean)
  );
  const pwBuckets = new Set(
    [canonicalStatusBucket(pwSuitability), canonicalStatusBucket(pwWorkflow)].filter(Boolean)
  );

  for (const b of rowBuckets) {
    if (pwBuckets.has(b)) {
      return { compatible: true, detail: '' };
    }
  }

  // If planned status is empty/Not Started and CDE already has WIP/Shared/Published
  const pwDisplay = pwSuitability || pwWorkflow;
  const midpDisplay = midpPurpose ? `${midpStatus} (${midpPurpose})` : midpStatus || 'Unset';
  return {
    compatible: false,
    detail: `MIDP "${midpDisplay}" vs ProjectWise "${pwDisplay}"`,
  };
}

export interface CdeVerificationOutput {
  byDeliverableId: Record<string, CdeDeliverableVerification>;
  unlistedPwDocs: PwDocument[];
  summary: CdeComplianceSummary;
}

export function verifyDeliverablesAgainstCde(
  rows: Deliverable[],
  pwDocs: PwDocument[],
  cdeConfig: CdeIntegrationConfig | null
): CdeVerificationOutput {
  const hasSyncedData = Boolean(
    pwDocs.length > 0 || (cdeConfig?.enabled && cdeConfig?.lastSyncAt)
  );

  const byDeliverableId: Record<string, CdeDeliverableVerification> = {};

  if (!hasSyncedData) {
    for (const row of rows) {
      byDeliverableId[row._id] = {
        deliverableId: row._id,
        status: 'Awaiting Synchronisation',
        matchedDoc: null,
        duplicateCount: 0,
        notes: 'ProjectWise CDE synchronisation has not run for this project yet.',
      };
    }
    return {
      byDeliverableId,
      unlistedPwDocs: [],
      summary: {
        totalPlanned: rows.length,
        totalProjectWiseDocs: 0,
        matchedCount: 0,
        missingFromCdeCount: 0,
        revisionMismatchCount: 0,
        statusMismatchCount: 0,
        placeholderOnlyCount: 0,
        duplicateCount: 0,
        notListedInMidpCount: 0,
        awaitingSyncCount: rows.length,
        compliancePercent: 0,
      },
    };
  }

  const docsByGuid = new Map<string, PwDocument>();
  const docsByDocNum = new Map<string, PwDocument[]>();
  const docsByBaseName = new Map<string, PwDocument[]>();

  for (const d of pwDocs) {
    const guidKey = normCode(d.documentGuid);
    if (guidKey) docsByGuid.set(guidKey, d);

    const numKey = normCode(d.documentNumber);
    if (numKey) {
      const arr = docsByDocNum.get(numKey) || [];
      arr.push(d);
      docsByDocNum.set(numKey, arr);
    }

    const baseDocName = stripExtension(d.documentName || '');
    if (baseDocName) {
      const arr = docsByBaseName.get(baseDocName) || [];
      arr.push(d);
      docsByBaseName.set(baseDocName, arr);
    }
  }

  const matchedPwDocIds = new Set<string>();

  let matchedCount = 0;
  let missingFromCdeCount = 0;
  let revisionMismatchCount = 0;
  let statusMismatchCount = 0;
  let placeholderOnlyCount = 0;
  let duplicateCount = 0;
  let awaitingSyncCount = 0;

  for (const row of rows) {
    const rowDocNum = normCode(row.documentNumber);
    const rowGuid = normCode(row.projectWiseId);

    let candidates: PwDocument[] = [];
    if (rowDocNum && docsByDocNum.has(rowDocNum)) {
      candidates = docsByDocNum.get(rowDocNum)!;
    } else if (rowGuid && docsByGuid.has(rowGuid)) {
      candidates = [docsByGuid.get(rowGuid)!];
    } else if (rowDocNum && docsByBaseName.has(rowDocNum)) {
      candidates = docsByBaseName.get(rowDocNum)!;
    }

    // Deduplicate candidates by documentGuid/id
    const uniqueCandidatesMap = new Map<string, PwDocument>();
    for (const c of candidates) {
      uniqueCandidatesMap.set(c.documentGuid || c.id, c);
    }
    const uniqueCandidates = Array.from(uniqueCandidatesMap.values());

    if (uniqueCandidates.length === 0) {
      missingFromCdeCount += 1;
      byDeliverableId[row._id] = {
        deliverableId: row._id,
        status: 'Missing from CDE',
        matchedDoc: null,
        duplicateCount: 0,
        notes: rowDocNum
          ? `No ProjectWise document matching "${row.documentNumber}" found in synced folder scope.`
          : 'Deliverable has no Document Number assigned.',
      };
      continue;
    }

    uniqueCandidates.forEach((c) => matchedPwDocIds.add(c.id));

    if (uniqueCandidates.length > 1) {
      duplicateCount += 1;
      byDeliverableId[row._id] = {
        deliverableId: row._id,
        status: 'Duplicate Document',
        matchedDoc: uniqueCandidates[0],
        duplicateCount: uniqueCandidates.length,
        notes: `Found ${uniqueCandidates.length} matching records in ProjectWise (${uniqueCandidates
          .map((c) => c.folderLocation || c.documentGuid)
          .slice(0, 3)
          .join(', ')}).`,
      };
      continue;
    }

    const doc = uniqueCandidates[0];

    // Check placeholder status
    if (
      doc.fileAvailability === 'Placeholder' ||
      doc.fileAvailability === 'Missing' ||
      (doc.fileSize === 0 && !doc.fileName)
    ) {
      placeholderOnlyCount += 1;
      byDeliverableId[row._id] = {
        deliverableId: row._id,
        status: 'Placeholder Only',
        matchedDoc: doc,
        duplicateCount: 1,
        notes: 'ProjectWise record exists as a metadata placeholder without an attached file.',
      };
      continue;
    }

    // Compare revisions non-destructively
    const plannedRev = canonicalRevision(row.revision || row.revisionIssued);
    const pwRev = canonicalRevision(doc.revision || doc.version);
    if (plannedRev && pwRev && plannedRev !== pwRev) {
      revisionMismatchCount += 1;
      byDeliverableId[row._id] = {
        deliverableId: row._id,
        status: 'Revision Mismatch',
        matchedDoc: doc,
        duplicateCount: 1,
        notes: `MIDP Revision "${row.revision || row.revisionIssued}" differs from ProjectWise "${doc.revision || doc.version}".`,
      };
      continue;
    }

    // Compare suitability / workflow state
    const statusCheck = isStatusCompatibleWithCde(row, doc);
    if (!statusCheck.compatible) {
      statusMismatchCount += 1;
      byDeliverableId[row._id] = {
        deliverableId: row._id,
        status: 'Status Mismatch',
        matchedDoc: doc,
        duplicateCount: 1,
        notes: statusCheck.detail,
      };
      continue;
    }

    matchedCount += 1;
    byDeliverableId[row._id] = {
      deliverableId: row._id,
      status: 'Matched',
      matchedDoc: doc,
      duplicateCount: 1,
      notes: `Verified in ProjectWise (${doc.folderLocation || 'Root'}).`,
    };
  }

  const unlistedPwDocs = pwDocs.filter((d) => !matchedPwDocIds.has(d.id));
  const totalPlanned = rows.length;
  const compliancePercent =
    totalPlanned > 0 ? Math.round((matchedCount / totalPlanned) * 100) : 0;

  return {
    byDeliverableId,
    unlistedPwDocs,
    summary: {
      totalPlanned,
      totalProjectWiseDocs: pwDocs.length,
      matchedCount,
      missingFromCdeCount,
      revisionMismatchCount,
      statusMismatchCount,
      placeholderOnlyCount,
      duplicateCount,
      notListedInMidpCount: unlistedPwDocs.length,
      awaitingSyncCount,
      compliancePercent,
    },
  };
}

export function exportCdeComplianceReportExcel(
  project: Project,
  verifications: Record<string, CdeDeliverableVerification>,
  unlistedDocs: PwDocument[],
  summary: CdeComplianceSummary
): void {
  const esc = (v: unknown) =>
    String(v ?? '').replace(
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

  const td = (v: unknown, bg = '') =>
    `<td style="mso-number-format:'\\@';border:1px solid #cbd6e4;padding:4px 8px;${
      bg ? `background:${bg};` : ''
    }">${esc(v)}</td>`;

  const th = (v: unknown) =>
    `<th style="background:#14253d;color:#ffffff;font-weight:bold;border:1px solid #14253d;padding:6px 8px;text-align:left;">${esc(
      v
    )}</th>`;

  const kpiRows = [
    ['Project Code', project.code],
    ['Project Name', project.name],
    ['Report Generated', new Date().toISOString()],
    ['Total Planned MIDP Deliverables', summary.totalPlanned],
    ['Total ProjectWise Documents', summary.totalProjectWiseDocs],
    ['Matched Deliverables', summary.matchedCount],
    ['Missing from CDE', summary.missingFromCdeCount],
    ['Revision Mismatches', summary.revisionMismatchCount],
    ['Status / Suitability Mismatches', summary.statusMismatchCount],
    ['Placeholder Only', summary.placeholderOnlyCount],
    ['Duplicate Documents', summary.duplicateCount],
    ['Not Listed in MIDP (ProjectWise Only)', summary.notListedInMidpCount],
    ['CDE Compliance Percentage', `${summary.compliancePercent}%`],
  ]
    .map(([k, val]) => `<tr>${td(k, '#f4f7fb')}${td(val)}</tr>`)
    .join('');

  const verificationHeaders = [
    'Document Number',
    'Description',
    'Discipline / Originator',
    'MIDP Status',
    'MIDP Revision',
    'CDE Verification Status',
    'PW Document Number',
    'PW Revision',
    'PW Suitability',
    'PW Workflow State',
    'PW Folder Location',
    'Last Synced',
    'Notes',
  ];

  const verificationRows = project.rows
    .map((r) => {
      const v = verifications[r._id];
      const doc = v?.matchedDoc;
      return `<tr>${[
        r.documentNumber,
        r.description,
        r.originator,
        r.status,
        r.revision || r.revisionIssued,
        v?.status || 'Awaiting Synchronisation',
        doc?.documentNumber || '',
        doc?.revision || doc?.version || '',
        doc?.suitabilityStatus || '',
        doc?.workflowState || '',
        doc?.folderLocation || '',
        doc?.lastSyncedAt || r.cdeLastSyncedAt || '',
        v?.notes || '',
      ]
        .map((c) => td(c))
        .join('')}</tr>`;
    })
    .join('');

  const unlistedHeaders = [
    'PW Document Number',
    'Document Name',
    'File Name',
    'Revision',
    'Suitability Status',
    'Workflow State',
    'Folder Location',
    'Modified By',
    'Modified Date',
    'File Availability',
    'ProjectWise Link',
  ];

  const unlistedRows = unlistedDocs
    .map(
      (d) =>
        `<tr>${[
          d.documentNumber,
          d.documentName,
          d.fileName,
          d.revision || d.version,
          d.suitabilityStatus,
          d.workflowState,
          d.folderLocation,
          d.modifiedBy,
          d.modifiedDate,
          d.fileAvailability,
          d.projectWiseLink,
        ]
          .map((c) => td(c))
          .join('')}</tr>`
    )
    .join('');

  const html = `
<html xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;font-size:12px;">
  <h2>ProjectWise CDE Compliance &amp; Discrepancy Report — ${esc(project.code)}</h2>
  <table><thead><tr>${th('Compliance Metric')}${th('Value')}</tr></thead><tbody>${kpiRows}</tbody></table>
  <br/>
  <h3>MIDP / TIDP Verification Register</h3>
  <table><thead><tr>${verificationHeaders.map(th).join('')}</tr></thead><tbody>${verificationRows}</tbody></table>
  <br/>
  <h3>ProjectWise Documents Not Listed in MIDP (${unlistedDocs.length})</h3>
  <table><thead><tr>${unlistedHeaders.map(th).join('')}</tr></thead><tbody>${unlistedRows}</tbody></table>
</body>
</html>`.trim();

  const dateTag = new Date().toISOString().slice(0, 10);
  downloadFile(
    `${project.code || 'MIDP'}_CDE_Compliance_${dateTag}.xls`,
    '\uFEFF' + html,
    'application/vnd.ms-excel;charset=utf-8'
  );
}
