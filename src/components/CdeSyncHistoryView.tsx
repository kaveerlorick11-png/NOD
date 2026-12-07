import React, { useMemo, useState } from 'react';
import { Clock, History, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  CdeIntegrationConfig,
  CdeSyncFrequency,
  Project,
  PwAuditLogEntry,
  PwSyncHistoryEntry,
} from '../types';

export interface CdeSchedulerSnapshot {
  scheduled: boolean;
  frequency: CdeSyncFrequency;
  lastRunAt: string;
  nextRunAt: string;
  lastStatus: string;
  lastError: string;
  retryCount: number;
  hasPendingResult: boolean;
}

interface CdeSyncHistoryViewProps {
  project: Project;
  cdeConfig: CdeIntegrationConfig | null;
  syncHistory: PwSyncHistoryEntry[];
  auditLogs: PwAuditLogEntry[];
  schedulerStatus: CdeSchedulerSnapshot | null;
  canManage: boolean;
  onRefreshScheduler: () => void;
  onFlushScheduled: () => void;
}

export const CdeSyncHistoryView: React.FC<CdeSyncHistoryViewProps> = ({
  project,
  cdeConfig,
  syncHistory,
  auditLogs,
  schedulerStatus,
  canManage,
  onRefreshScheduler,
  onFlushScheduled,
}) => {
  const [subView, setSubView] = useState<'history' | 'audit'>('history');
  const [eventFilter, setEventFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((l) => {
      if (eventFilter && l.eventType !== eventFilter) return false;
      if (statusFilter && l.status !== statusFilter) return false;
      return true;
    });
  }, [auditLogs, eventFilter, statusFilter]);

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-5 space-y-5 rounded-b-[8px] shadow-sm">
      <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
        <div>
          <h2 className="text-[18px] font-bold text-[#14253d] m-0 flex items-center gap-2">
            <History className="w-4 h-4 text-[#2366a4]" />
            <span>Synchronisation History &amp; Audit Trail — {project.code}</span>
          </h2>
          <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
            Incremental ModifyDate scheduler status, retry telemetry, and ProjectWise CDE audit
            events.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onRefreshScheduler}
            className="bg-white hover:bg-[#f4f7fb] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Check Scheduler</span>
          </button>
          {canManage && schedulerStatus?.hasPendingResult && (
            <button
              type="button"
              onClick={onFlushScheduled}
              className="bg-[#2366a4] hover:bg-[#194f82] text-white border-0 rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer whitespace-nowrap"
            >
              Apply Scheduled Sync Results
            </button>
          )}
        </div>
      </div>

      {/* Scheduler Summary Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#f8fbff] border border-[#dce6f2] rounded-[7px] p-3">
          <div className="text-[10px] font-bold uppercase text-[#52657a]">Sync Frequency</div>
          <div className="text-[14px] font-bold text-[#14253d] mt-0.5 capitalize">
            {schedulerStatus?.frequency || cdeConfig?.syncFrequency || 'manual'}
          </div>
        </div>
        <div className="bg-[#f8fbff] border border-[#dce6f2] rounded-[7px] p-3">
          <div className="text-[10px] font-bold uppercase text-[#52657a]">Last Successful Sync</div>
          <div className="text-[13px] font-semibold text-[#14253d] mt-0.5 tabular-nums">
            {cdeConfig?.lastSyncAt
              ? new Date(cdeConfig.lastSyncAt).toLocaleString()
              : schedulerStatus?.lastRunAt
              ? new Date(schedulerStatus.lastRunAt).toLocaleString()
              : 'Never'}
          </div>
        </div>
        <div className="bg-[#f8fbff] border border-[#dce6f2] rounded-[7px] p-3">
          <div className="text-[10px] font-bold uppercase text-[#52657a]">Next Scheduled Sync</div>
          <div className="text-[13px] font-semibold text-[#14253d] mt-0.5 tabular-nums">
            {schedulerStatus?.nextRunAt
              ? new Date(schedulerStatus.nextRunAt).toLocaleString()
              : cdeConfig?.nextSyncAt
              ? new Date(cdeConfig.nextSyncAt).toLocaleString()
              : 'Manual Only'}
          </div>
        </div>
        <div className="bg-[#f8fbff] border border-[#dce6f2] rounded-[7px] p-3">
          <div className="text-[10px] font-bold uppercase text-[#52657a]">
            Scheduler Retry / Status
          </div>
          <div className="text-[13px] font-semibold text-[#14253d] mt-0.5">
            {schedulerStatus
              ? `${schedulerStatus.lastStatus} (retries: ${schedulerStatus.retryCount})`
              : 'Idle'}
          </div>
        </div>
      </div>

      {/* Sub-view Switcher */}
      <div className="flex items-center gap-2 border-b border-[#e4ecf5] pb-3">
        <button
          type="button"
          onClick={() => setSubView('history')}
          className={`px-3.5 py-2 rounded-[6px] text-[12px] font-bold border cursor-pointer inline-flex items-center gap-1.5 ${
            subView === 'history'
              ? 'bg-[#2366a4] text-white border-[#2366a4]'
              : 'bg-white text-[#14253d] border-[#cbd6e4]'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Synchronisation Runs ({syncHistory.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('audit')}
          className={`px-3.5 py-2 rounded-[6px] text-[12px] font-bold border cursor-pointer inline-flex items-center gap-1.5 ${
            subView === 'audit'
              ? 'bg-[#2366a4] text-white border-[#2366a4]'
              : 'bg-white text-[#14253d] border-[#cbd6e4]'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Integration Audit Log ({auditLogs.length})</span>
        </button>
      </div>

      {subView === 'history' && (
        <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px]">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[#f4f7fb] text-[#344a64] font-bold border-b border-[#dce6f2]">
              <tr>
                <th className="py-2 px-3">Started</th>
                <th className="py-2 px-3">Scope / Trigger</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Docs</th>
                <th className="py-2 px-3 text-right">Folders</th>
                <th className="py-2 px-3 text-right">Envs</th>
                <th className="py-2 px-3 text-right">Retries</th>
                <th className="py-2 px-3">Summary / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {syncHistory.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#6c7e90]">
                    No ProjectWise synchronisation runs recorded for {project.code} yet.
                  </td>
                </tr>
              ) : (
                syncHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-[#f8fbff]">
                    <td className="py-2 px-3 tabular-nums whitespace-nowrap text-[#52657a]">
                      {h.startedAt ? new Date(h.startedAt).toLocaleString() : '—'}
                    </td>
                    <td className="py-2 px-3 capitalize whitespace-nowrap">
                      {h.syncScope} · {h.triggerType}
                    </td>
                    <td className="py-2 px-3 font-bold capitalize whitespace-nowrap">
                      {h.status.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{h.documentsProcessed}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{h.foldersProcessed}</td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {h.environmentsProcessed}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{h.retryCount}</td>
                    <td className="py-2 px-3 text-[#263449]">
                      {h.errorMessage || h.summary || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subView === 'audit' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              aria-label="Filter by event type"
              className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
            >
              <option value="">All Event Types</option>
              <option value="config_updated">Config Updated</option>
              <option value="connection_tested">Connection Tested</option>
              <option value="disconnected">Disconnected</option>
              <option value="sync_completed">Sync Completed</option>
              <option value="sync_failed">Sync Failed</option>
              <option value="mapping_updated">Mapping Updated</option>
              <option value="placeholder_created">Placeholder Created</option>
              <option value="template_created">Template Created</option>
              <option value="writeback_toggled">Write-Back Toggled</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by audit status"
              className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="warning">Warning</option>
              <option value="failure">Failure</option>
            </select>
          </div>

          <div className="overflow-x-auto border border-[#dce6f2] rounded-[7px]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="bg-[#f4f7fb] text-[#344a64] font-bold border-b border-[#dce6f2]">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">User / Role</th>
                  <th className="py-2 px-3">Event</th>
                  <th className="py-2 px-3">Target</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2f7]">
                {filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#6c7e90]">
                      No ProjectWise integration audit entries found.
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#f8fbff]">
                      <td className="py-2 px-3 tabular-nums whitespace-nowrap text-[#52657a]">
                        {l.timestamp ? new Date(l.timestamp).toLocaleString() : '—'}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="font-semibold text-[#14253d]">{l.user}</span>{' '}
                        <span className="text-[#6c7e90]">({l.userRole})</span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                        {l.eventType}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                        {l.target || '—'}
                      </td>
                      <td className="py-2 px-3 capitalize font-bold whitespace-nowrap">
                        {l.status}
                      </td>
                      <td className="py-2 px-3 text-[#263449]">
                        {l.errorMessage ? `${l.summary} (${l.errorMessage})` : l.summary}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
