import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Clock,
  Search,
  Star,
} from 'lucide-react';
import { Deliverable, Project, WorkspaceEnvironment, WorkspaceUser } from '../types';
import { isIssued } from './StatsBar';

interface HomeViewProps {
  projects: Project[];
  activeProjectId: string;
  favoriteProjectIds: string[];
  recentProjectIds: string[];
  activeUser: WorkspaceUser;
  isAdmin?: boolean;
  canCreateProject?: boolean;
  activeEnvironment?: WorkspaceEnvironment;
  onSwitchEnvironment?: (env: WorkspaceEnvironment) => void;
  onToggleFavorite: (projectId: string) => void;
  onOpenProject: (
    projectId: string,
    targetTab?: 'midp' | 'tidp' | 'dashboard' | 'projectwise' | 'settings',
    searchQuery?: string
  ) => void;
  onOpenNewProject?: () => void;
}

const getProjStats = (proj: Project) => {
  const hasLoadedRows = proj.rows.length > 0;
  const total = hasLoadedRows ? proj.rows.length : (proj.deliverableCount ?? 0);
  const issued = hasLoadedRows ? proj.rows.filter(isIssued).length : (proj.issuedCount ?? 0);
  const outstanding = Math.max(0, total - issued);
  const pct = total > 0 ? Math.round((issued / total) * 100) : 0;
  return { total, issued, outstanding, pct };
};

interface OutstandingItem {
  projectId: string;
  projectCode: string;
  projectName: string;
  deliverable: Deliverable;
  reason: string;
  severity: 'attention' | 'progress' | 'missing';
}

const getOutstandingReason = (
  d: Deliverable
): { isOutstanding: boolean; reason: string; severity: 'attention' | 'progress' | 'missing' } => {
  if (!isIssued(d)) {
    const status = d.status || 'Not Started';
    if (status === 'For Review' || status === 'In Progress') {
      return { isOutstanding: true, reason: status, severity: 'progress' };
    }
    return { isOutstanding: true, reason: status, severity: 'attention' };
  }
  if (!d.documentNumber) {
    return { isOutstanding: true, reason: 'Missing Document No.', severity: 'missing' };
  }
  if (!d.cdeDocumentUrl) {
    return { isOutstanding: true, reason: 'Missing CDE URL', severity: 'missing' };
  }
  return { isOutstanding: false, reason: d.status, severity: 'progress' };
};

