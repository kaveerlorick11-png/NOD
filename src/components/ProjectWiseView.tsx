import React from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Link2,
  Settings,
} from 'lucide-react';
import {
  CdeComplianceSummary,
  CdeIntegrationConfig,
  Deliverable,
  ProjectWiseConfig,
} from '../types';

interface ProjectWiseViewProps {
  rows: Deliverable[];
  projectCode: string;
  projectWise?: ProjectWiseConfig;
  cdeConfig?: CdeIntegrationConfig | null;
  complianceSummary?: CdeComplianceSummary;
  isAdmin?: boolean;
  onOpenProjectWiseSettings?: () => void;
  onOpenComplianceDashboard?: () => void;
}

export const ProjectWiseView: React.FC<ProjectWiseViewProps> = ({
  rows,
  projectCode,
  projectWise,
  cdeConfig,
  complianceSummary,
  isAdmin = false,
  onOpenProjectWiseSettings,
  onOpenComplianceDashboard,
}) => {
  const effectiveStatus = cdeConfig?.status ||
    (projectWise?.status === 'connected'
      ? 'connected'
      : projectWise?.enabled && projectWise.serverUrl.trim()
      ? 'configured'
      : 'configuration_required');

  const isConnected = effectiveStatus === 'connected';
  const isConfigured =
    isConnected ||
    effectiveStatus === 'configured' ||
    Boolean(cdeConfig?.enabled && cdeConfig?.serverUrl.trim());

  const statusLabel =
    effectiveStatus === 'connected'
      ? 'Connected'
      : effectiveStatus === 'configured'
      ? 'Configured (Ready to Test / Sync)'
      : effectiveStatus === 'error'
      ? 'Connection Error'
      : effectiveStatus === 'disconnected'
      ? 'Disconnected'
      : 'Configuration Required';

  const statusBadgeClass =
    effectiveStatus === 'connected'
      ? 'bg-[#eefaf4] text-[#146445] border-[#9fd8b9]'
      : effectiveStatus === 'configured'
      ? 'bg-[#edf6ff] text-[#1c5580] border-[#a5cbe9]'
      : effectiveStatus === 'error'
      ? 'bg-[#fef2f2] text-[#9f1d28] border-[#f5b7be]'
      : 'bg-[#fff8e7] text-[#855400] border-[#eec772]';

  const endpointDisplay = cdeConfig?.serverUrl || projectWise?.serverUrl || '';
  const repositoryDisplay = cdeConfig?.repositoryId || projectWise?.datasource || '';
  const rootDisplay = cdeConfig?.rootFolder || projectWise?.workAreaPath || '';

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-6 min-h-[320px] shadow-sm rounded-b-[8px] space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-[#edf2f7] flex-wrap gap-3">
        <div>
          <h2 className="text-[19px] font-bold text-[#14253d] m-0">
            Bentley ProjectWise WSG Integration
          </h2>
          <p className="text-[12px] text-[#6c7e90] m-0 mt-0.5">
            Direct ProjectWise Web Services Gateway synchronisation &amp; MIDP compliance for{' '}
            <strong>{projectCode}</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-bold rounded-[5px] border ${statusBadgeClass}`}
          >
            {isConnected ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : isConfigured ? (
              <Link2 className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            <span>{statusLabel}</span>
          </span>

          {onOpenComplianceDashboard && (
            <button
              type="button"
              onClick={onOpenComplianceDashboard}
              className="bg-white hover:bg-[#edf6ff] text-[#1c5580] border border-[#b5d5ef] rounded-[6px] px-3 py-1.5 text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>CDE Compliance Dashboard</span>
            </button>
          )}

          {isAdmin && onOpenProjectWiseSettings && (
            <button
              type="button"
              onClick={onOpenProjectWiseSettings}
              className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-3 py-1.5 text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>CDE Integration Settings</span>
            </button>
          )}
        </div>
      </div>

      {isConfigured && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#f8fbff] border border-[#d9e7f5] rounded-[8px] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90]">
              WSG Server Endpoint
            </div>
            <div
              className="text-[12px] font-mono font-semibold text-[#14253d] truncate mt-0.5"
              title={endpointDisplay}
            >
              {endpointDisplay || '—'}
            </div>
          </div>
          <div className="bg-[#f8fbff] border border-[#d9e7f5] rounded-[8px] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90]">
              Repository ID
            </div>
            <div className="text-[12px] font-mono font-semibold text-[#14253d] truncate mt-0.5">
              {repositoryDisplay || '—'}
            </div>
          </div>
          <div className="bg-[#f8fbff] border border-[#d9e7f5] rounded-[8px] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90]">
              Root Folder
            </div>
            <div
              className="text-[12px] font-mono font-semibold text-[#14253d] truncate mt-0.5"
              title={rootDisplay}
            >
              {rootDisplay || 'Root Datasource'}
            </div>
          </div>
          <div className="bg-[#f8fbff] border border-[#d9e7f5] rounded-[8px] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90]">
              Last Synchronisation
            </div>
            <div className="text-[12px] font-semibold text-[#14253d] mt-0.5 tabular-nums">
              {cdeConfig?.lastSyncAt
                ? new Date(cdeConfig.lastSyncAt).toLocaleString()
                : 'Awaiting Sync'}
            </div>
          </div>
        </div>
      )}

      {complianceSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="border border-[#dce6f2] rounded-[7px] p-3">
            <div className="text-[10px] font-bold uppercase text-[#52657a]">Planned MIDP</div>
            <div className="text-[20px] font-bold text-[#14253d] tabular-nums">
              {complianceSummary.totalPlanned}
            </div>
          </div>
          <div className="border border-[#dce6f2] rounded-[7px] p-3">
            <div className="text-[10px] font-bold uppercase text-[#52657a]">ProjectWise Docs</div>
            <div className="text-[20px] font-bold text-[#1c5580] tabular-nums">
              {complianceSummary.totalProjectWiseDocs}
            </div>
          </div>
          <div className="border border-[#dce6f2] rounded-[7px] p-3">
            <div className="text-[10px] font-bold uppercase text-[#52657a]">Matched</div>
            <div className="text-[20px] font-bold text-[#146445] tabular-nums">
              {complianceSummary.matchedCount}
            </div>
          </div>
          <div className="border border-[#dce6f2] rounded-[7px] p-3">
            <div className="text-[10px] font-bold uppercase text-[#52657a]">Missing / Mismatch</div>
            <div className="text-[20px] font-bold text-[#9f1d28] tabular-nums">
              {complianceSummary.missingFromCdeCount +
                complianceSummary.revisionMismatchCount +
                complianceSummary.statusMismatchCount}
            </div>
          </div>
          <div className="border border-[#dce6f2] rounded-[7px] p-3">
            <div className="text-[10px] font-bold uppercase text-[#52657a]">Compliance %</div>
            <div className="text-[20px] font-bold text-[#146445] tabular-nums">
              {complianceSummary.compliancePercent}%
            </div>
          </div>
        </div>
      )}

      {!isConfigured && (
        <div className="border border-dashed border-[#eec772] bg-[#fffaf0] p-5 rounded-[9px] text-[13px] text-[#6c4b12] space-y-2">
          <div className="font-bold text-[#855400]">Configuration Required</div>
          <p className="m-0">
            Configure your ProjectWise WSG URL, Repository ID, and credentials under{' '}
            <strong>Administration Settings → CDE Integrations</strong> to synchronise folders,
            environments, and documents for the {rows.length} deliverables in {projectCode}.
          </p>
        </div>
      )}
    </div>
  );
};
