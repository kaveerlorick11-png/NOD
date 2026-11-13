import React, { useMemo, useState } from 'react';
import { History, Download, Trash2, Search, UserCheck, PlusCircle, Edit3, XCircle } from 'lucide-react';
import { AuditAction, AuditLogEntry, Project, UserRole } from '../types';
import { exportAuditLogToCSV } from '../utils/helpers';

interface AuditLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  currentUser: string;
  onChangeUser: (newUser: string) => void;
  isAdmin: boolean;
  userRole?: UserRole;
  onClearAuditLog: () => void;
}

const formatTimestamp = (iso: string): { date: string; time: string } => {
  try {
    const d = new Date(iso);
    return {
      date: d.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
      }),
      time: d.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    };
  } catch {
    return { date: iso, time: '' };
  }
};

const getInitials = (name: string): string => {
  const parts = name.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export const AuditLogModal: React.FC<AuditLogModalProps> = ({
  isOpen,
  onClose,
  project,
  currentUser,
  onChangeUser,
  isAdmin,
  userRole,
  onClearAuditLog,
}) => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | AuditAction>('all');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [editingUser, setEditingUser] = useState(false);
  const [userDraft, setUserDraft] = useState(currentUser);

  const entries: AuditLogEntry[] = useMemo(() => {
    return [...(project.auditLog || [])].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [project.auditLog]);

  const uniqueUsers = useMemo(() => {
    return Array.from(new Set(entries.map((e) => e.user).filter(Boolean))).sort();
  }, [entries]);

  const counts = useMemo(() => {
    return {
      total: entries.length,
      added: entries.filter((e) => e.action === 'added').length,
      edited: entries.filter((e) => e.action === 'edited').length,
      deleted: entries.filter((e) => e.action === 'deleted').length,
      users: uniqueUsers.length,
    };
  }, [entries, uniqueUsers.length]);

  const filteredEntries = useMemo(() => {
    const q = search.toLowerCase().trim();
    return entries.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (userFilter !== 'all' && entry.user !== userFilter) return false;
      if (!q) return true;
      return (
        entry.documentNumber.toLowerCase().includes(q) ||
        (entry.description || '').toLowerCase().includes(q) ||
        entry.user.toLowerCase().includes(q) ||
        (entry.field || '').toLowerCase().includes(q) ||
        (entry.oldValue || '').toLowerCase().includes(q) ||
        (entry.newValue || '').toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q)
      );
    });
  }, [entries, search, actionFilter, userFilter]);

  if (!isOpen) return null;

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = userDraft.trim();
    if (cleaned) {
      onChangeUser(cleaned);
    }
    setEditingUser(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-[#0a1728]/60 backdrop-blur-[2px]">
      <div
        className="bg-white border border-[#d9e2ed] rounded-[13px] shadow-[0_20px_70px_rgba(23,44,73,0.4)] w-[min(1060px,96vw)] max-h-[90vh] flex flex-col overflow-hidden text-[#263449]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auditModalTitle"
      >
        {/* Header */}
        <div className="p-5 pb-4 border-b border-[#e1e8f0] flex justify-between items-start gap-4 bg-[#fcfdfe]">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-8 h-8 rounded-[7px] bg-[#eaf3fc] border border-[#bdd7ee] text-[#2366a4] flex items-center justify-center">
                <History className="w-4 h-4" />
              </div>
              <h2 id="auditModalTitle" className="text-[20px] font-bold text-[#14253d] m-0">
                Deliverable Audit Log
              </h2>
              <span className="bg-[#eaf3fc] text-[#1e3a5f] font-mono text-[11px] font-bold px-2 py-0.5 rounded border border-[#bdd7ee]">
                {project.code}
              </span>
            </div>
            <p className="text-[#6c7e90] text-[12px] mt-1.5 m-0 leading-relaxed">
              Tracks every user who has added, edited, or removed deliverables in{' '}
              <strong className="text-[#14253d]">{project.name}</strong> with timestamps and field-level diffs.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-[#6c7e90] hover:text-[#14253d] bg-transparent border-0 text-[18px] font-bold p-1 cursor-pointer leading-none"
          >
            ✕
          </button>
        </div>

        {/* Active User Banner & KPI Strip */}
        <div className="px-5 py-3 bg-[#f7fafd] border-b border-[#e1e8f0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded bg-white border border-[#d9e2ed] text-[#14253d]">
              Total Events: <span className="text-[#2366a4]">{counts.total}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded bg-[#eefaf4] border border-[#bde6cf] text-[#197a54]">
              <PlusCircle className="w-3 h-3" /> Added: {counts.added}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded bg-[#edf6ff] border border-[#bdd7ee] text-[#2366a4]">
              <Edit3 className="w-3 h-3" /> Edited: {counts.edited}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42]">
              <XCircle className="w-3 h-3" /> Removed: {counts.deleted}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded bg-white border border-[#d9e2ed] text-[#475e77]">
              <UserCheck className="w-3 h-3" /> Contributors: {counts.users}
            </span>
          </div>

          {/* Active User Identifier Control */}
          <div className="flex items-center gap-2 text-[12px]">
            <span className="text-[#6c7e90] font-semibold">Recording changes as:</span>
            {editingUser ? (
              <form onSubmit={handleSaveUser} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={userDraft}
                  onChange={(e) => setUserDraft(e.target.value)}
                  placeholder="User name or email..."
                  autoFocus
                  className="h-[28px] border border-[#237dca] rounded px-2 text-[12px] bg-white text-[#14253d] font-medium focus:outline-none w-[190px]"
                />
                <button
                  type="submit"
                  className="h-[28px] px-2.5 bg-[#2366a4] text-white rounded text-[11px] font-bold cursor-pointer border-0 hover:bg-[#194f82]"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserDraft(currentUser);
                    setEditingUser(false);
                  }}
                  className="h-[28px] px-2 bg-white border border-[#cbd6e4] text-[#6c7e90] rounded text-[11px] font-bold cursor-pointer hover:bg-[#f1f5fa]"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5 bg-white border border-[#cbd6e4] rounded-[6px] px-2.5 py-1">
                <span className="font-bold text-[#14253d]">{currentUser}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#eaf3fc] text-[#2366a4] font-bold">
                  {userRole || (isAdmin ? 'Admin' : 'Contributor')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setUserDraft(currentUser);
                    setEditingUser(true);
                  }}
                  className="text-[11px] text-[#2366a4] hover:underline font-semibold bg-transparent border-0 cursor-pointer ml-1 p-0"
                >
                  Change User
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Filter Controls */}
        <div className="px-5 py-3 border-b border-[#e1e8f0] bg-white flex flex-wrap gap-2.5 items-center">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#7d8fa2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by user, document number, field, or change details..."
              className="w-full h-[34px] border border-[#cbd6e4] rounded-[5px] pl-8 pr-2.5 text-[12px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value as 'all' | AuditAction)}
            aria-label="Filter by action"
            className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#263449] font-medium focus:outline-none focus:ring-1 focus:ring-[#237dca]"
          >
            <option value="all">All Actions</option>
            <option value="added">Added Only</option>
            <option value="edited">Edited Only</option>
            <option value="deleted">Removed Only</option>
          </select>

          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            aria-label="Filter by user"
            className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#263449] font-medium focus:outline-none focus:ring-1 focus:ring-[#237dca]"
          >
            <option value="all">All Users ({uniqueUsers.length})</option>
            {uniqueUsers.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>

          {(search || actionFilter !== 'all' || userFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setActionFilter('all');
                setUserFilter('all');
              }}
              className="h-[34px] px-3 bg-white border border-[#cbd6e4] hover:bg-[#ecf5ff] text-[#14253d] rounded-[5px] text-[12px] font-bold cursor-pointer transition-colors"
            >
              Reset
            </button>
          )}
        </div>

        {/* Audit History List / Table */}
        <div className="flex-1 overflow-y-auto bg-white">
          {filteredEntries.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-full bg-[#f4f7fb] border border-[#d9e2ed] text-[#7d8fa2] flex items-center justify-center mx-auto mb-3">
                <History className="w-5 h-5" />
              </div>
              <h3 className="text-[15px] font-bold text-[#14253d] mb-1">
                {entries.length === 0 ? 'No deliverable activity recorded yet' : 'No matching audit events'}
              </h3>
              <p className="text-[12px] text-[#6c7e90] max-w-md mx-auto">
                {entries.length === 0
                  ? 'Add, edit, import, or remove deliverables in the MIDP or TIDP register. Every change will appear here with user attribution and timestamps.'
                  : 'Try adjusting your search query or clearing the action/user filters.'}
              </p>
            </div>
          ) : (
            <table className="w-full border-collapse text-[12px] text-left">
              <thead className="bg-[#eaf0f8] text-[#344a64] font-bold sticky top-0 z-10 border-b border-[#d9e2ed]">
                <tr>
                  <th className="py-2.5 px-4 w-[150px]">TIMESTAMP</th>
                  <th className="py-2.5 px-3 w-[195px]">USER</th>
                  <th className="py-2.5 px-3 w-[105px]">ACTION</th>
                  <th className="py-2.5 px-3 w-[250px]">DELIVERABLE</th>
                  <th className="py-2.5 px-4">CHANGE DETAILS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eff6]">
                {filteredEntries.map((entry) => {
                  const ts = formatTimestamp(entry.timestamp);
                  const badgeStyle =
                    entry.action === 'added'
                      ? 'bg-[#eefaf4] text-[#197a54] border-[#bde6cf]'
                      : entry.action === 'deleted'
                      ? 'bg-[#fdf2f2] text-[#b73b42] border-[#f5c2c5]'
                      : 'bg-[#edf6ff] text-[#2366a4] border-[#bdd7ee]';

                  const actionLabel =
                    entry.action === 'added'
                      ? 'Added'
                      : entry.action === 'deleted'
                      ? 'Removed'
                      : 'Edited';

                  return (
                    <tr key={entry.id} className="hover:bg-[#f8fbff] transition-colors align-top">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-[#14253d]">{ts.date}</div>
                        <div className="text-[11px] font-mono text-[#6c7e90]">{ts.time}</div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-full bg-[#14253d] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(entry.user)}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-[#14253d] truncate max-w-[140px]" title={entry.user}>
                              {entry.user}
                            </div>
                            <div className="text-[10px] text-[#6c7e90] font-semibold">
                              {entry.userRole}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold border ${badgeStyle}`}
                        >
                          {actionLabel}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-mono font-bold text-[#135681] break-all text-[11px]">
                          {entry.documentNumber || 'Unassigned Document No.'}
                        </div>
                        {entry.description && (
                          <div className="text-[11px] text-[#6c7e90] mt-0.5 line-clamp-2">
                            {entry.description}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-[#263449] font-medium">{entry.summary}</div>
                        {entry.action === 'edited' && entry.field && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-1.5 py-0.5 rounded bg-[#f1f5fa] text-[#344a64] font-bold border border-[#dce6f2]">
                              {entry.field}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#fff4f4] text-[#9c3239] line-through font-mono max-w-[180px] truncate" title={entry.oldValue || '(empty)'}>
                              {entry.oldValue || '(empty)'}
                            </span>
                            <span className="text-[#6c7e90] font-bold">→</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#eefaf4] text-[#197a54] font-mono font-semibold max-w-[180px] truncate" title={entry.newValue || '(empty)'}>
                              {entry.newValue || '(empty)'}
                            </span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 px-5 border-t border-[#e1e8f0] bg-[#fbfcfe] flex justify-between items-center flex-wrap gap-3">
          <span className="text-[12px] text-[#6c7e90] font-medium">
            Showing {filteredEntries.length} of {entries.length} audit events
          </span>

          <div className="flex items-center gap-2 flex-wrap">
            {isAdmin && entries.length > 0 && (
              <button
                type="button"
                onClick={onClearAuditLog}
                className="bg-white border border-[#f0c2c5] hover:bg-[#ffeeee] text-[#a53e46] rounded-[6px] px-3 py-2 text-[12px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear Log
              </button>
            )}
            <button
              type="button"
              onClick={() => exportAuditLogToCSV(project)}
              disabled={entries.length === 0}
              className="bg-white border border-[#c5d3e1] hover:enabled:bg-[#ecf5ff] disabled:opacity-50 text-[#14253d] rounded-[6px] px-3.5 py-2 text-[13px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export Audit CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer shadow-sm"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