export const HomeView: React.FC<HomeViewProps> = ({
  projects,
  activeProjectId,
  favoriteProjectIds,
  recentProjectIds,
  activeUser,
  activeEnvironment = 'production',
  onSwitchEnvironment,
  onToggleFavorite,
  onOpenProject,
}) => {
  const [projectSearch, setProjectSearch] = useState('');
  const [projectScopeFilter, setProjectScopeFilter] = useState<'all' | 'favorites'>('all');
  const [outstandingScope, setOutstandingScope] = useState<'favorites' | 'all'>(
    favoriteProjectIds.length > 0 ? 'favorites' : 'all'
  );

  const favoriteSet = useMemo(() => new Set(favoriteProjectIds), [favoriteProjectIds]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const favoriteProjects = useMemo(
    () => projects.filter((p) => favoriteSet.has(p.id)),
    [projects, favoriteSet]
  );

  const recentProjects = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    const ordered: Project[] = [];
    for (const id of recentProjectIds) {
      const p = byId.get(id);
      if (p && !ordered.some((existing) => existing.id === p.id)) {
        ordered.push(p);
      }
    }
    if (ordered.length === 0 && activeProject) {
      ordered.push(activeProject);
    }
    return ordered.slice(0, 6);
  }, [projects, recentProjectIds, activeProject]);

  // Dashboard metrics across Favourite Projects
  const favoriteStats = useMemo(() => {
    const allFavRows = favoriteProjects.flatMap((p) => p.rows);
    const total = allFavRows.length;
    const issued = allFavRows.filter(isIssued).length;
    const inProgress = allFavRows.filter((r) =>
      ['In Progress', 'For Review'].includes(r.status)
    ).length;
    const unstartedOrHold = allFavRows.filter(
      (r) => !isIssued(r) && !['In Progress', 'For Review'].includes(r.status)
    ).length;
    const outstanding = total - issued;
    const completionPct = total > 0 ? Math.round((issued / total) * 100) : 0;

    return {
      projectCount: favoriteProjects.length,
      total,
      issued,
      inProgress,
      unstartedOrHold,
      outstanding,
      completionPct,
    };
  }, [favoriteProjects]);

  // Outstanding information items
  const outstandingItems = useMemo<OutstandingItem[]>(() => {
    const targetProjects =
      outstandingScope === 'favorites' && favoriteProjects.length > 0
        ? favoriteProjects
        : projects;

    const list: OutstandingItem[] = [];
    for (const p of targetProjects) {
      for (const d of p.rows) {
        const check = getOutstandingReason(d);
        if (check.isOutstanding) {
          list.push({
            projectId: p.id,
            projectCode: p.code,
            projectName: p.name,
            deliverable: d,
            reason: check.reason,
            severity: check.severity,
          });
        }
      }
    }
    return list;
  }, [projects, favoriteProjects, outstandingScope]);

  // Filtered All Projects directory
  const filteredProjects = useMemo(() => {
    const q = projectSearch.toLowerCase().trim();
    return projects.filter((p) => {
      if (projectScopeFilter === 'favorites' && !favoriteSet.has(p.id)) {
        return false;
      }
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.clientName || '').toLowerCase().includes(q) ||
        (p.informationManager || '').toLowerCase().includes(q)
      );
    });
  }, [projects, projectSearch, projectScopeFilter, favoriteSet]);

  const totalWorkspaceDeliverables = useMemo(
    () => projects.reduce((sum, p) => sum + getProjStats(p).total, 0),
    [projects]
  );

  return (
    <main className="p-4 sm:p-6 max-w-[1440px] w-full mx-auto flex-1 space-y-6">
      {/* Page Overview Header */}
      <section className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#d9e2ed]">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-bold text-[#14253d] m-0 tracking-tight">
            Information Delivery Home
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[#6c7e90] font-medium">
            <span>{activeUser.name}</span>
            <span aria-hidden="true">·</span>
            <span>{activeUser.role}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{projects.length} projects</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{totalWorkspaceDeliverables} deliverables</span>
          </div>
        </div>

        {onSwitchEnvironment && (
          <div className="flex items-center gap-1 p-1 bg-[#f1f5fa] rounded-[7px] border border-[#dce6f2]">
            <button
              type="button"
              onClick={() => onSwitchEnvironment('production')}
              className={`px-3 py-1 text-[11px] font-bold rounded-[5px] border-0 cursor-pointer transition-colors whitespace-nowrap ${
                activeEnvironment === 'production'
                  ? 'bg-white text-[#14253d] shadow-xs'
                  : 'bg-transparent text-[#6c7e90] hover:text-[#14253d]'
              }`}
            >
              Production
            </button>
            <button
              type="button"
              onClick={() => onSwitchEnvironment('testing')}
              className={`px-3 py-1 text-[11px] font-bold rounded-[5px] border-0 cursor-pointer transition-colors whitespace-nowrap ${
                activeEnvironment === 'testing'
                  ? 'bg-[#fff8e7] text-[#855400] shadow-xs'
                  : 'bg-transparent text-[#6c7e90] hover:text-[#14253d]'
              }`}
            >
              Testing (Demo Data)
            </button>
          </div>
        )}
      </section>

      {/* 1. Favourite Projects */}
      <section aria-labelledby="fav-projects-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2
              id="fav-projects-heading"
              className="text-[16px] font-bold text-[#14253d] m-0"
            >
              Favourite Projects
            </h2>
            <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
              Starred projects pinned for daily MIDP and TIDP tracking.
            </p>
          </div>
          <span className="text-[12px] text-[#6c7e90] font-semibold tabular-nums">
            {favoriteProjects.length} pinned
          </span>
        </div>

        {favoriteProjects.length === 0 ? (
          <div className="bg-white border border-[#d9e2ed] rounded-[9px] p-8 text-center">
            <p className="text-[14px] font-semibold text-[#14253d] m-0">
              No favourite projects pinned yet
            </p>
            <p className="text-[12px] text-[#6c7e90] mt-1 mb-0">
              Click the star button on any project in the All Projects directory below to add it
              to your favourites and portfolio dashboard.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {favoriteProjects.map((proj) => {
              const { total, issued, outstanding, pct } = getProjStats(proj);
              const isActive = proj.id === activeProjectId;

              return (
                <article
                  key={proj.id}
                  className={`bg-white border rounded-[9px] p-4 flex flex-col justify-between gap-4 transition-colors ${
                    isActive
                      ? 'border-[#2366a4]'
                      : 'border-[#d9e2ed] hover:border-[#9dc0e2]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[12px] text-[#6c7e90] font-medium">
                          <span className="font-mono font-bold text-[#2366a4]">
                            {proj.code}
                          </span>
                          {isActive && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#197a54] font-semibold">
                                Active workspace
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-[15px] font-bold text-[#14253d] mt-1 mb-0 leading-snug">
                          {proj.name}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleFavorite(proj.id)}
                        aria-label={`Remove ${proj.name} from favourites`}
                        title="Remove from favourites"
                        className="p-1.5 rounded-[6px] text-[#d97706] hover:bg-[#fff8eb] bg-transparent border-0 cursor-pointer transition-colors shrink-0"
                      >
                        <Star className="w-4 h-4 fill-[#d97706]" />
                      </button>
                    </div>

                    <div className="mt-1.5 text-[12px] text-[#6c7e90] truncate">
                      {proj.clientName || 'Information Delivery Register'}
                      {proj.informationManager ? ` · ${proj.informationManager}` : ''}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[#edf2f7] text-[12px]">
                      <div>
                        <div className="text-[#6c7e90]">Deliverables</div>
                        <div className="font-bold text-[#14253d] tabular-nums text-[15px]">
                          {total}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#6c7e90]">Issued</div>
                        <div className="font-bold text-[#197a54] tabular-nums text-[15px]">
                          {issued}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#6c7e90]">Outstanding</div>
                        <div className="font-bold text-[#a36c06] tabular-nums text-[15px]">
                          {outstanding}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-[#6c7e90] mb-1">
                        <span>Delivery progress</span>
                        <span className="font-bold text-[#14253d] tabular-nums">
                          {pct}%
                        </span>
                      </div>
                      <div className="h-[6px] bg-[#edf1f6] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#2366a4] rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj.id, 'midp')}
                        className="flex-1 bg-[#2366a4] text-white hover:bg-[#194f82] border border-[#2366a4] rounded-[5px] py-1.5 px-3 text-[12px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        Open MIDP
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj.id, 'tidp')}
                        className="bg-white text-[#14253d] hover:bg-[#ecf5ff] border border-[#cbd6e4] rounded-[5px] py-1.5 px-3 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        TIDP
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj.id, 'dashboard')}
                        className="bg-white text-[#14253d] hover:bg-[#ecf5ff] border border-[#cbd6e4] rounded-[5px] py-1.5 px-3 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        Dashboard
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Dashboard of Your Favourite Projects */}
      <section
        aria-labelledby="fav-dashboard-heading"
        className="bg-white border border-[#d9e2ed] rounded-[9px] p-5 space-y-5"
      >
        <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-[#edf2f7]">
          <div>
            <h2
              id="fav-dashboard-heading"
              className="text-[16px] font-bold text-[#14253d] m-0 flex items-center gap-2"
            >
              <BarChart3 className="w-4 h-4 text-[#2366a4]" />
              <span>Dashboard of Your Favourite Projects</span>
            </h2>
            <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
              Aggregated delivery readiness, approval status, and completion across pinned
              projects.
            </p>
          </div>
          <span className="text-[12px] font-semibold text-[#2366a4] tabular-nums">
            {favoriteStats.completionPct}% overall issued across {favoriteStats.projectCount}{' '}
            favourite{favoriteStats.projectCount === 1 ? '' : 's'}
          </span>
        </div>

        {/* 4-column KPI summary strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-[#edf2f7]">
          <div>
            <div className="text-[12px] text-[#6c7e90] font-medium">
              Favourite Projects
            </div>
            <div className="text-[26px] font-bold text-[#14253d] leading-tight tabular-nums mt-0.5">
              {favoriteStats.projectCount}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6c7e90] font-medium">
              Tracked Deliverables
            </div>
            <div className="text-[26px] font-bold text-[#14253d] leading-tight tabular-nums mt-0.5">
              {favoriteStats.total}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6c7e90] font-medium">
              Issued / Approved
            </div>
            <div className="text-[26px] font-bold text-[#197a54] leading-tight tabular-nums mt-0.5">
              {favoriteStats.issued}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6c7e90] font-medium">
              Outstanding Information
            </div>
            <div className="text-[26px] font-bold text-[#a36c06] leading-tight tabular-nums mt-0.5">
              {favoriteStats.outstanding}
            </div>
          </div>
        </div>

        {favoriteProjects.length === 0 ? (
          <p className="text-[13px] text-[#6c7e90] m-0">
            Star one or more projects to populate your favourite projects dashboard.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Status Breakdown */}
            <div className="space-y-3">
              <h3 className="text-[13px] font-bold text-[#14253d] m-0">
                Status Breakdown (Favourite Projects)
              </h3>
              {[
                {
                  label: 'Issued / Shared / Published',
                  count: favoriteStats.issued,
                  color: 'bg-[#197a54]',
                },
                {
                  label: 'In Progress / For Review',
                  count: favoriteStats.inProgress,
                  color: 'bg-[#2366a4]',
                },
                {
                  label: 'Not Started / On Hold',
                  count: favoriteStats.unstartedOrHold,
                  color: 'bg-[#a36c06]',
                },
              ].map((row) => {
                const denom = Math.max(1, favoriteStats.total);
                const pct =
                  favoriteStats.total > 0 ? Math.round((row.count / denom) * 100) : 0;
                return (
                  <div
                    key={row.label}
                    className="grid grid-cols-[190px_1fr_72px] items-center gap-3 text-[12px]"
                  >
                    <span className="text-[#263449] font-medium truncate">
                      {row.label}
                    </span>
                    <div className="h-[10px] bg-[#edf1f6] rounded-full overflow-hidden">
                      <div
                        className={`h-full ${row.color} rounded-full transition-all duration-300`}
                        style={{ width: `${(100 * row.count) / denom}%` }}
                      />
                    </div>
                    <span className="text-right font-bold text-[#14253d] tabular-nums">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Per-Favourite Project Delivery Readiness */}
            <div className="space-y-3">
              <h3 className="text-[13px] font-bold text-[#14253d] m-0">
                Completion by Favourite Project
              </h3>
              <div className="space-y-2.5">
                {favoriteProjects.map((proj) => {
                  const { total, issued, pct } = getProjStats(proj);
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => onOpenProject(proj.id, 'dashboard')}
                      className="w-full grid grid-cols-[160px_1fr_82px] items-center gap-3 text-[12px] text-left bg-transparent hover:bg-[#f7fafd] p-1 rounded-[5px] border-0 cursor-pointer transition-colors"
                      title={`Open ${proj.name} Dashboard`}
                    >
                      <span className="font-mono font-bold text-[#14253d] truncate">
                        {proj.code}
                      </span>
                      <div className="h-[10px] bg-[#edf1f6] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#3578af] rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-right text-[#344a64] font-semibold tabular-nums">
                        {issued}/{total} ({pct}%)
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. Recent Projects & Information Outstanding */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Recent Projects */}
        <section
          aria-labelledby="recent-projects-heading"
          className="bg-white border border-[#d9e2ed] rounded-[9px] p-5 xl:col-span-1"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#edf2f7] mb-3">
            <div>
              <h2
                id="recent-projects-heading"
                className="text-[16px] font-bold text-[#14253d] m-0 flex items-center gap-2"
              >
                <Clock className="w-4 h-4 text-[#2366a4]" />
                <span>Recent Projects</span>
              </h2>
              <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
                Quick resume from your latest registers.
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#edf2f7]">
            {recentProjects.map((proj, index) => {
              const { total, outstanding } = getProjStats(proj);
              const isFav = favoriteSet.has(proj.id);

              return (
                <div
                  key={proj.id}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-[#6c7e90]">
                      <span className="font-mono font-bold text-[#2366a4]">
                        {proj.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{index === 0 ? 'Most recent' : 'Recently opened'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id, 'midp')}
                      className="text-left font-bold text-[13px] text-[#14253d] hover:text-[#2366a4] bg-transparent border-0 p-0 mt-0.5 cursor-pointer truncate block w-full"
                    >
                      {proj.name}
                    </button>
                    <div className="text-[11px] text-[#6c7e90] mt-0.5 tabular-nums">
                      {total} deliverables · {outstanding} outstanding
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(proj.id)}
                      aria-label={
                        isFav
                          ? `Remove ${proj.name} from favourites`
                          : `Add ${proj.name} to favourites`
                      }
                      className="p-1.5 rounded-[5px] bg-transparent border-0 cursor-pointer hover:bg-[#f5f8fc] text-[#8e9aa8]"
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          isFav ? 'fill-[#d97706] text-[#d97706]' : ''
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id, 'midp')}
                      className="px-2.5 py-1 text-[11px] font-bold bg-[#edf6ff] text-[#205a87] hover:bg-[#dceefa] border border-[#b5d5ef] rounded-[5px] cursor-pointer transition-colors"
                    >
                      Open
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Information Outstanding */}
        <section
          aria-labelledby="outstanding-heading"
          className="bg-white border border-[#d9e2ed] rounded-[9px] p-5 xl:col-span-2"
        >
          <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7] mb-3">
            <div>
              <h2
                id="outstanding-heading"
                className="text-[16px] font-bold text-[#14253d] m-0 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-[#a36c06]" />
                <span>Information Outstanding</span>
              </h2>
              <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
                Unissued deliverables, pending reviews, and records missing CDE links or
                document numbers.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#f1f5fa] rounded-[7px] border border-[#dce6f2]">
              <button
                type="button"
                onClick={() => setOutstandingScope('favorites')}
                className={`px-3 py-1 text-[11px] font-bold rounded-[5px] border-0 cursor-pointer transition-colors whitespace-nowrap ${
                  outstandingScope === 'favorites'
                    ? 'bg-white text-[#14253d] shadow-xs'
                    : 'bg-transparent text-[#6c7e90] hover:text-[#14253d]'
                }`}
              >
                Favourite Projects
              </button>
              <button
                type="button"
                onClick={() => setOutstandingScope('all')}
                className={`px-3 py-1 text-[11px] font-bold rounded-[5px] border-0 cursor-pointer transition-colors whitespace-nowrap ${
                  outstandingScope === 'all'
                    ? 'bg-white text-[#14253d] shadow-xs'
                    : 'bg-transparent text-[#6c7e90] hover:text-[#14253d]'
                }`}
              >
                All Projects
              </button>
            </div>
          </div>

          {outstandingItems.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-[14px] font-semibold text-[#197a54] m-0">
                All tracked deliverables are issued and complete
              </p>
              <p className="text-[12px] text-[#6c7e90] mt-1 mb-0">
                No unissued deliverables or missing CDE references found in this scope.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="bg-[#f4f7fb] text-[#344a64] font-bold sticky top-0 border-b border-[#dce6f2]">
                  <tr>
                    <th className="py-2 px-3 whitespace-nowrap">Project</th>
                    <th className="py-2 px-3 whitespace-nowrap">Deliverable</th>
                    <th className="py-2 px-3 whitespace-nowrap">Team</th>
                    <th className="py-2 px-3 whitespace-nowrap">Target Date</th>
                    <th className="py-2 px-3 whitespace-nowrap">Outstanding Status</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2f7]">
                  {outstandingItems.map((item) => {
                    const statusTone =
                      item.severity === 'progress'
                        ? 'text-[#2366a4]'
                        : item.severity === 'missing'
                        ? 'text-[#b73b42]'
                        : 'text-[#a36c06]';
                    const dateDisplay =
                      item.deliverable.plannedIssue ||
                      item.deliverable.dateIssued ||
                      'Unscheduled';

                    return (
                      <tr
                        key={`${item.projectId}-${item.deliverable._id}`}
                        className="hover:bg-[#f8fbff] transition-colors"
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-[#14253d] whitespace-nowrap">
                          {item.projectCode}
                        </td>
                        <td className="py-2.5 px-3 max-w-[290px]">
                          <div className="font-mono font-semibold text-[#135681] text-[11px] truncate">
                            {item.deliverable.documentNumber || 'Unassigned Document No.'}
                          </div>
                          <div className="text-[#475e77] truncate">
                            {item.deliverable.description || 'Untitled deliverable'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#475e77] whitespace-nowrap">
                          {item.deliverable.originator ||
                            item.deliverable.taskTeam ||
                            'Unassigned'}
                        </td>
                        <td className="py-2.5 px-3 text-[#475e77] font-mono text-[11px] tabular-nums whitespace-nowrap">
                          {dateDisplay}
                        </td>
                        <td
                          className={`py-2.5 px-3 font-semibold whitespace-nowrap ${statusTone}`}
                        >
                          {item.reason}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenProject(
                                item.projectId,
                                'midp',
                                item.deliverable.documentNumber ||
                                  item.deliverable.description ||
                                  ''
                              )
                            }
                            className="px-2.5 py-1 text-[11px] font-bold bg-white hover:bg-[#edf6ff] text-[#205a87] border border-[#b5d5ef] rounded-[5px] cursor-pointer transition-colors"
                          >
                            Resolve
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* 4. All Projects Directory */}
      <section
        aria-labelledby="all-projects-heading"
        className="bg-white border border-[#d9e2ed] rounded-[9px] p-5 space-y-4"
      >
        <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
          <div>
            <h2 id="all-projects-heading" className="text-[16px] font-bold text-[#14253d] m-0">
              All Projects
            </h2>
            <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
              Complete directory of MIDP registers in this workspace. Star projects to pin them
              to Favourites.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7d8fa2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Search projects..."
                aria-label="Search all projects"
                className="h-[34px] border border-[#cbd6e4] rounded-[6px] pl-8 pr-3 text-[12px] bg-white text-[#263449] w-[220px] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#f1f5fa] rounded-[7px] border border-[#dce6f2]">
              <button
                type="button"
                onClick={() => setProjectScopeFilter('all')}
                className={`px-3 py-1 text-[11px] font-bold rounded-[5px] border-0 cursor-pointer transition-colors whitespace-nowrap ${
                  projectScopeFilter === 'all'
                    ? 'bg-white text-[#14253d] shadow-xs'
                    : 'bg-transparent text-[#6c7e90] hover:text-[#14253d]'
                }`}
              >
                All ({projects.length})
              </button>
              <button
                type="button"
                onClick={() => setProjectScopeFilter('favorites')}
                className={`px-3 py-1 text-[11px] font-bold rounded-[5px] border-0 cursor-pointer transition-colors whitespace-nowrap ${
                  projectScopeFilter === 'favorites'
                    ? 'bg-white text-[#14253d] shadow-xs'
                    : 'bg-transparent text-[#6c7e90] hover:text-[#14253d]'
                }`}
              >
                Favourites ({favoriteProjects.length})
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="bg-[#f4f7fb] text-[#344a64] font-bold text-[12px] border-b border-[#dce6f2]">
              <tr>
                <th className="py-2.5 px-3 w-[44px] text-center">Fav</th>
                <th className="py-2.5 px-3">Project Code</th>
                <th className="py-2.5 px-3">Project Name</th>
                <th className="py-2.5 px-3">Client / Info Lead</th>
                <th className="py-2.5 px-3 text-right">Deliverables</th>
                <th className="py-2.5 px-3 text-right">Outstanding</th>
                <th className="py-2.5 px-3 w-[160px]">Completion</th>
                <th className="py-2.5 px-3 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {filteredProjects.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[#6c7e90] text-[13px]">
                    No projects match your current filter.
                  </td>
                </tr>
              ) : (
                filteredProjects.map((proj) => {
                  const isFav = favoriteSet.has(proj.id);
                  const { total, outstanding, pct } = getProjStats(proj);

                  return (
                    <tr key={proj.id} className="hover:bg-[#f8fbff] transition-colors">
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(proj.id)}
                          aria-label={
                            isFav
                              ? `Remove ${proj.name} from favourites`
                              : `Add ${proj.name} to favourites`
                          }
                          className="p-1 rounded bg-transparent border-0 cursor-pointer hover:bg-[#fff8eb] text-[#8e9aa8]"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              isFav ? 'fill-[#d97706] text-[#d97706]' : ''
                            }`}
                          />
                        </button>
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-[#2366a4] whitespace-nowrap">
                        {proj.code}
                      </td>
                      <td className="py-3 px-3 font-semibold text-[#14253d]">
                        <button
                          type="button"
                          onClick={() => onOpenProject(proj.id, 'midp')}
                          className="text-left font-semibold text-[#14253d] hover:text-[#2366a4] bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {proj.name}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-[#6c7e90] text-[12px]">
                        {[proj.clientName, proj.informationManager].filter(Boolean).join(' · ') ||
                          '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-[#14253d] tabular-nums">
                        {total}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-[#a36c06] tabular-nums">
                        {outstanding}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-[8px] bg-[#edf1f6] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#2366a4] rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-bold text-[#344a64] tabular-nums w-[34px] text-right">
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProject(proj.id, 'midp')}
                            className="px-2.5 py-1 text-[11px] font-bold bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[5px] cursor-pointer transition-colors"
                          >
                            MIDP
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenProject(proj.id, 'tidp')}
                            className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-[#ecf5ff] text-[#14253d] border border-[#cbd6e4] rounded-[5px] cursor-pointer transition-colors"
                          >
                            TIDP
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
};
