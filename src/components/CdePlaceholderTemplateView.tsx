import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyPlus,
  ExternalLink,
  FolderPlus,
  Lock,
  Settings,
} from 'lucide-react';
import {
  CdeDeliverableVerification,
  CdeIntegrationConfig,
  Deliverable,
  Project,
  PwDocument,
  PwEnvironment,
  PwFolder,
  PwPlaceholderRequest,
  UserRole,
} from '../types';
import {
  createCdeFromTemplateWorkflow,
  createCdePlaceholderWorkflow,
} from '../services/projectwiseCdeService';

interface CdePlaceholderTemplateViewProps {
  project: Project;
  cdeConfig: CdeIntegrationConfig | null;
  rows: Deliverable[];
  pwDocs: PwDocument[];
  pwFolders: PwFolder[];
  pwEnvironments: PwEnvironment[];
  placeholderRequests: PwPlaceholderRequest[];
  verifications: Record<string, CdeDeliverableVerification>;
  initialDestinationFolderGuid?: string;
  actorUid: string;
  actorEmail: string;
  userRole: UserRole;
  canWrite: boolean;
  onGoToSettings: () => void;
  onNotify: (message: string, tone: 'info' | 'warning' | 'success') => void;
}

export const CdePlaceholderTemplateView: React.FC<CdePlaceholderTemplateViewProps> = ({
  project,
  cdeConfig,
  rows,
  pwDocs,
  pwFolders,
  pwEnvironments,
  placeholderRequests,
  verifications,
  initialDestinationFolderGuid,
  actorUid,
  actorEmail,
  userRole,
  canWrite,
  onGoToSettings,
  onNotify,
}) => {
  const [mode, setMode] = useState<'placeholder' | 'template'>('placeholder');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [destFolderGuid, setDestFolderGuid] = useState(
    initialDestinationFolderGuid || cdeConfig?.rootFolderGuid || ''
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const [executing, setExecuting] = useState(false);

  // Template-based creation state
  const [templateFolderGuid, setTemplateFolderGuid] = useState('');
  const [templateDocumentGuid, setTemplateDocumentGuid] = useState('');
  const [newDocNumber, setNewDocNumber] = useState('');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [templateEnvName, setTemplateEnvName] = useState(cdeConfig?.environmentName || '');
  const [templateAttrValues, setTemplateAttrValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialDestinationFolderGuid) {
      setDestFolderGuid(initialDestinationFolderGuid);
    } else if (!destFolderGuid && cdeConfig?.rootFolderGuid) {
      setDestFolderGuid(cdeConfig.rootFolderGuid);
    }
  }, [initialDestinationFolderGuid, cdeConfig?.rootFolderGuid]);

  const existingPwDocNumbers = useMemo(() => {
    const set = new Set<string>();
    for (const d of pwDocs) {
      if (d.documentNumber) set.add(d.documentNumber.trim().toUpperCase());
    }
    return set;
  }, [pwDocs]);

  const candidateRows = useMemo(() => {
    return rows.filter((r) => {
      if (!r.documentNumber) return false;
      const st = verifications[r._id]?.status;
      return !st || st === 'Missing from CDE' || st === 'Awaiting Synchronisation';
    });
  }, [rows, verifications]);

  const selectedRows = useMemo(
    () => candidateRows.filter((r) => selectedRowIds.has(r._id)),
    [candidateRows, selectedRowIds]
  );

  const selectedFolderObj = useMemo(
    () => pwFolders.find((f) => f.folderGuid === destFolderGuid) || null,
    [pwFolders, destFolderGuid]
  );

  const templateDocsInFolder = useMemo(() => {
    if (!templateFolderGuid) return pwDocs;
    return pwDocs.filter((d) => d.folderGuid === templateFolderGuid);
  }, [pwDocs, templateFolderGuid]);

  const activeEnvAttributes = useMemo(() => {
    const matched = pwEnvironments.find(
      (e) =>
        e.environmentName.toLowerCase() === templateEnvName.toLowerCase() ||
        e.displayLabel.toLowerCase() === templateEnvName.toLowerCase()
    );
    return (matched?.attributes || []).filter((a) => !a.readOnly).slice(0, 8);
  }, [pwEnvironments, templateEnvName]);

  const templateDuplicateExists = useMemo(() => {
    const key = newDocNumber.trim().toUpperCase();
    return Boolean(key && existingPwDocNumbers.has(key));
  }, [newDocNumber, existingPwDocNumbers]);

  const toggleRowSelection = (id: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmPlaceholders = async () => {
    if (!cdeConfig || !cdeConfig.allowWriteBack || !canWrite) return;
    if (!destFolderGuid.trim()) {
      onNotify('Select or enter a Destination ProjectWise Folder GUID.', 'warning');
      return;
    }
    if (selectedRows.length === 0) return;

    setExecuting(true);
    let created = 0;
    let duplicates = 0;
    let failed = 0;

    try {
      for (const row of selectedRows) {
        const res = await createCdePlaceholderWorkflow({
          project,
          config: cdeConfig,
          deliverableId: row._id,
          documentNumber: row.documentNumber,
          documentName: row.description || row.documentNumber,
          description: row.description,
          destinationFolderGuid: destFolderGuid.trim(),
          destinationFolderPath: selectedFolderObj?.fullFolderPath || cdeConfig.rootFolder,
          attributes: {
            Discipline: row.projectRole || '',
            Originator: row.originator || '',
            Workstage: row.workstage || '',
            Revision: row.revision || '',
          },
          actorUid,
          actorEmail,
          userRole,
        });
        if (res.status === 'created') created += 1;
        else if (res.status === 'skipped_duplicate') duplicates += 1;
        else failed += 1;
      }

      setSelectedRowIds(new Set());
      setPreviewOpen(false);
      onNotify(
        `Placeholder run finished: ${created} created, ${duplicates} skipped (duplicate), ${failed} failed.`,
        failed > 0 ? 'warning' : 'success'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleConfirmTemplateCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdeConfig || !cdeConfig.allowTemplateCreation || !canWrite) return;
    if (!templateDocumentGuid || !destFolderGuid.trim() || !newDocNumber.trim()) {
      onNotify(
        'Select a template document, destination folder GUID, and new Document Number.',
        'warning'
      );
      return;
    }

    setExecuting(true);
    try {
      const res = await createCdeFromTemplateWorkflow({
        project,
        config: cdeConfig,
        templateFolderGuid: templateFolderGuid || undefined,
        templateDocumentGuid,
        destinationFolderGuid: destFolderGuid.trim(),
        destinationFolderPath: selectedFolderObj?.fullFolderPath || cdeConfig.rootFolder,
        newDocumentNumber: newDocNumber.trim(),
        newDocumentTitle: newDocTitle.trim() || newDocNumber.trim(),
        environmentName: templateEnvName.trim() || cdeConfig.environmentName,
        attributes: templateAttrValues,
        actorUid,
        actorEmail,
        userRole,
      });

      if (res.status === 'created') {
        setNewDocNumber('');
        setNewDocTitle('');
        setTemplateAttrValues({});
        onNotify(`Created ProjectWise document ${newDocNumber} from template.`, 'success');
      } else if (res.status === 'skipped_duplicate') {
        onNotify(
          `Skipped: ${newDocNumber} already exists in ProjectWise (${res.documentGuid || 'duplicate'}).`,
          'warning'
        );
      } else {
        onNotify(res.error || 'Template creation failed.', 'warning');
      }
    } finally {
      setExecuting(false);
    }
  };

  const writeBackEnabled = Boolean(cdeConfig?.enabled && cdeConfig?.allowWriteBack);
  const templateEnabled = Boolean(cdeConfig?.enabled && cdeConfig?.allowTemplateCreation);

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-5 space-y-5 rounded-b-[8px] shadow-sm">
      <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
        <div>
          <h2 className="text-[18px] font-bold text-[#14253d] m-0 flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-[#2366a4]" />
            <span>Placeholder &amp; Template Creation — {project.code}</span>
          </h2>
          <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
            Controlled ProjectWise WSG write-back. Every request verifies duplicates first and logs
            results to the integration audit trail.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToSettings}
          className="bg-white hover:bg-[#edf6ff] text-[#205a87] border border-[#b5d5ef] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>CDE Settings</span>
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center gap-2 border-b border-[#e4ecf5] pb-3">
        <button
          type="button"
          onClick={() => setMode('placeholder')}
          className={`px-3.5 py-2 rounded-[6px] text-[12px] font-bold border cursor-pointer inline-flex items-center gap-1.5 ${
            mode === 'placeholder'
              ? 'bg-[#2366a4] text-white border-[#2366a4]'
              : 'bg-white text-[#14253d] border-[#cbd6e4] hover:bg-[#f4f7fb]'
          }`}
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Create Placeholders from MIDP</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('template')}
          className={`px-3.5 py-2 rounded-[6px] text-[12px] font-bold border cursor-pointer inline-flex items-center gap-1.5 ${
            mode === 'template'
              ? 'bg-[#2366a4] text-white border-[#2366a4]'
              : 'bg-white text-[#14253d] border-[#cbd6e4] hover:bg-[#f4f7fb]'
          }`}
        >
          <CopyPlus className="w-3.5 h-3.5" />
          <span>Create from Template Document</span>
        </button>
      </div>

      {/* Mode A: Placeholder Creation */}
      {mode === 'placeholder' && (
        <div className="space-y-4">
          {(!writeBackEnabled || !canWrite) && (
            <div className="p-4 bg-[#fff8e7] border border-[#eec772] rounded-[8px] flex items-start justify-between gap-4 flex-wrap">
              <div className="space-y-1">
                <div className="text-[13px] font-bold text-[#855400] flex items-center gap-1.5">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {!canWrite
                      ? 'Project Write Permission Required'
                      : 'Placeholder Write-Back Disabled by Administrator'}
                  </span>
                </div>
                <p className="text-[12px] text-[#6c4b12] m-0">
                  Placeholder creation is disabled by default. Enable{' '}
                  <strong>Allow Placeholder Creation in ProjectWise</strong> under CDE Integration
                  Settings after configuring and testing your WSG connection.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToSettings}
                className="bg-[#2366a4] text-white border-0 rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer whitespace-nowrap"
              >
                Enable in CDE Settings
              </button>
            </div>
          )}

          {/* Destination Folder Selector */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#fbfcfe] border border-[#dce6f2] rounded-[8px] p-4">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                Select Destination ProjectWise Folder
              </label>
              <select
                value={pwFolders.some((f) => f.folderGuid === destFolderGuid) ? destFolderGuid : ''}
                onChange={(e) => setDestFolderGuid(e.target.value)}
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
              >
                <option value="">-- Choose from synced folders --</option>
                {pwFolders.map((f) => (
                  <option key={f.id} value={f.folderGuid}>
                    {f.fullFolderPath}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                Destination Folder GUID
              </label>
              <input
                type="text"
                value={destFolderGuid}
                onChange={(e) => setDestFolderGuid(e.target.value)}
                placeholder="ProjectWise Folder GUID"
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[12px] font-mono bg-white text-[#14253d]"
              />
            </div>
          </div>

          {/* Candidate MIDP Rows */}
          <div className="space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[13px] font-bold text-[#14253d]">
                Deliverables Eligible for Placeholder Creation ({candidateRows.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedRowIds(new Set(candidateRows.map((r) => r._id)))}
                  className="text-[11px] font-bold text-[#2366a4] bg-transparent border-0 cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRowIds(new Set())}
                  className="text-[11px] font-bold text-[#6c7e90] bg-transparent border-0 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!writeBackEnabled || !canWrite || selectedRows.length === 0}
                  onClick={() => setPreviewOpen(true)}
                  className="bg-[#2366a4] hover:enabled:bg-[#194f82] text-white border-0 disabled:opacity-45 rounded-[6px] px-3.5 py-1.5 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                >
                  Preview &amp; Check Duplicates ({selectedRows.length})
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px] max-h-[280px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="bg-[#f4f7fb] text-[#344a64] font-bold sticky top-0 border-b border-[#dce6f2]">
                  <tr>
                    <th className="py-2 px-3 w-[36px]">Sel</th>
                    <th className="py-2 px-3">Document Number</th>
                    <th className="py-2 px-3">Description</th>
                    <th className="py-2 px-3">Originator / Role</th>
                    <th className="py-2 px-3">Current Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2f7]">
                  {candidateRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-[#6c7e90]">
                        All MIDP deliverables with Document Numbers already exist in ProjectWise.
                      </td>
                    </tr>
                  ) : (
                    candidateRows.map((r) => (
                      <tr key={r._id} className="hover:bg-[#f8fbff]">
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={selectedRowIds.has(r._id)}
                            onChange={() => toggleRowSelection(r._id)}
                            className="accent-[#2366a4] cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-[#135681] whitespace-nowrap">
                          {r.documentNumber}
                        </td>
                        <td className="py-2 px-3 truncate max-w-[280px]">
                          {r.description || '—'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {[r.originator, r.projectRole].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {verifications[r._id]?.status || 'Missing from CDE'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {previewOpen && selectedRows.length > 0 && (
            <div className="p-4 bg-[#f8fbff] border border-[#b5d5ef] rounded-[8px] space-y-3">
              <div className="text-[13px] font-bold text-[#14253d]">
                Pre-Creation Confirmation &amp; Local Cache Duplicate Check ({selectedRows.length}{' '}
                item{selectedRows.length === 1 ? '' : 's'})
              </div>
              <div className="text-[12px] text-[#475e77]">
                Target Folder:{' '}
                <strong className="font-mono">
                  {selectedFolderObj?.fullFolderPath || destFolderGuid || 'Unselected'}
                </strong>
                . The WSG server will perform an additional live duplicate query before creating each
                placeholder.
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => setPreviewOpen(false)}
                  className="px-3 py-1.5 bg-white border border-[#cbd6e4] rounded-[6px] text-[12px] font-bold text-[#14253d] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={executing || !destFolderGuid.trim()}
                  onClick={handleConfirmPlaceholders}
                  className="px-3.5 py-1.5 bg-[#197a54] hover:enabled:bg-[#146445] text-white border-0 disabled:opacity-50 rounded-[6px] text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {executing
                      ? 'Creating Placeholders...'
                      : `Confirm & Create ${selectedRows.length} Placeholder(s)`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode B: Template-Based Document Creation */}
      {mode === 'template' && (
        <div className="space-y-4">
          {(!templateEnabled || !canWrite) && (
            <div className="p-4 bg-[#fff8e7] border border-[#eec772] rounded-[8px] flex items-start justify-between gap-4 flex-wrap">
              <div className="space-y-1">
                <div className="text-[13px] font-bold text-[#855400] flex items-center gap-1.5">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {!canWrite
                      ? 'Project Write Permission Required'
                      : 'Template-Based Document Creation Disabled'}
                  </span>
                </div>
                <p className="text-[12px] text-[#6c4b12] m-0">
                  Enable <strong>Allow Template-Based Document Creation</strong> under CDE Integration
                  Settings to permit copying template files inside ProjectWise.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToSettings}
                className="bg-[#2366a4] text-white border-0 rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer whitespace-nowrap"
              >
                Enable in CDE Settings
              </button>
            </div>
          )}

          <form
            onSubmit={handleConfirmTemplateCreate}
            className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#fbfcfe] border border-[#dce6f2] rounded-[8px] p-4"
          >
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                1. Template Source Folder (Optional Filter)
              </label>
              <select
                value={templateFolderGuid}
                onChange={(e) => {
                  setTemplateFolderGuid(e.target.value);
                  setTemplateDocumentGuid('');
                }}
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
              >
                <option value="">All Synced Folders</option>
                {pwFolders.map((f) => (
                  <option key={f.id} value={f.folderGuid}>
                    {f.fullFolderPath}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                2. Template Document
              </label>
              <select
                required
                value={templateDocumentGuid}
                onChange={(e) => setTemplateDocumentGuid(e.target.value)}
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
              >
                <option value="">-- Select Template Document --</option>
                {templateDocsInFolder.map((d) => (
                  <option key={d.id} value={d.documentGuid}>
                    {d.documentNumber || d.documentName} ({d.fileName || d.documentGuid})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                3. Destination Folder
              </label>
              <select
                value={pwFolders.some((f) => f.folderGuid === destFolderGuid) ? destFolderGuid : ''}
                onChange={(e) => setDestFolderGuid(e.target.value)}
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
              >
                <option value="">-- Choose Destination Folder --</option>
                {pwFolders.map((f) => (
                  <option key={f.id} value={f.folderGuid}>
                    {f.fullFolderPath}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                Destination Folder GUID
              </label>
              <input
                type="text"
                required
                value={destFolderGuid}
                onChange={(e) => setDestFolderGuid(e.target.value)}
                placeholder="Folder GUID"
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[12px] font-mono bg-white text-[#14253d]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                4. New Document Number
              </label>
              <input
                type="text"
                required
                value={newDocNumber}
                onChange={(e) => setNewDocNumber(e.target.value.toUpperCase())}
                placeholder="e.g. PROJ-0000-XX-ZZ-000-DR-NOD-CE-00105"
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[12px] font-mono bg-white text-[#14253d]"
              />
              {templateDuplicateExists && (
                <span className="text-[11px] font-bold text-[#9f1d28] flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Duplicate document number found in synced
                  ProjectWise register.
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                5. New Document Title / Description
              </label>
              <input
                type="text"
                required
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                placeholder="Document title"
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[12px] bg-white text-[#14253d]"
              />
            </div>

            <div className="flex flex-col gap-1 md:col-span-2">
              <label className="text-[11px] font-bold uppercase text-[#475e77]">
                ProjectWise Environment Name
              </label>
              <input
                type="text"
                value={templateEnvName}
                onChange={(e) => setTemplateEnvName(e.target.value)}
                placeholder={cdeConfig?.environmentName || 'Environment'}
                className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[12px] bg-white text-[#14253d]"
              />
            </div>

            {activeEnvAttributes.length > 0 && (
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
                {activeEnvAttributes.map((attr) => (
                  <div key={attr.name} className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold uppercase text-[#52657a]">
                      {attr.displayLabel || attr.name}
                    </label>
                    <input
                      type="text"
                      value={templateAttrValues[attr.name] || ''}
                      onChange={(e) =>
                        setTemplateAttrValues((prev) => ({
                          ...prev,
                          [attr.name]: e.target.value,
                        }))
                      }
                      className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="md:col-span-2 flex justify-end pt-2">
              <button
                type="submit"
                disabled={
                  !templateEnabled ||
                  !canWrite ||
                  executing ||
                  templateDuplicateExists ||
                  !templateDocumentGuid
                }
                className="bg-[#2366a4] hover:enabled:bg-[#194f82] text-white border-0 disabled:opacity-45 rounded-[6px] px-4 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                <span>{executing ? 'Creating Document...' : 'Create Document from Template'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Placeholder & Template Request History */}
      <div className="space-y-2">
        <h3 className="text-[14px] font-bold text-[#14253d] m-0">
          Write-Back Request History ({placeholderRequests.length})
        </h3>
        <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px] max-h-[260px] overflow-y-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[#f4f7fb] text-[#344a64] font-bold sticky top-0 border-b border-[#dce6f2]">
              <tr>
                <th className="py-2 px-3">Type</th>
                <th className="py-2 px-3">Document No.</th>
                <th className="py-2 px-3">Destination Folder</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Requested By</th>
                <th className="py-2 px-3">Details / Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {placeholderRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#6c7e90]">
                    No placeholder or template creation requests recorded yet.
                  </td>
                </tr>
              ) : (
                placeholderRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-[#f8fbff]">
                    <td className="py-2 px-3 capitalize whitespace-nowrap">
                      {req.requestType.replace('_', ' ')}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-[#135681] whitespace-nowrap">
                      {req.documentNumber}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] truncate max-w-[220px]">
                      {req.destinationFolderPath || req.destinationFolderGuid}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-bold capitalize">
                      {req.status.replace('_', ' ')}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[#52657a] whitespace-nowrap">
                      {req.requestedBy}
                    </td>
                    <td className="py-2 px-3 text-[11px]">
                      {req.resultingUrl ? (
                        <a
                          href={req.resultingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#1c5580] font-bold"
                        >
                          <span>Open PW Document</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-[#6c7e90]">{req.errorMessage || req.resultingGuid || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
