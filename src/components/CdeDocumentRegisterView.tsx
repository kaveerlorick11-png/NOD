import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FileCheck2,
  RefreshCw,
  Search,
  Settings,
} from 'lucide-react';
import {
  CdeDeliverableVerification,
  CdeIntegrationConfig,
  Project,
  PwDocument,
} from '../types';
import { CDE_STATUS_META } from '../utils/cdeVerification';

interface CdeDocumentRegisterViewProps {
  project: Project;
  cdeConfig: CdeIntegrationConfig | null;
  pwDocs: PwDocument[];
  verifications: Record<string, CdeDeliverableVerification>;
  canManage: boolean;
  isSyncing: boolean;
  onSyncDocuments: () => void;
  onGoToSettings: () => void;
}

const PAGE_SIZE = 25;

export const CdeDocumentRegisterView: React.FC<CdeDocumentRegisterViewProps> = ({
  project,
  cdeConfig,
  pwDocs,
  verifications,
  canManage,
  isSyncing,
  onSyncDocuments,
  onGoToSettings,
}) => {
  const [search, setSearch] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('');
  const [workflowFilter, setWorkflowFilter] = useState('');
  const [envFilter, setEnvFilter] = useState('');
  const [matchFilter, setMatchFilter] = useState<
    '' | 'matched' | 'discrepancy' | 'unlisted'
  >('');
  const [page, setPage] = useState(1);

  const matchedGuids = useMemo(() => {
    const map = new Map<string, CdeDeliverableVerification>();
    for (const v of Object.values(verifications)) {
      if (v.matchedDoc) {
        map.set(v.matchedDoc.documentGuid || v.matchedDoc.id, v);
      }
    }
    return map;
  }, [verifications]);

  const workflowOptions = useMemo(
    () => Array.from(new Set(pwDocs.map((d) => d.workflowState).filter(Boolean))).sort(),
    [pwDocs]
  );

  const envOptions = useMemo(
    () => Array.from(new Set(pwDocs.map((d) => d.environment).filter(Boolean))).sort(),
    [pwDocs]
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pwDocs.filter((d) => {
      if (availabilityFilter && d.fileAvailability !== availabilityFilter) return false;
      if (workflowFilter && d.workflowState !== workflowFilter) return false;
      if (envFilter && d.environment !== envFilter) return false;

      const verif = matchedGuids.get(d.documentGuid || d.id);
      if (matchFilter === 'unlisted' && verif) return false;
      if (matchFilter === 'matched' && (!verif || verif.status !== 'Matched')) return false;
      if (matchFilter === 'discrepancy' && (!verif || verif.status === 'Matched')) return false;

      if (!q) return true;
      return (
        d.documentNumber.toLowerCase().includes(q) ||
        d.documentName.toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.folderLocation.toLowerCase().includes(q) ||
        d.originator.toLowerCase().includes(q) ||
        d.discipline.toLowerCase().includes(q)
      );
    });
  }, [pwDocs, search, availabilityFilter, workflowFilter, envFilter, matchFilter, matchedGuids]);

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageDocs = filteredDocs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const isConfigured = Boolean(cdeConfig?.enabled && cdeConfig?.serverUrl);

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-5 space-y-4 rounded-b-[8px] shadow-sm">
      <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
        <div>
          <h2 className="text-[18px] font-bold text-[#14253d] m-0 flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#2366a4]" />
            <span>CDE Document Register — {project.code}</span>
          </h2>
          <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
            Synchronised ProjectWise WSG documents ({pwDocs.length} record
            {pwDocs.length === 1 ? '' : 's'}). Deduplicated by unique ProjectWise document GUID.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canManage && isConfigured && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={onSyncDocuments}
              className="bg-[#2366a4] hover:enabled:bg-[#194f82] text-white border border-[#2366a4] disabled:opacity-55 rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Synchronising...' : 'Sync Documents'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoToSettings}
            className="bg-white hover:bg-[#edf6ff] text-[#205a87] border border-[#b5d5ef] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>CDE Settings</span>
          </button>
        </div>
      </div>

      {!isConfigured ? (
        <div className="p-6 bg-[#fff8e7] border border-[#eec772] rounded-[8px] flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <div className="text-[14px] font-bold text-[#855400] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Configuration Required — ProjectWise WSG Not Connected</span>
            </div>
            <p className="text-[12px] text-[#6c4b12] m-0">
              Configure the ProjectWise Web Services Gateway URL, Repository ID, and credentials
              under Administration Settings → CDE Integrations to synchronise live ProjectWise
              documents.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToSettings}
            className="bg-[#2366a4] hover:bg-[#194f82] text-white border-0 rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Open CDE Integration Settings
          </button>
        </div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-[360px]">
          <Search className="w-3.5 h-3.5 text-[#7d8fa2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search doc number, file name, folder..."
            className="w-full h-[34px] border border-[#cbd6e4] rounded-[6px] pl-8 pr-3 text-[12px] bg-white text-[#14253d]"
          />
        </div>

        <select
          value={availabilityFilter}
          onChange={(e) => {
            setAvailabilityFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by File Availability"
          className="h-[34px] border border-[#cbd6e4] rounded-[6px] px-2.5 text-[12px] bg-white text-[#14253d]"
        >
          <option value="">All Availability</option>
          <option value="Available">Available</option>
          <option value="Placeholder">Placeholder</option>
          <option value="Missing">Missing</option>
        </select>

        <select
          value={workflowFilter}
          onChange={(e) => {
            setWorkflowFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by Workflow State"
          className="h-[34px] border border-[#cbd6e4] rounded-[6px] px-2.5 text-[12px] bg-white text-[#14253d]"
        >
          <option value="">All Workflow States</option>
          {workflowOptions.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>

        <select
          value={envFilter}
          onChange={(e) => {
            setEnvFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by Environment"
          className="h-[34px] border border-[#cbd6e4] rounded-[6px] px-2.5 text-[12px] bg-white text-[#14253d]"
        >
          <option value="">All Environments</option>
          {envOptions.map((env) => (
            <option key={env} value={env}>
              {env}
            </option>
          ))}
        </select>

        <select
          value={matchFilter}
          onChange={(e) => {
            setMatchFilter(e.target.value as typeof matchFilter);
            setPage(1);
          }}
          aria-label="Filter by MIDP Verification"
          className="h-[34px] border border-[#cbd6e4] rounded-[6px] px-2.5 text-[12px] bg-white text-[#14253d]"
        >
          <option value="">All MIDP Matches</option>
          <option value="matched">Matched in MIDP</option>
          <option value="discrepancy">Discrepancy with MIDP</option>
          <option value="unlisted">Not Listed in MIDP</option>
        </select>
      </div>

      {/* Document Table */}
      <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px]">
        <table className="w-full border-collapse text-left text-[12px] min-w-[1400px]">
          <thead className="bg-[#eaf0f8] text-[#344a64] font-bold border-b border-[#dce6f2]">
            <tr>
              <th className="py-2.5 px-3">PW Document No.</th>
              <th className="py-2.5 px-3">Document Name / File</th>
              <th className="py-2.5 px-3">Rev / Ver</th>
              <th className="py-2.5 px-3">Suitability</th>
              <th className="py-2.5 px-3">Workflow State</th>
              <th className="py-2.5 px-3">Type / Originator</th>
              <th className="py-2.5 px-3">Environment</th>
              <th className="py-2.5 px-3">Folder Location</th>
              <th className="py-2.5 px-3">Availability</th>
              <th className="py-2.5 px-3">MIDP Verification</th>
              <th className="py-2.5 px-3">Modified</th>
              <th className="py-2.5 px-3 text-center">Link</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf2f7]">
            {pageDocs.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-10 text-center text-[#6c7e90] text-[13px]">
                  {pwDocs.length === 0
                    ? 'No ProjectWise documents have been synchronised for this project yet.'
                    : 'No ProjectWise documents match your active filters.'}
                </td>
              </tr>
            ) : (
              pageDocs.map((doc) => {
                const verif = matchedGuids.get(doc.documentGuid || doc.id);
                const statusKey = verif ? verif.status : 'Not Listed in MIDP';
                const meta = CDE_STATUS_META[statusKey];
                const availCls =
                  doc.fileAvailability === 'Available'
                    ? 'bg-[#eefaf4] text-[#146445] border-[#9fd8b9]'
                    : doc.fileAvailability === 'Placeholder'
                    ? 'bg-[#edf6ff] text-[#1c5580] border-[#a5cbe9]'
                    : 'bg-[#fef2f2] text-[#9f1d28] border-[#f5b7be]';

                return (
                  <tr key={doc.id} className="hover:bg-[#f8fbff]">
                    <td className="py-2 px-3 font-mono font-bold text-[#135681] whitespace-nowrap">
                      {doc.documentNumber || '—'}
                    </td>
                    <td className="py-2 px-3 max-w-[260px]">
                      <div className="font-semibold text-[#14253d] truncate">
                        {doc.documentName || '—'}
                      </div>
                      <div className="text-[11px] font-mono text-[#6c7e90] truncate">
                        {doc.fileName || doc.description || doc.documentGuid}
                      </div>
                    </td>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">
                      {doc.revision || '—'} {doc.version ? `(${doc.version})` : ''}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">{doc.suitabilityStatus || '—'}</td>
                    <td className="py-2 px-3 whitespace-nowrap">{doc.workflowState || '—'}</td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {[doc.documentType, doc.originator, doc.discipline]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">{doc.environment || '—'}</td>
                    <td
                      className="py-2 px-3 font-mono text-[11px] text-[#475e77] max-w-[230px] truncate"
                      title={doc.folderLocation}
                    >
                      {doc.folderLocation || '—'}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-bold ${availCls}`}
                      >
                        {doc.fileAvailability}
                      </span>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        <span aria-hidden="true">{meta.glyph}</span>
                        <span>{meta.label}</span>
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[#52657a] whitespace-nowrap">
                      <div>{doc.modifiedBy || '—'}</div>
                      <div className="tabular-nums">
                        {doc.modifiedDate ? new Date(doc.modifiedDate).toLocaleDateString() : '—'}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      {doc.projectWiseLink ? (
                        <a
                          href={doc.projectWiseLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#eaf3fc] hover:bg-[#d8eafc] text-[#1c5580] border border-[#bdd7ee] text-[10px] font-bold"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-[12px] text-[#52657a]">
          <span className="tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredDocs.length)} of {filteredDocs.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 border border-[#cbd6e4] rounded bg-white disabled:opacity-45 font-bold cursor-pointer"
            >
              Prev
            </button>
            <span className="px-2 font-bold tabular-nums">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 border border-[#cbd6e4] rounded bg-white disabled:opacity-45 font-bold cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
