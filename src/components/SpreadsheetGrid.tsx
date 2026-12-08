import React, { useRef } from 'react';
import { ExternalLink, Loader2, Upload } from 'lucide-react';
import {
  CdeDeliverableVerification,
  Deliverable,
  FIELDS,
  NAMING_KEYS,
  NamingKey,
  OPTIONS,
  Project,
} from '../types';
import { codesFor } from '../utils/helpers';
import { CDE_STATUS_META } from '../utils/cdeVerification';
import {
  CORK_DOCKLANDS_SPEC,
  NATIONAL_ANNEX_SPEC,
  isCorkDocklandsStandard,
  isNationalAnnexStandard,
} from '../utils/informationStandards';
import { openProtectedR2File } from '../services/authClient';

interface SpreadsheetGridProps {
  project: Project;
  filteredRows: Deliverable[];
  totalRowsCount: number;
  activeTab: string;
  onUpdateCell: (
    rowId: string,
    key: keyof Deliverable,
    value: string,
    commitAudit?: boolean,
    previousValue?: string
  ) => void;
  onUploadDeliverableFile?: (rowId: string, file: File) => Promise<void>;
  uploadingRowId?: string | null;
  onOpenBuilder: (rowId: string) => void;
  onDeleteRow: (rowId: string) => void;
  canEdit?: boolean;
  canDelete?: boolean;
  cdeVerificationByRowId?: Record<string, CdeDeliverableVerification>;
  showCdeColumns?: boolean;
}

const CDE_VERIFICATION_COLUMNS: ReadonlyArray<{ key: string; label: string; width: number }> = [
  { key: 'cdeStatus', label: 'CDE VERIFICATION STATUS', width: 195 },
  { key: 'pwDocNo', label: 'PROJECTWISE DOCUMENT NUMBER', width: 250 },
  { key: 'pwRev', label: 'PROJECTWISE REVISION', width: 165 },
  { key: 'pwSuitability', label: 'PROJECTWISE SUITABILITY STATUS', width: 205 },
  { key: 'pwWorkflow', label: 'PROJECTWISE WORKFLOW STATE', width: 195 },
  { key: 'pwFolder', label: 'PROJECTWISE FOLDER LOCATION', width: 245 },
  { key: 'pwLastSync', label: 'LAST CDE SYNCHRONISATION', width: 185 },
  { key: 'pwOpenLink', label: 'OPEN IN PROJECTWISE', width: 155 },
];

