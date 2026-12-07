import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  CdeIntegrationConfig,
  Project,
  PwDocument,
  PwFolder,
} from '../types';

interface CdeFolderExplorerViewProps {
  project: Project;
  cdeConfig: CdeIntegrationConfig | null;
  pwFolders: PwFolder[];
  pwDocs: PwDocument[];
  canManage: boolean;
  isSyncing: boolean;
  onSyncFolders: () => void;
  onGoToSettings: () => void;
  onUseFolderForPlaceholder?: (folder: PwFolder) => void;
}

interface FolderTreeNode {
  folder: PwFolder;
  children: FolderTreeNode[];
}

export const CdeFolderExplorerView: React.FC<CdeFolderExplorerViewProps> = ({
  project,
  cdeConfig,
  pwFolders,
  pwDocs,
  canManage,
  isSyncing,
  onSyncFolders,
  onGoToSettings,
  onUseFolderForPlaceholder,
}) => {
  const [search, setSearch] = useState('');
  const [expandedGuids, setExpandedGuids] = useState<Set<string>>(() => new Set());
  const [selectedGuid, setSelectedGuid] = useState<string>('');
  const [copiedGuid, setCopiedGuid] = useState('');

  const { roots, folderByGuid } = useMemo(() => {
    const byGuid = new Map<string, PwFolder>();
    const childrenMap = new Map<string, PwFolder[]>();

    for (const f of pwFolders) {
      byGuid.set(f.folderGuid, f);
    }

    const rootList: PwFolder[] = [];
    for (const f of pwFolders) {
      if (f.parentGuid && byGuid.has(f.parentGuid) && f.parentGuid !== f.folderGuid) {
        const arr = childrenMap.get(f.parentGuid) || [];
        arr.push(f);
        childrenMap.set(f.parentGuid, arr);
      } else {
        rootList.push(f);
      }
    }

    const buildNode = (folder: PwFolder, visited: Set<string>): FolderTreeNode => {
      if (visited.has(folder.folderGuid)) return { folder, children: [] };
      const nextVisited = new Set(visited);
      nextVisited.add(folder.folderGuid);
      const rawChildren = (childrenMap.get(folder.folderGuid) || []).sort((a, b) =>
        a.folderName.localeCompare(b.folderName)
      );
      return {
        folder,
        children: rawChildren.map((c) => buildNode(c, nextVisited)),
      };
    };

    const builtRoots = rootList
      .sort((a, b) => a.folderName.localeCompare(b.folderName))
      .map((r) => buildNode(r, new Set()));

    return { roots: builtRoots, folderByGuid: byGuid };
  }, [pwFolders]);

  const docCountByFolder = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of pwDocs) {
      if (d.folderGuid) {
        counts.set(d.folderGuid, (counts.get(d.folderGuid) || 0) + 1);
      }
    }
    return counts;
  }, [pwDocs]);

  const activeFolder = useMemo<PwFolder | null>(() => {
    if (selectedGuid && folderByGuid.has(selectedGuid)) {
      return folderByGuid.get(selectedGuid)!;
    }
    return pwFolders[0] || null;
  }, [selectedGuid, folderByGuid, pwFolders]);

  const activeFolderDocs = useMemo(() => {
    if (!activeFolder) return [];
    return pwDocs.filter(
      (d) =>
        (d.folderGuid && d.folderGuid === activeFolder.folderGuid) ||
        (d.folderLocation &&
          activeFolder.fullFolderPath &&
          d.folderLocation === activeFolder.fullFolderPath)
    );
  }, [activeFolder, pwDocs]);

  const toggleExpand = (guid: string) => {
    setExpandedGuids((prev) => {
      const next = new Set(prev);
      if (next.has(guid)) next.delete(guid);
      else next.add(guid);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedGuids(new Set(pwFolders.map((f) => f.folderGuid)));
  };

  const collapseAll = () => {
    setExpandedGuids(new Set());
  };

  const handleCopyGuid = async (guid: string) => {
    try {
      await navigator.clipboard.writeText(guid);
      setCopiedGuid(guid);
      setTimeout(() => setCopiedGuid(''), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const searchLower = search.trim().toLowerCase();

  const renderTree = (nodes: FolderTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      const f = node.folder;
      const matchesSearch =
        !searchLower ||
        f.folderName.toLowerCase().includes(searchLower) ||
        f.fullFolderPath.toLowerCase().includes(searchLower) ||
        f.folderGuid.toLowerCase().includes(searchLower);

      const childNodes = renderTree(node.children, depth + 1);
      const hasVisibleChildren = React.Children.count(childNodes) > 0;

      if (!matchesSearch && !hasVisibleChildren) return null;

      const isExpanded = searchLower ? true : expandedGuids.has(f.folderGuid);
      const isSelected = activeFolder?.folderGuid === f.folderGuid;
      const docCount = docCountByFolder.get(f.folderGuid) || 0;

      return (
        <div key={f.folderGuid}>
          <div
            style={{ paddingLeft: `${depth * 16 + 8}px` }}
            className={`flex items-center gap-1.5 py-1.5 pr-2 rounded-[5px] text-[12px] cursor-pointer transition-colors ${
              isSelected
                ? 'bg-[#edf6ff] text-[#1c5580] font-bold'
                : 'hover:bg-[#f4f7fb] text-[#263449]'
            }`}
            onClick={() => setSelectedGuid(f.folderGuid)}
          >
            {node.children.length > 0 ? (
              <button
                type="button"
                aria-label={isExpanded ? 'Collapse folder' : 'Expand folder'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(f.folderGuid);
                }}
                className="p-0.5 bg-transparent border-0 text-[#52657a] cursor-pointer"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 inline-block shrink-0" />
            )}

            {isSelected || isExpanded ? (
              <FolderOpen className="w-4 h-4 text-[#2366a4] shrink-0" />
            ) : (
              <Folder className="w-4 h-4 text-[#5b7796] shrink-0" />
            )}

            <span className="truncate flex-1">{f.folderName || f.folderGuid}</span>

            {docCount > 0 && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#e4ecf5] text-[#344a64] tabular-nums shrink-0">
                {docCount}
              </span>
            )}
          </div>

          {node.children.length > 0 && isExpanded && <div>{childNodes}</div>}
        </div>
      );
    });
  };

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-5 space-y-4 rounded-b-[8px] shadow-sm">
      <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
        <div>
          <h2 className="text-[18px] font-bold text-[#14253d] m-0">
            CDE Folder Explorer — {project.code}
          </h2>
          <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
            ProjectWise Explorer folder hierarchy ({pwFolders.length} synced folder
            {pwFolders.length === 1 ? '' : 's'}). Inspect GUIDs, filter documents, or choose a
            destination folder.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canManage && cdeConfig?.enabled && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={onSyncFolders}
              className="bg-[#2366a4] hover:enabled:bg-[#194f82] text-white border border-[#2366a4] disabled:opacity-55 rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing Folders...' : 'Sync Folders'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoToSettings}
            className="bg-white hover:bg-[#edf6ff] text-[#205a87] border border-[#b5d5ef] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            CDE Settings
          </button>
        </div>
      </div>

      {pwFolders.length === 0 ? (
        <div className="p-8 border border-dashed border-[#cbd6e4] rounded-[8px] text-center space-y-2 bg-[#fbfcfe]">
          <div className="text-[14px] font-bold text-[#14253d]">
            {cdeConfig?.enabled
              ? 'No ProjectWise folders synchronised yet'
              : 'Configuration Required — Connect ProjectWise WSG'}
          </div>
          <p className="text-[12px] text-[#6c7e90] m-0">
            Run <strong>Sync Folders</strong> from CDE Integration Settings to load your
            ProjectWise folder hierarchy.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* Folder Tree */}
          <div className="lg:col-span-1 border border-[#dce6f2] rounded-[8px] bg-[#fbfcfe] p-3 space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7d8fa2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter folders or GUID..."
                className="w-full h-[32px] border border-[#cbd6e4] rounded-[5px] pl-8 pr-2.5 text-[12px] bg-white text-[#14253d]"
              />
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={expandAll}
                className="bg-transparent border-0 text-[#2366a4] font-bold cursor-pointer p-0"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="bg-transparent border-0 text-[#6c7e90] font-bold cursor-pointer p-0"
              >
                Collapse All
              </button>
            </div>

            <div className="max-h-[460px] overflow-y-auto space-y-0.5 pr-1">
              {renderTree(roots)}
            </div>
          </div>

          {/* Selected Folder Details + Documents */}
          <div className="lg:col-span-2 border border-[#dce6f2] rounded-[8px] bg-white p-4 space-y-4">
            {activeFolder ? (
              <>
                <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-[#14253d]">
                      {activeFolder.folderName}
                    </div>
                    <div className="text-[12px] font-mono text-[#475e77] break-all mt-0.5">
                      {activeFolder.fullFolderPath}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-[#52657a]">
                      <span className="font-mono bg-[#f4f7fb] border border-[#dce6f2] px-2 py-0.5 rounded">
                        GUID: {activeFolder.folderGuid}
                      </span>
                      {activeFolder.environment && (
                        <span className="bg-[#edf6ff] border border-[#bdd7ee] text-[#1c5580] px-2 py-0.5 rounded font-semibold">
                          Env: {activeFolder.environment}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleCopyGuid(activeFolder.folderGuid)}
                      className="px-2.5 py-1.5 rounded-[5px] border border-[#cbd6e4] bg-white hover:bg-[#f4f7fb] text-[#14253d] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedGuid === activeFolder.folderGuid ? 'Copied!' : 'Copy GUID'}</span>
                    </button>

                    {onUseFolderForPlaceholder && (
                      <button
                        type="button"
                        onClick={() => onUseFolderForPlaceholder(activeFolder)}
                        className="px-2.5 py-1.5 rounded-[5px] border border-[#2366a4] bg-[#2366a4] hover:bg-[#194f82] text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <FolderPlus className="w-3 h-3" />
                        <span>Use for Placeholder / Template</span>
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-[13px] font-bold text-[#14253d] mb-2">
                    Documents in Selected Folder ({activeFolderDocs.length})
                  </h3>
                  <div className="overflow-x-auto border border-[#dce6f2] rounded-[6px] max-h-[340px] overflow-y-auto">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead className="bg-[#f4f7fb] text-[#344a64] font-bold sticky top-0 border-b border-[#dce6f2]">
                        <tr>
                          <th className="py-2 px-3">Document No.</th>
                          <th className="py-2 px-3">Document Name</th>
                          <th className="py-2 px-3">Revision</th>
                          <th className="py-2 px-3">State</th>
                          <th className="py-2 px-3">Availability</th>
                          <th className="py-2 px-3 text-center">Link</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#edf2f7]">
                        {activeFolderDocs.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-[#6c7e90]">
                              No synchronised documents in this folder.
                            </td>
                          </tr>
                        ) : (
                          activeFolderDocs.map((d) => (
                            <tr key={d.id} className="hover:bg-[#f8fbff]">
                              <td className="py-2 px-3 font-mono font-bold text-[#135681] whitespace-nowrap">
                                {d.documentNumber || '—'}
                              </td>
                              <td className="py-2 px-3 truncate max-w-[240px]">
                                {d.documentName || d.fileName || '—'}
                              </td>
                              <td className="py-2 px-3 font-mono whitespace-nowrap">
                                {d.revision || d.version || '—'}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {d.workflowState || d.suitabilityStatus || '—'}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">{d.fileAvailability}</td>
                              <td className="py-2 px-3 text-center whitespace-nowrap">
                                {d.projectWiseLink ? (
                                  <a
                                    href={d.projectWiseLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[#1c5580] font-bold text-[11px]"
                                  >
                                    <span>Open</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-[#6c7e90] text-[13px]">
                Select a folder from the tree on the left.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
