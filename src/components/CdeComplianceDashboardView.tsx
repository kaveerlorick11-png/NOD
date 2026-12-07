import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  ExternalLink,
  FileWarning,
  FolderPlus,
  Settings,
} from 'lucide-react';
import {
  CdeIntegrationConfig,
  CdeVerificationStatus,
  Deliverable,
  Project,
  PwDocument,
} from '../types';
import {
  CDE_STATUS_META,
  CdeVerificationOutput,
  exportCdeComplianceReportExcel,
  verifyDeliverablesAgainstCde,
} from '../utils/cdeVerification';

interface CdeComplianceDashboardViewProps {
  project: Project;
  rows: Deliverable[];
  pwDocs: PwDocument[];
  cdeConfig: CdeIntegrationConfig | null;
  verificationResult: CdeVerificationOutput;
  onNavigateToRow?: (docNumber: string) => void;
  onOpenPlaceholderCreation?: () => void;
  onGoToSettings: () => void;
}

export const CdeComplianceDashboardView: React.FC<CdeComplianceDashboardViewProps> = ({
  project,
  rows,
  pwDocs,
  cdeConfig,
  verificationResult,
  onNavigateToRow,
  onOpenPlaceholderCreation,
  onGoToSettings,
}) => {
  // 8 required filters
  const [disciplineFilter, setDisciplineFilter] = useState('');
  const [originatorFilter, setOriginatorFilter] = useState('');
  const [taskTeamFilter, setTaskTeamFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [infoTypeFilter, setInfoTypeFilter] = useState('');
  const [suitabilityFilter, setSuitabilityFilter] = useState('');
  const [milestoneFilter, setMilestoneFilter] = useState('');
  const [folderFilter, setFolderFilter] = useState('');
  const [showAllMidp, setShowAllMidp] = useState(false);

  const filterOptions = useMemo(() => {
    const disciplines = Array.from(
      new Set([
        ...rows.map((r) => r.projectRole).filter(Boolean),
        ...pwDocs.map((d) => d.discipline).filter(Boolean),
      ])
    ).sort();
    const originators = Array.from(
      new Set(rows.map((r) => r.originator).filter(Boolean))
    ).sort();
    const taskTeams = Array.from(
      new Set(rows.map((r) => r.taskTeam || r.originator).filter(Boolean) as string[])
    ).sort();
    const stages = Array.from(new Set(rows.map((r) => r.workstage).filter(Boolean))).sort();
    const infoTypes = Array.from(
      new Set(rows.map((r) => r.informationType || r.type).filter(Boolean))
    ).sort();
    const suitabilities = Array.from(
      new Set([
        ...rows.map((r) => r.purposeCode || r.status).filter(Boolean),
        ...pwDocs.map((d) => d.suitabilityStatus).filter(Boolean),
      ])
    ).sort();
    const milestones = Array.from(
      new Set(rows.map((r) => r.programmeReference || r.package).filter(Boolean))
    ).sort();
    const folders = Array.from(
      new Set(pwDocs.map((d) => d.folderLocation).filter(Boolean))
    ).sort();

    return {
      disciplines,
      originators,
      taskTeams,
      stages,
      infoTypes,
      suitabilities,
      milestones,
      folders,
    };
  }, [rows, pwDocs]);

  const { filteredRows, filteredPwDocs, filteredResult } = useMemo(() => {
    const baseByRow = verificationResult.byDeliverableId;
    const fRows = rows.filter((r) => {
      const v = baseByRow[r._id];
      const mDoc = v?.matchedDoc;
      if (
        disciplineFilter &&
        r.projectRole !== disciplineFilter &&
        mDoc?.discipline !== disciplineFilter
      ) {
        return false;
      }
      if (originatorFilter && r.originator !== originatorFilter) return false;
      if (taskTeamFilter && (r.taskTeam || r.originator) !== taskTeamFilter) return false;
      if (stageFilter && r.workstage !== stageFilter) return false;
      if (infoTypeFilter && (r.informationType || r.type) !== infoTypeFilter) return false;
      if (
        suitabilityFilter &&
        r.purposeCode !== suitabilityFilter &&
        r.status !== suitabilityFilter &&
        mDoc?.suitabilityStatus !== suitabilityFilter
      ) {
        return false;
      }
      if (
        milestoneFilter &&
        r.programmeReference !== milestoneFilter &&
        r.package !== milestoneFilter
      ) {
        return false;
      }
      if (folderFilter && mDoc?.folderLocation !== folderFilter) return false;
      return true;
    });

    const fDocs = pwDocs.filter((d) => {
      if (disciplineFilter && d.discipline && d.discipline !== disciplineFilter) return false;
      if (originatorFilter && d.originator && d.originator !== originatorFilter) return false;
      if (infoTypeFilter && d.documentType && d.documentType !== infoTypeFilter) return false;
      if (suitabilityFilter && d.suitabilityStatus && d.suitabilityStatus !== suitabilityFilter) {
        return false;
      }
      if (folderFilter && d.folderLocation !== folderFilter) return false;
      return true;
    });

    const hasFilter = Boolean(
      disciplineFilter ||
        originatorFilter ||
        taskTeamFilter ||
        stageFilter ||
        infoTypeFilter ||
        suitabilityFilter ||
        milestoneFilter ||
        folderFilter
    );

    const computed = hasFilter
      ? verifyDeliverablesAgainstCde(fRows, fDocs, cdeConfig)
      : verificationResult;

    return {
      filteredRows: fRows,
      filteredPwDocs: fDocs,
      filteredResult: computed,
    };
  }, [
    rows,
    pwDocs,
    cdeConfig,
    verificationResult,
    disciplineFilter,
    originatorFilter,
    taskTeamFilter,
    stageFilter,
    infoTypeFilter,
    suitabilityFilter,
    milestoneFilter,
    folderFilter,
  ]);

  const { summary, byDeliverableId, unlistedPwDocs } = filteredResult;

  const displayRows = useMemo(() => {
    if (showAllMidp) return filteredRows;
    return filteredRows.filter((r) => {
      const s = byDeliverableId[r._id]?.status;
      return s && s !== 'Matched';
    });
  }, [filteredRows, byDeliverableId, showAllMidp]);

  const statusBreakdown: Array<{ status: CdeVerificationStatus; count: number; color: string }> = [
    { status: 'Matched', count: summary.matchedCount, color: 'bg-[#197a54]' },
    { status: 'Missing from CDE', count: summary.missingFromCdeCount, color: 'bg-[#b73b42]' },
    { status: 'Revision Mismatch', count: summary.revisionMismatchCount, color: 'bg-[#d97706]' },
    { status: 'Status Mismatch', count: summary.statusMismatchCount, color: 'bg-[#ea580c]' },
    { status: 'Placeholder Only', count: summary.placeholderOnlyCount, color: 'bg-[#2366a4]' },
    { status: 'Duplicate Document', count: summary.duplicateCount, color: 'bg-[#9333ea]' },
    {
      status: 'Awaiting Synchronisation',
      count: summary.awaitingSyncCount,
      color: 'bg-[#64748b]',
    },
  ];

  const byDisciplineBreakdown = useMemo(() => {
    const counts = new Map<string, { total: number; matched: number }>();
    for (const r of filteredRows) {
      const key = r.originator || r.projectRole || 'Unassigned';
      const entry = counts.get(key) || { total: 0, matched: 0 };
      entry.total += 1;
      if (byDeliverableId[r._id]?.status === 'Matched') entry.matched += 1;
      counts.set(key, entry);
    }
    return Array.from(counts.entries())
      .map(([name, val]) => ({
        name,
        total: val.total,
        matched: val.matched,
        pct: val.total > 0 ? Math.round((val.matched / val.total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [filteredRows, byDeliverableId]);

  const clearAllFilters = () => {
    setDisciplineFilter('');
    setOriginatorFilter('');
    setTaskTeamFilter('');
    setStageFilter('');
    setInfoTypeFilter('');
    setSuitabilityFilter('');
    setMilestoneFilter('');
    setFolderFilter('');
  };

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-5 space-y-5 rounded-b-[8px] shadow-sm">
      <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
        <div>
          <h2 className="text-[18px] font-bold text-[#14253d] m-0 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#2366a4]" />
            <span>CDE Compliance Dashboard — {project.code}</span>
          </h2>
          <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
            Non-destructive MIDP/TIDP compliance comparison against Bentley ProjectWise CDE (
            {filteredPwDocs.length} ProjectWise document{filteredPwDocs.length === 1 ? '' : 's'}).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onOpenPlaceholderCreation && (
            <button
              type="button"
              onClick={onOpenPlaceholderCreation}
              className="bg-white hover:bg-[#edf6ff] text-[#1c5580] border border-[#b5d5ef] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Create Placeholders</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              exportCdeComplianceReportExcel(
                { ...project, rows: filteredRows },
                byDeliverableId,
                unlistedPwDocs,
                summary
              )
            }
            className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Compliance Report (.xls)</span>
          </button>
          <button
            type="button"
            onClick={onGoToSettings}
            className="bg-white hover:bg-[#f1f5fa] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>CDE Settings</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2.5">
        {[
          { label: 'Total Planned', value: summary.totalPlanned, tone: 'text-[#14253d]' },
          {
            label: 'ProjectWise Docs',
            value: summary.totalProjectWiseDocs,
            tone: 'text-[#1c5580]',
          },
          { label: 'Matched', value: summary.matchedCount, tone: 'text-[#146445]' },
          { label: 'Missing from CDE', value: summary.missingFromCdeCount, tone: 'text-[#9f1d28]' },
          {
            label: 'Revision Mismatch',
            value: summary.revisionMismatchCount,
            tone: 'text-[#855400]',
          },
          { label: 'Status Mismatch', value: summary.statusMismatchCount, tone: 'text-[#9a4600]' },
          { label: 'Placeholders', value: summary.placeholderOnlyCount, tone: 'text-[#1c5580]' },
          { label: 'Not in MIDP', value: summary.notListedInMidpCount, tone: 'text-[#475e77]' },
          {
            label: 'Compliance %',
            value: `${summary.compliancePercent}%`,
            tone: 'text-[#146445]',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-[#f8fbff] border border-[#dce6f2] rounded-[7px] p-3"
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#52657a] truncate">
              {kpi.label}
            </div>
            <div className={`text-[22px] font-bold tabular-nums mt-0.5 ${kpi.tone}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* 8 Dashboard Filters */}
      <div className="bg-[#fbfcfe] border border-[#dce6f2] rounded-[8px] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#344a64]">
            Compliance Filters
          </span>
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-[11px] font-bold text-[#2366a4] bg-transparent border-0 cursor-pointer p-0"
          >
            Clear All Filters
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <select
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            aria-label="Discipline"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Discipline: All</option>
            {filterOptions.disciplines.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={originatorFilter}
            onChange={(e) => setOriginatorFilter(e.target.value)}
            aria-label="Originator"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Originator: All</option>
            {filterOptions.originators.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={taskTeamFilter}
            onChange={(e) => setTaskTeamFilter(e.target.value)}
            aria-label="Task Team"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Task Team: All</option>
            {filterOptions.taskTeams.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            aria-label="Project Stage"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Project Stage: All</option>
            {filterOptions.stages.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={infoTypeFilter}
            onChange={(e) => setInfoTypeFilter(e.target.value)}
            aria-label="Information Type"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Info Type: All</option>
            {filterOptions.infoTypes.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={suitabilityFilter}
            onChange={(e) => setSuitabilityFilter(e.target.value)}
            aria-label="Suitability Status"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Suitability: All</option>
            {filterOptions.suitabilities.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={milestoneFilter}
            onChange={(e) => setMilestoneFilter(e.target.value)}
            aria-label="Delivery Milestone"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Milestone: All</option>
            {filterOptions.milestones.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>

          <select
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            aria-label="Folder Location"
            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
          >
            <option value="">Folder: All</option>
            {filterOptions.folders.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Visual Breakdown Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-[#dce6f2] rounded-[8px] p-4 space-y-2.5">
          <h3 className="text-[13px] font-bold text-[#14253d] m-0">
            CDE Verification Breakdown
          </h3>
          {statusBreakdown.map((item) => {
            const denom = Math.max(1, summary.totalPlanned);
            const pct =
              summary.totalPlanned > 0 ? Math.round((item.count / denom) * 100) : 0;
            return (
              <div
                key={item.status}
                className="grid grid-cols-[175px_1fr_76px] items-center gap-3 text-[12px]"
              >
                <span className="font-semibold text-[#263449] truncate">
                  {CDE_STATUS_META[item.status].glyph} {item.status}
                </span>
                <div className="h-[10px] bg-[#edf1f6] rounded-full overflow-hidden">
                  <div
                    className={`h-full ${item.color} rounded-full transition-all duration-300`}
                    style={{ width: `${(100 * item.count) / denom}%` }}
                  />
                </div>
                <span className="text-right font-bold tabular-nums text-[#14253d]">
                  {item.count} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>

        <div className="border border-[#dce6f2] rounded-[8px] p-4 space-y-2.5">
          <h3 className="text-[13px] font-bold text-[#14253d] m-0">
            Compliance by Originator / Task Team
          </h3>
          {byDisciplineBreakdown.length === 0 ? (
            <p className="text-[12px] text-[#6c7e90] m-0">No deliverables in current filter.</p>
          ) : (
            <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
              {byDisciplineBreakdown.map((d) => (
                <div
                  key={d.name}
                  className="grid grid-cols-[130px_1fr_84px] items-center gap-3 text-[12px]"
                >
                  <span className="font-mono font-bold text-[#14253d] truncate">{d.name}</span>
                  <div className="h-[10px] bg-[#edf1f6] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2366a4] rounded-full transition-all duration-300"
                      style={{ width: `${d.pct}%` }}
                    />
                  </div>
                  <span className="text-right font-semibold tabular-nums text-[#344a64]">
                    {d.matched}/{d.total} ({d.pct}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Discrepancy & Verification Register */}
      <div className="space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-[14px] font-bold text-[#14253d] m-0 flex items-center gap-2">
            <FileWarning className="w-4 h-4 text-[#855400]" />
            <span>
              {showAllMidp
                ? `All MIDP Verification Rows (${displayRows.length})`
                : `MIDP Discrepancy Register (${displayRows.length})`}
            </span>
          </h3>
          <label className="text-[12px] font-semibold text-[#344a64] inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showAllMidp}
              onChange={(e) => setShowAllMidp(e.target.checked)}
              className="accent-[#2366a4]"
            />
            <span>Include Matched Rows</span>
          </label>
        </div>

        <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px] max-h-[360px] overflow-y-auto">
          <table className="w-full border-collapse text-left text-[12px] min-w-[1000px]">
            <thead className="bg-[#f4f7fb] text-[#344a64] font-bold sticky top-0 border-b border-[#dce6f2]">
              <tr>
                <th className="py-2 px-3">MIDP Document No.</th>
                <th className="py-2 px-3">Description</th>
                <th className="py-2 px-3">MIDP Rev / Status</th>
                <th className="py-2 px-3">CDE Status</th>
                <th className="py-2 px-3">PW Rev / Suitability</th>
                <th className="py-2 px-3">Verification Detail</th>
                <th className="py-2 px-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {displayRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#6c7e90]">
                    No discrepancies found in the active filter scope.
                  </td>
                </tr>
              ) : (
                displayRows.map((r) => {
                  const v = byDeliverableId[r._id];
                  const status = v?.status || 'Awaiting Synchronisation';
                  const meta = CDE_STATUS_META[status];
                  const mDoc = v?.matchedDoc;
                  return (
                    <tr key={r._id} className="hover:bg-[#f8fbff]">
                      <td className="py-2 px-3 font-mono font-bold text-[#135681] whitespace-nowrap">
                        {r.documentNumber || '—'}
                      </td>
                      <td className="py-2 px-3 max-w-[240px] truncate">{r.description || '—'}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {r.revision || r.revisionIssued || '—'} · {r.status || '—'}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${meta.badgeClass}`}
                        >
                          <span>{meta.glyph}</span>
                          <span>{meta.label}</span>
                        </span>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {mDoc
                          ? `${mDoc.revision || mDoc.version || '—'} · ${
                              mDoc.suitabilityStatus || mDoc.workflowState || '—'
                            }`
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-[#475e77] max-w-[280px] truncate">
                        {v?.notes || '—'}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onNavigateToRow && r.documentNumber && (
                            <button
                              type="button"
                              onClick={() => onNavigateToRow(r.documentNumber)}
                              className="px-2 py-1 text-[11px] font-bold bg-white hover:bg-[#edf6ff] border border-[#b5d5ef] text-[#205a87] rounded cursor-pointer"
                            >
                              Open in MIDP
                            </button>
                          )}
                          {mDoc?.projectWiseLink && (
                            <a
                              href={mDoc.projectWiseLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 text-[#1c5580]"
                              title="Open in ProjectWise"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unlisted ProjectWise Documents */}
      <div className="space-y-2">
        <h3 className="text-[14px] font-bold text-[#14253d] m-0">
          ProjectWise Documents Not Listed in MIDP ({unlistedPwDocs.length})
        </h3>
        <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px] max-h-[260px] overflow-y-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[#f4f7fb] text-[#344a64] font-bold sticky top-0 border-b border-[#dce6f2]">
              <tr>
                <th className="py-2 px-3">PW Document No.</th>
                <th className="py-2 px-3">Document Name</th>
                <th className="py-2 px-3">Rev</th>
                <th className="py-2 px-3">Workflow State</th>
                <th className="py-2 px-3">Folder Location</th>
                <th className="py-2 px-3 text-center">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {unlistedPwDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#6c7e90]">
                    All synchronised ProjectWise documents match records in the MIDP.
                  </td>
                </tr>
              ) : (
                unlistedPwDocs.map((d) => (
                  <tr key={d.id} className="hover:bg-[#f8fbff]">
                    <td className="py-2 px-3 font-mono font-bold text-[#135681] whitespace-nowrap">
                      {d.documentNumber || '—'}
                    </td>
                    <td className="py-2 px-3 truncate max-w-[260px]">
                      {d.documentName || d.fileName || '—'}
                    </td>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">
                      {d.revision || d.version || '—'}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {d.workflowState || d.suitabilityStatus || '—'}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] truncate max-w-[260px]">
                      {d.folderLocation || '—'}
                    </td>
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
    </div>
  );
};
