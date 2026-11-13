import React, { useRef } from 'react';
import {
  Deliverable,
  FIELDS,
  NAMING_KEYS,
  NamingKey,
  OPTIONS,
  Project,
} from '../types';
import { codesFor } from '../utils/helpers';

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
  onOpenBuilder: (rowId: string) => void;
  onDeleteRow: (rowId: string) => void;
  canEdit?: boolean;
  canDelete?: boolean;
}

export const SpreadsheetGrid: React.FC<SpreadsheetGridProps> = ({
  project,
  filteredRows,
  onUpdateCell,
  onOpenBuilder,
  onDeleteRow,
  canEdit = true,
  canDelete = true,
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

  return (
    <div className="overflow-auto bg-white border border-[#d9e2ed] border-t-0 max-h-[65vh] min-h-[300px] shadow-sm relative">
      <table className="border-collapse border-spacing-0 table-fixed min-w-[2300px] w-full text-[12px]">
        <colgroup>
          <col style={{ width: '45px' }} />
          {FIELDS.map((f) => (
            <col key={f[0]} style={{ width: `${f[2]}px` }} />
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
            <th className="bg-[#eaf0f8] text-[#344a64] font-bold sticky top-0 z-20 text-center px-2 py-2.5 border-r border-b border-[#e1e8f0] whitespace-nowrap select-none">
              ACTION
            </th>
          </tr>
        </thead>

        <tbody>
          {filteredRows.length === 0 ? (
            <tr>
              <td
                colSpan={FIELDS.length + 2}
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
                  const isDocNo = key === 'documentNumber';
                  const val = r[key] ?? '';

                  return (
                    <td
                      key={key}
                      className={`p-0 border-r border-b border-[#e1e8f0] h-[38px] align-middle ${
                        isNaming ? 'bg-[#f5faff]' : ''
                      }`}
                    >
                      {isNaming ? (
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
                        <div className="flex items-center h-[37px] px-1 group/url">
                          <input
                            type="text"
                            value={val}
                            aria-label={label}
                            readOnly={!canEdit}
                            placeholder="https://... or pw://"
                            title={
                              !canEdit
                                ? 'You do not have permission to edit deliverables'
                                : undefined
                            }
                            onFocus={() => canEdit && captureFocus(r._id, key, val)}
                            onChange={(e) =>
                              canEdit && onUpdateCell(r._id, key, e.target.value, false)
                            }
                            onBlur={(e) =>
                              canEdit && commitInputBlur(r._id, key, e.target.value)
                            }
                            className={`flex-1 h-full block border border-transparent bg-transparent outline-none rounded-none px-1.5 text-[#263449] font-mono text-[11px] focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] truncate ${
                              !canEdit ? 'cursor-default opacity-80' : ''
                            }`}
                          />
                          {Boolean(val) && (
                            <a
                              href={String(val)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-1.5 py-0.5 ml-1 text-[10px] bg-[#eaf3fc] hover:bg-[#d8eafc] text-[#1c5580] border border-[#bdd7ee] rounded font-bold transition-colors cursor-pointer flex items-center gap-0.5 whitespace-nowrap shadow-xs"
                              title={`Open in Bentley ProjectWise: ${String(val)}`}
                            >
                              <span>PW ↗</span>
                            </a>
                          )}
                        </div>
                      ) : (
                        <input
                          type={kind === 'date' ? 'date' : 'text'}
                          value={val}
                          aria-label={label}
                          readOnly={isDocNo || !canEdit}
                          title={
                            isDocNo
                              ? 'Automatically generated from the nine dropdowns'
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
                          onBlur={(e) =>
                            !isDocNo &&
                            canEdit &&
                            commitInputBlur(r._id, key, e.target.value)
                          }
                          className={`w-full h-[37px] block border border-transparent bg-transparent outline-none rounded-none px-2 py-1 text-[#263449] focus:bg-[#eef6ff] focus:border-[#237dca] focus:ring-1 focus:ring-[#237dca] ${
                            isDocNo
                              ? 'font-bold text-[#135681] font-mono cursor-default bg-[#f5faff]'
                              : !canEdit
                              ? 'cursor-default opacity-80'
                              : ''
                          }`}
                        />
                      )}
                    </td>
                  );
                })}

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