export const SpreadsheetGrid: React.FC<SpreadsheetGridProps> = ({
  project,
  filteredRows,
  onUpdateCell,
  onUploadDeliverableFile,
  uploadingRowId,
  onOpenBuilder,
  onDeleteRow,
  canEdit = true,
  canDelete = true,
  cdeVerificationByRowId,
  showCdeColumns = true,
}) => {
  const focusSnapshotRef = useRef<{ rowId: string; key: string; value: string } | null>(null);

  const captureFocus = (rowId: string, key: keyof Deliverable, currentVal: unknown) => {
    focusSnapshotRef.current = {
      rowId,
      key: String(key),
      value: String(currentVal ?? ''),
    };
  };

  const commitInputBlur = (rowId: string, key: keyof Deliverable, newValue: string) => {
    const snap = focusSnapshotRef.current;
    const prevVal =
      snap && snap.rowId === rowId && snap.key === String(key)
        ? snap.value
        : undefined;
    focusSnapshotRef.current = null;
    onUpdateCell(rowId, key, newValue, true, prevVal);
  };

  const isCorkStandard = isCorkDocklandsStandard(project.standard);
  const isNationalAnnex = !isCorkStandard && isNationalAnnexStandard(project.standard);

  const totalColCount =
    FIELDS.length + 2 + (showCdeColumns ? CDE_VERIFICATION_COLUMNS.length : 0);

  return (
    <div className="overflow-auto bg-white border border-[#d9e2ed] border-t-0 max-h-[65vh] min-h-[300px] shadow-sm relative">
      {isNationalAnnex && (
        <datalist id="na-revision-codes">
          {NATIONAL_ANNEX_SPEC.revisionCodes.map((rev) => (
            <option key={rev} value={rev} />
          ))}
        </datalist>
      )}
      <table
        className={`border-collapse border-spacing-0 table-fixed w-full text-[12px] ${
          showCdeColumns ? 'min-w-[3900px]' : 'min-w-[2300px]'
        }`}
      >
        <colgroup>
          <col style={{ width: '45px' }} />
          {FIELDS.map((f) => (
            <col key={f[0]} style={{ width: `${f[2]}px` }} />
          ))}
          {showCdeColumns &&
            CDE_VERIFICATION_COLUMNS.map((c) => (
              <col key={c.key} style={{ width: `${c.width}px` }} />
            ))}
          <col style={{ width: '118px' }} />
        </colgroup>

        <thead>
          <tr>
            <th className="bg-[#eaf0f8] text-[#344a64] font-bold sticky top-0 left-0 z-30 text-center p-2 border-r border-b border-[#e1e8f0] w-[45px] select-none">
              #
            </th>
            {FIELDS.map(([, label]) => (
              <th
                key={label}
                className="bg-[#eaf0f8] text-[#344a64] font-bold sticky top-0 z-20 text-left px-2 py-2.5 border-r border-b border-[#e1e8f0] whitespace-nowrap select-none tracking-tight"
              >
                {label}
              </th>
            ))}
            {showCdeColumns &&
              CDE_VERIFICATION_COLUMNS.map((c) => (
                <th
                  key={c.key}
                  className="bg-[#dfeaf6] text-[#18385c] font-bold sticky top-0 z-20 text-left px-2 py-2.5 border-r border-b border-[#cbd8e8] whitespace-nowrap select-none tracking-tight"
                >
                  {c.label}
                </th>
              ))}
            <th className="bg-[#eaf0f8] text-[#344a64] font-bold sticky top-0 z-20 text-center px-2 py-2.5 border-r border-b border-[#e1e8f0] whitespace-nowrap select-none">
              ACTION
            </th>
          </tr>
        </thead>

        <tbody>
          {filteredRows.length === 0 ? (
            <tr>
              <td
                colSpan={totalColCount}
                className="text-center py-12 text-[#6c7e90] text-[13px] bg-white"
              >
                No deliverables match the active filter criteria. Click &quot;Clear Filters&quot; or
                add a deliverable.
              </td>
            </tr>
          ) : (
            filteredRows.map((r, i) => (
              <tr
                key={r._id}
                className="hover:bg-[#f8fbff] transition-colors group"
                data-id={r._id}
              >
                {/* Sticky row index */}
                <td className="bg-[#f1f5fa] text-center text-[#7d8fa2] font-bold sticky left-0 z-10 w-[45px] border-r border-b border-[#e1e8f0] h-[38px] select-none">
                  {i + 1}
                </td>

                {/* Data columns */}
                {FIELDS.map(([key, label, , kind]) => {
                  const isNaming = NAMING_KEYS.includes(key as NamingKey);
                  const isManualNumber = key === 'number';
                  const isNamingDropdown = isNaming && !isManualNumber;
                  const isDocNo = key === 'documentNumber';
                  const val = r[key] ?? '';

                  const isCorkPurpose = isCorkStandard && key === 'purposeCode';
                  const isNationalAnnexStatus = isNationalAnnex && key === 'purposeCode';
                  const isCorkAcceptance = isCorkStandard && key === 'acceptanceCode';
                  const isCorkRevision = isCorkStandard && key === 'revision';
                  const isNationalAnnexRevision = isNationalAnnex && key === 'revision';

                  return (
                    <td
                      key={key}
                      className={`p-0 border-r border-b border-[#e1e8f0] h-[38px] align-middle ${
                        isNaming ? 'bg-[#f5faff]' : ''
                      }`}
                    >
                      {isNamingDropdown ? (
                        <select
                          value={val}
                          aria-label={label}
                          disabled={!canEdit}
                          title={
                            !canEdit
                              ? 'You do not have permission to edit deliverables'
                              : `Select ${label}; edit options via Manage Naming Dropdowns`
                          }
                          onChange={(e) =>
                            canEdit &&
                            onUpdateCell(r._id, key, e.target.value, true, String(val))
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] font-medium focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                          }`}
                        >
                          <option value="">— Select —</option>
                          {codesFor(project, key as NamingKey, String(val)).map((code) => (
                            <option key={code} value={code}>
                              {code}
                            </option>
                          ))}
                        </select>
                      ) : isCorkPurpose ? (
                        <select
                          value={val}
                          aria-label={label}
                          disabled={!canEdit}
                          title={
                            !canEdit
                              ? 'You do not have permission to edit deliverables'
                              : 'Select Cork Docklands Purpose Code (P1–P10)'
                          }
                          onChange={(e) =>
                            canEdit &&
                            onUpdateCell(r._id, key, e.target.value, true, String(val))
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] font-medium focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                          }`}
                        >
                          <option value="">—</option>
                          {CORK_DOCKLANDS_SPEC.purposeCodes.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.code} — {item.description}
                            </option>
                          ))}
                          {Boolean(val) &&
                            !CORK_DOCKLANDS_SPEC.purposeCodes.some(
                              (item) => item.code === String(val)
                            ) && (
                              <option value={String(val)}>{String(val)}</option>
                            )}
                        </select>
                      ) : isNationalAnnexStatus ? (
                        <select
                          value={val}
                          aria-label={label}
                          disabled={!canEdit}
                          title={
                            !canEdit
                              ? 'You do not have permission to edit deliverables'
                              : 'Select ISO 19650-2 National Annex Status Code (S0–S5, A1–A5)'
                          }
                          onChange={(e) =>
                            canEdit &&
                            onUpdateCell(r._id, key, e.target.value, true, String(val))
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] font-medium focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                          }`}
                        >
                          <option value="">—</option>
                          {NATIONAL_ANNEX_SPEC.statusCodes.map((item) => (
                            <option
                              key={item.code}
                              value={item.code}
                              title={`${item.description} · Revision: ${item.revisionRule}`}
                            >
                              {item.code} — {item.shortLabel}
                            </option>
                          ))}
                          {Boolean(val) &&
                            !NATIONAL_ANNEX_SPEC.statusCodes.some(
                              (item) => item.code === String(val)
                            ) && (
                              <option value={String(val)}>{String(val)}</option>
                            )}
                        </select>
                      ) : isCorkAcceptance ? (
                        <select
                          value={val}
                          aria-label={label}
                          disabled={!canEdit}
                          title={
                            !canEdit
                              ? 'You do not have permission to edit deliverables'
                              : 'Select Cork Docklands Acceptance Code (S, A, B, C, D)'
                          }
                          onChange={(e) =>
                            canEdit &&
                            onUpdateCell(r._id, key, e.target.value, true, String(val))
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] font-medium focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                          }`}
                        >
                          <option value="">—</option>
                          {CORK_DOCKLANDS_SPEC.acceptanceCodes.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.code} — {item.description}
                            </option>
                          ))}
                          {Boolean(val) &&
                            !CORK_DOCKLANDS_SPEC.acceptanceCodes.some(
                              (item) => item.code === String(val)
                            ) && (
                              <option value={String(val)}>{String(val)}</option>
                            )}
                        </select>
                      ) : OPTIONS[kind as keyof typeof OPTIONS] ? (
                        <select
                          value={val}
                          aria-label={label}
                          disabled={!canEdit}
                          title={
                            !canEdit
                              ? 'You do not have permission to edit deliverables'
                              : undefined
                          }
                          onChange={(e) =>
                            canEdit &&
                            onUpdateCell(r._id, key, e.target.value, true, String(val))
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                          }`}
                        >
                          {Array.from(
                            new Set([...OPTIONS[kind as keyof typeof OPTIONS], String(val)])
                          ).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt || '—'}
                            </option>
                          ))}
                        </select>
                      ) : kind === 'url' ? (
                        <div className="flex items-center h-[37px] px-1 gap-1 group/url">
                          <input
                            type="text"
                            value={val}
                            aria-label={label}
                            readOnly={!canEdit}
                            placeholder="https://... or upload file"
                            title={
                              !canEdit
                                ? 'You do not have permission to edit deliverables'
                                : r.attachmentName
                                ? `Uploaded: ${r.attachmentName}`
                                : undefined
                            }
                            onFocus={() => canEdit && captureFocus(r._id, key, val)}
                            onChange={(e) =>
                              canEdit && onUpdateCell(r._id, key, e.target.value, false)
                            }
                            onBlur={(e) =>
                              canEdit && commitInputBlur(r._id, key, e.target.value)
                            }
                            className={`flex-1 min-w-0 h-full block border border-transparent bg-transparent outline-none rounded-none px-1.5 text-[#263449] font-mono text-[11px] focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] truncate ${
                              !canEdit ? 'cursor-default opacity-80' : ''
                            }`}
                          />
                          {canEdit && onUploadDeliverableFile && (
                            <label
                              title={
                                uploadingRowId === r._id
                                  ? 'Uploading to Cloudflare R2 Storage...'
                                  : 'Upload deliverable document to Cloudflare R2 Storage'
                              }
                              className={`px-1.5 py-0.5 text-[10px] rounded border font-bold inline-flex items-center gap-0.5 shrink-0 transition-colors ${
                                uploadingRowId === r._id
                                  ? 'bg-[#f1f5fa] text-[#6c7e90] border-[#cbd6e4] cursor-wait'
                                  : 'bg-white hover:bg-[#edf6ff] text-[#2366a4] border-[#cbd6e4] cursor-pointer'
                              }`}
                            >
                              {uploadingRowId === r._id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Upload className="w-3 h-3" />
                              )}
                              <input
                                type="file"
                                disabled={uploadingRowId === r._id}
                                accept=".pdf,.dwg,.dxf,.ifc,.rvt,.rfa,.nwd,.nwc,.dgn,.doc,.docx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg,.webp,.zip"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (file) {
                                    void onUploadDeliverableFile(r._id, file);
                                  }
                                }}
                                className="hidden"
                              />
                            </label>
                          )}
                          {Boolean(val) && (
                            <a
                              href={String(val)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                const urlStr = String(val);
                                if (urlStr.startsWith('/api/files/')) {
                                  e.preventDefault();
                                  void openProtectedR2File(urlStr, r.attachmentName || 'document');
                                }
                              }}
                              className="px-1.5 py-0.5 text-[10px] bg-[#eaf3fc] hover:bg-[#d8eafc] text-[#1c5580] border border-[#bdd7ee] rounded font-bold transition-colors cursor-pointer flex items-center gap-0.5 whitespace-nowrap shadow-xs shrink-0"
                              title={
                                r.attachmentName && val === r.attachmentUrl
                                  ? `Open Cloudflare R2 file: ${r.attachmentName}`
                                  : `Open CDE link: ${String(val)}`
                              }
                            >
                              <span>
                                {r.attachmentName && val === r.attachmentUrl ? 'File ↗' : 'PW ↗'}
                              </span>
                            </a>
                          )}
                        </div>
                      ) : (
                        <input
                          type={kind === 'date' ? 'date' : 'text'}
                          value={val}
                          aria-label={label}
                          list={isNationalAnnexRevision ? 'na-revision-codes' : undefined}
                          placeholder={
                            isManualNumber
                              ? isNationalAnnex
                                ? 'e.g. 03001'
                                : 'e.g. 00001'
                              : isCorkRevision
                              ? '0'
                              : isNationalAnnexRevision
                              ? 'P01 / P01.01'
                              : undefined
                          }
                          readOnly={isDocNo || !canEdit}
                          title={
                            isDocNo
                              ? 'Automatically generated from the naming containers'
                              : isManualNumber && canEdit
                              ? isCorkStandard
                                ? 'Enter Stage (00–06) + Series (000–900) number manually (e.g. 03101)'
                                : isNationalAnnex
                                ? 'Enter Stage (00–12) + sequential number manually (e.g. 03001)'
                                : 'Enter number manually (e.g. 00001)'
                              : isCorkRevision && canEdit
                              ? CORK_DOCKLANDS_SPEC.revisionNotes
                              : isNationalAnnexRevision && canEdit
                              ? NATIONAL_ANNEX_SPEC.revisionNotes
                              : !canEdit
                              ? 'You do not have permission to edit deliverables'
                              : undefined
                          }
                          onFocus={() =>
                            !isDocNo && canEdit && captureFocus(r._id, key, val)
                          }
                          onChange={(e) =>
                            canEdit && onUpdateCell(r._id, key, e.target.value, false)
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !isDocNo && canEdit) {
                              e.currentTarget.blur();
                            }
                          }}
                          onBlur={(e) =>
                            !isDocNo &&
                            canEdit &&
                            commitInputBlur(
                              r._id,
                              key,
                              isManualNumber ? e.target.value.trim() : e.target.value
                            )
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            isDocNo
                              ? 'font-bold text-[#135681] font-mono cursor-default bg-[#f5faff]'
                              : isManualNumber
                              ? `font-medium font-mono ${!canEdit ? 'cursor-default opacity-80' : ''}`
                              : !canEdit
                              ? 'cursor-default opacity-80'
                              : ''
                          }`}
                        />
                      )}
                    </td>
                  );
                })}

                {showCdeColumns &&
                  (() => {
                    const verif = cdeVerificationByRowId?.[r._id];
                    const cdeStatus = verif?.status || 'Awaiting Synchronisation';
                    const meta = CDE_STATUS_META[cdeStatus];
                    const pwDoc = verif?.matchedDoc;
                    const pwLink = pwDoc?.projectWiseLink || r.cdeDocumentUrl || '';
                    const lastSyncRaw = pwDoc?.lastSyncedAt || r.cdeLastSyncedAt || '';
                    const lastSyncFmt = lastSyncRaw
                      ? new Date(lastSyncRaw).toLocaleString()
                      : '—';

                    return (
                      <>
                        <td
                          className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle bg-[#fafcff]"
                          title={verif?.notes || meta.label}
                        >
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border text-[10px] font-bold whitespace-nowrap ${meta.badgeClass}`}
                          >
                            <span aria-hidden="true">{meta.glyph}</span>
                            <span>{meta.label}</span>
                          </span>
                        </td>
                        <td className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle font-mono text-[11px] text-[#18385c] bg-[#fafcff] truncate">
                          {pwDoc?.documentNumber || '—'}
                        </td>
                        <td className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle font-mono text-[11px] text-[#263449] bg-[#fafcff] truncate">
                          {pwDoc ? pwDoc.revision || pwDoc.version || '—' : '—'}
                        </td>
                        <td className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle text-[#263449] bg-[#fafcff] truncate">
                          {pwDoc?.suitabilityStatus || '—'}
                        </td>
                        <td className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle text-[#263449] bg-[#fafcff] truncate">
                          {pwDoc?.workflowState || '—'}
                        </td>
                        <td
                          className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle font-mono text-[11px] text-[#475e77] bg-[#fafcff] truncate"
                          title={pwDoc?.folderLocation || ''}
                        >
                          {pwDoc?.folderLocation || '—'}
                        </td>
                        <td className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle text-[11px] text-[#52657a] bg-[#fafcff] tabular-nums truncate">
                          {lastSyncFmt}
                        </td>
                        <td className="px-2 border-r border-b border-[#e1e8f0] h-[38px] align-middle text-center bg-[#fafcff]">
                          {pwLink ? (
                            <a
                              href={pwLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                if (pwLink.startsWith('/api/files/')) {
                                  e.preventDefault();
                                  void openProtectedR2File(pwLink, r.attachmentName || 'document');
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#eaf3fc] hover:bg-[#d8eafc] text-[#1c5580] border border-[#bdd7ee] text-[10px] font-bold whitespace-nowrap"
                              title={`Open in ProjectWise: ${pwLink}`}
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-[#94a3b8]">—</span>
                          )}
                        </td>
                      </>
                    );
                  })()}

                {/* Actions column */}
                <td className="p-0 border-r border-b border-[#e1e8f0] h-[38px] align-middle text-center whitespace-nowrap px-1">
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => canEdit && onOpenBuilder(r._id)}
                      className="text-[11px] px-2 py-1 bg-[#edf6ff] border border-[#b5d5ef] text-[#205a87] hover:enabled:bg-[#dceefa] disabled:opacity-45 disabled:cursor-not-allowed rounded font-bold cursor-pointer transition-colors"
                      title={
                        canEdit
                          ? 'Open Document Number Builder for this row'
                          : 'Edit permission required'
                      }
                    >
                      Build No.
                    </button>
                    <button
                      type="button"
                      disabled={!canDelete}
                      onClick={() => canDelete && onDeleteRow(r._id)}
                      aria-label="Delete row"
                      className="text-[#a53e46] hover:enabled:bg-[#ffeeee] disabled:opacity-35 disabled:cursor-not-allowed p-1 px-1.5 rounded border-0 bg-transparent cursor-pointer font-bold transition-colors"
                      title={
                        canDelete
                          ? 'Delete deliverable'
                          : 'Remove Deliverables permission required'
                      }
                    >
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};
