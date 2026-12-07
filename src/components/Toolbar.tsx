import React from 'react';
import { History, Users } from 'lucide-react';
import { ProjectPresence } from '../types';

interface ToolbarProps {
  projectName: string;
  projectCode: string;
  search: string;
  onSearchChange: (val: string) => void;
  teamFilter: string;
  onTeamFilterChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  teams: string[];
  statuses: string[];
  onClearFilters: () => void;
  auditCount: number;
  onOpenAudit: () => void;
  activeCollaborators?: ProjectPresence[];
}

export const Toolbar: React.FC<ToolbarProps> = ({
  projectName,
  projectCode,
  search,
  onSearchChange,
  teamFilter,
  onTeamFilterChange,
  statusFilter,
  onStatusFilterChange,
  teams,
  statuses,
  onClearFilters,
  auditCount,
  onOpenAudit,
  activeCollaborators = [],
}) => {
  return (
    <div className="bg-white border border-[#d9e2ed] rounded-t-[9px] flex gap-2.5 items-end flex-wrap p-3">
      <div className="flex flex-col gap-1 min-w-[190px]">
        <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
          Project name
        </label>
        <input
          value={projectName}
          readOnly
          className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2 py-1 text-[13px] bg-[#f8fafc] text-[#334155] font-medium cursor-default focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1 min-w-[110px]">
        <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
          Project code
        </label>
        <input
          value={projectCode}
          readOnly
          className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2 py-1 text-[13px] bg-[#f8fafc] text-[#1e3a5f] font-bold cursor-default focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
        <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
          Search
        </label>
        <input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search document number, description or package..."
          className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2.5 py-1 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
        />
      </div>

      <div className="flex flex-col gap-1 min-w-[140px]">
        <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
          Originator
        </label>
        <select
          value={teamFilter}
          onChange={(e) => onTeamFilterChange(e.target.value)}
          className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2 py-1 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
        >
          <option value="">All originators</option>
          {teams.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1 min-w-[140px]">
        <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
          Status
        </label>
        <select
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value)}
          className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2 py-1 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
        >
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        onClick={onClearFilters}
        className="h-[34px] bg-white border border-[#c5d3e1] hover:bg-[#ecf5ff] text-[#14253d] font-bold text-[13px] px-3 rounded-[5px] transition-colors cursor-pointer"
      >
        Clear Filters
      </button>

      {activeCollaborators.length > 0 && (
        <div
          className="h-[34px] bg-[#eefaf4] border border-[#bde6cf] text-[#197a54] font-bold text-[12px] px-3 rounded-[5px] inline-flex items-center gap-1.5"
          title={`Active collaborators on ${projectCode}: ${activeCollaborators
            .map((c) => `${c.displayName} (${c.role})`)
            .join(', ')}`}
        >
          <Users className="w-3.5 h-3.5" />
          <span className="tabular-nums">{activeCollaborators.length} active</span>
        </div>
      )}

      <button
        type="button"
        onClick={onOpenAudit}
        title="View deliverable audit history (added, edited, and removed records)"
        className="h-[34px] bg-[#edf6ff] border border-[#b5d5ef] hover:bg-[#dceefa] text-[#1c5580] font-bold text-[13px] px-3 rounded-[5px] transition-colors cursor-pointer inline-flex items-center gap-1.5"
      >
        <History className="w-3.5 h-3.5" />
        <span>Audit</span>
        {auditCount > 0 && (
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#2366a4] text-white font-bold leading-tight">
            {auditCount}
          </span>
        )}
      </button>
    </div>
  );
};
