import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Cloud,
  Download,
  FileSpreadsheet,
  Globe,
  HardDrive,
  MonitorDown,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  downloadMacDesktopLauncher,
  downloadWindowsDesktopInstaller,
  downloadWindowsExeInstaller,
  downloadWindowsUrlShortcut,
} from '../utils/pcInstaller';
import {
  BackupExportFormat,
  CloudSyncDirection,
  CustomCloudServer,
  LocalBackupSettings,
  LocalBackupSnapshot,
  Project,
  ServerEnvironment,
  WorkspaceEnvironment,
  WorkspaceServerSettings,
  WorkspaceUser,
} from '../types';
import {
  checkCloudServerLatency,
  CloudServerDiagnosticResult,
  defaultWorkspaceServerSettings,
  syncWithCustomCloudServer,
  testCustomCloudServerConnection,
} from '../services/worksharingService';
import {
  defaultLocalBackupSettings,
  downloadWorkspaceJsonBackup,
  getLocalSnapshotTotalBytes,
  parseWorkspaceBackupArchive,
} from '../services/localBackupService';
import { downloadFile, exportToCSV, exportToExcel, uid } from '../utils/helpers';

interface ServerSettingsPanelProps {
  serverSettings: WorkspaceServerSettings;
  allProjects: Project[];
  users: WorkspaceUser[];
  activeEnvironment: WorkspaceEnvironment;
  onSwitchEnvironment: (env: WorkspaceEnvironment) => void;
  onSeedTestingDemo: () => Promise<void>;
  onResetTestingDemo: () => Promise<void>;
  onSaveServerSettings: (settings: WorkspaceServerSettings) => Promise<void>;
}

export const ServerSettingsPanel: React.FC<ServerSettingsPanelProps> = ({
  serverSettings,
  allProjects,
  users,
  activeEnvironment,
  onSwitchEnvironment,
  onSeedTestingDemo,
  onResetTestingDemo,
  onSaveServerSettings,
}) => {
  const [form, setForm] = useState<WorkspaceServerSettings>(serverSettings);
  const [testingEnvBusy, setTestingEnvBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [diagnostic, setDiagnostic] = useState<CloudServerDiagnosticResult | null>(
    null
  );
  const [testing, setTesting] = useState(false);

  // Add Custom Cloud Server form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newServerName, setNewServerName] = useState('');
  const [newServerUrl, setNewServerUrl] = useState('');
  const [newWorkspaceId, setNewWorkspaceId] = useState('');
  const [newServerEnv, setNewServerEnv] = useState<ServerEnvironment>('production');
  const [newSyncDir, setNewSyncDir] = useState<CloudSyncDirection>('bidirectional');
  const [activateOnAdd, setActivateOnAdd] = useState(true);
  const [serverActionMsg, setServerActionMsg] = useState('');
  const [serverActionErr, setServerActionErr] = useState('');
  const [busyServerId, setBusyServerId] = useState<string | null>(null);

  useEffect(() => {
    setForm(serverSettings);
  }, [serverSettings]);

  const customServers = serverSettings.customCloudServers || [];
  const activeCustomServer = customServers.find(
    (s) => s.id === serverSettings.activeCloudServerId
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSaveMessage('');

    const cleanLabel = form.serverLabel.trim();
    if (!cleanLabel) {
      setErrorMessage('Workspace server label is required.');
      return;
    }

    const cleanWebhook = form.webhookUrl.trim();
    if (cleanWebhook) {
      try {
        const parsed = new URL(cleanWebhook);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          setErrorMessage('Webhook URL must start with https:// or http://.');
          return;
        }
      } catch {
        setErrorMessage('Enter a valid Webhook URL or leave it blank.');
        return;
      }
    }

    setSaving(true);
    try {
      await onSaveServerSettings({
        ...form,
        serverLabel: cleanLabel,
        webhookUrl: cleanWebhook,
        activeCloudServerId: serverSettings.activeCloudServerId,
        customCloudServers: serverSettings.customCloudServers,
      });
      setSaveMessage('Saved workspace server settings.');
      setTimeout(() => setSaveMessage(''), 3500);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save server settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestServer = async () => {
    setTesting(true);
    const res = await checkCloudServerLatency(activeCustomServer);
    setDiagnostic(res);
    setTesting(false);
  };

  const handleAddCustomServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerActionErr('');
    setServerActionMsg('');

    const cleanName = newServerName.trim();
    const cleanUrl = newServerUrl.trim();
    if (!cleanName) {
      setServerActionErr('Enter a name for your cloud server.');
      return;
    }
    try {
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        setServerActionErr('Server endpoint URL must start with https:// or http://.');
        return;
      }
    } catch {
      setServerActionErr('Enter a valid server URL (e.g. https://midp-server.company.com).');
      return;
    }

    const created: CustomCloudServer = {
      id: uid(),
      name: cleanName,
      url: cleanUrl.replace(/\/+$/, ''),
      workspaceId: newWorkspaceId.trim(),
      environment: newServerEnv,
      syncDirection: newSyncDir,
      createdAt: new Date().toISOString(),
      lastStatus: 'configured',
      lastStatusMessage: 'Ready to test or sync',
    };

    const nextServers = [...customServers, created];
    await onSaveServerSettings({
      ...serverSettings,
      customCloudServers: nextServers,
      activeCloudServerId: activateOnAdd
        ? created.id
        : serverSettings.activeCloudServerId,
    });

    setNewServerName('');
    setNewServerUrl('');
    setNewWorkspaceId('');
    setNewServerEnv('production');
    setNewSyncDir('bidirectional');
    setShowAddForm(false);
    setServerActionMsg(
      activateOnAdd
        ? `Added and activated "${created.name}".`
        : `Added "${created.name}" to your cloud servers.`
    );
    setTimeout(() => setServerActionMsg(''), 4000);
  };

  const handleActivateServer = async (serverId: string) => {
    setServerActionErr('');
    setServerActionMsg('');
    await onSaveServerSettings({
      ...serverSettings,
      activeCloudServerId: serverId,
    });
    const target = customServers.find((s) => s.id === serverId);
    setServerActionMsg(
      target
        ? `Switched active cloud endpoint to "${target.name}".`
        : 'Switched back to Built-in Workspace Server.'
    );
    setTimeout(() => setServerActionMsg(''), 3500);
  };

  const handleTestCustomServer = async (server: CustomCloudServer) => {
    setBusyServerId(server.id);
    setServerActionErr('');
    setServerActionMsg('');
    try {
      const result = await testCustomCloudServerConnection(
        server.url,
        server.workspaceId,
        server.name
      );
      const updatedServers = customServers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              lastTestedAt: result.checkedAt,
              lastStatus: (result.ok ? 'connected' : 'error') as
                | 'connected'
                | 'error',
              lastStatusMessage: result.ok
                ? `Connected (${result.latencyMs} ms${
                    result.statusCode ? ` · HTTP ${result.statusCode}` : ''
                  })`
                : result.error || 'Connection failed',
            }
          : s
      );
      await onSaveServerSettings({
        ...serverSettings,
        customCloudServers: updatedServers,
      });
      if (result.ok) {
        setServerActionMsg(
          `"${server.name}" responded in ${result.latencyMs} ms.`
        );
      } else {
        setServerActionErr(
          `Could not reach "${server.name}": ${result.error || 'Connection error'}`
        );
      }
    } finally {
      setBusyServerId(null);
    }
  };

  const handleSyncCustomServer = async (
    server: CustomCloudServer,
    direction: 'push' | 'pull'
  ) => {
    setBusyServerId(server.id);
    setServerActionErr('');
    setServerActionMsg('');
    try {
      const res = await syncWithCustomCloudServer({
        server,
        direction,
        currentProjects: allProjects,
        currentUsers: users,
      });
      const updatedServers = customServers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              lastSyncedAt: res.syncedAt,
              lastStatus: 'connected' as const,
              lastStatusMessage: res.message,
            }
          : s
      );
      await onSaveServerSettings({
        ...serverSettings,
        customCloudServers: updatedServers,
      });
      setServerActionMsg(res.message);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sync with cloud server.';
      const updatedServers = customServers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              lastStatus: 'error' as const,
              lastStatusMessage: msg,
            }
          : s
      );
      await onSaveServerSettings({
        ...serverSettings,
        customCloudServers: updatedServers,
      });
      setServerActionErr(msg);
    } finally {
      setBusyServerId(null);
    }
  };

  const handleRemoveCustomServer = async (server: CustomCloudServer) => {
    setServerActionErr('');
    setServerActionMsg('');
    const nextServers = customServers.filter((s) => s.id !== server.id);
    await onSaveServerSettings({
      ...serverSettings,
      customCloudServers: nextServers,
      activeCloudServerId:
        serverSettings.activeCloudServerId === server.id
          ? ''
          : serverSettings.activeCloudServerId,
    });
    setServerActionMsg(`Removed "${server.name}".`);
    setTimeout(() => setServerActionMsg(''), 3500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
          <h3 className="text-[15px] font-bold text-[#14253d] m-0 flex items-center gap-2">
            <Server className="w-4 h-4 text-[#2366a4]" />
            <span>Workspace Server &amp; Worksharing Settings</span>
          </h3>
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded bg-[#edf6ff] text-[#1c5580] border border-[#bdd7ee] uppercase">
            {form.environment}
          </span>
        </div>
        <p className="text-[12px] text-[#6c7e90] mb-4">
          Configure shared workspace server behavior, real-time synchronization intervals,
          and ISO 19650 deliverable validation rules across all collaborators.
        </p>

        {errorMessage && (
          <div className="mb-3 p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-semibold">
            {errorMessage}
          </div>
        )}

        {saveMessage && (
          <div className="mb-3 p-2.5 bg-[#eefaf4] border border-[#bde6cf] text-[#197a54] rounded-[6px] text-[12px] font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                Workspace Server Name
              </label>
              <input
                type="text"
                maxLength={120}
                required
                value={form.serverLabel}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, serverLabel: e.target.value }))
                }
                placeholder="Nicholas O'Dwyer Workspace Server"
                className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                Server Environment
              </label>
              <select
                value={form.environment}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    environment: e.target.value as ServerEnvironment,
                  }))
                }
                className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
              >
                <option value="production">Production (Live Delivery)</option>
                <option value="staging">Staging (Pre-Release)</option>
                <option value="sandbox">Sandbox (Testing)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                Presence Heartbeat Interval
              </label>
              <select
                value={form.presenceHeartbeatSeconds}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    presenceHeartbeatSeconds: Number(e.target.value),
                  }))
                }
                className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
              >
                <option value={15}>Every 15 seconds (High responsiveness)</option>
                <option value={25}>Every 25 seconds (Standard)</option>
                <option value={60}>Every 60 seconds (Low bandwidth)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                Default Workspace Export Format
              </label>
              <select
                value={form.defaultBackupFormat}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    defaultBackupFormat: e.target.value as BackupExportFormat,
                  }))
                }
                className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
              >
                <option value="json">Full Workspace JSON Archive (.json)</option>
                <option value="csv">MIDP Register CSV (.csv)</option>
                <option value="xls">Excel Workbook (.xls)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                Enterprise CDE Webhook Endpoint (Optional)
              </label>
              <input
                type="url"
                maxLength={300}
                value={form.webhookUrl}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, webhookUrl: e.target.value }))
                }
                placeholder="https://hooks.nicholasodwyer.com/midp-events"
                className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#e4ecf5] space-y-2.5">
            <div className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
              Sync &amp; ISO 19650 Server Governance
            </div>

            <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
              <input
                type="checkbox"
                checked={form.realtimeSyncEnabled}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    realtimeSyncEnabled: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-[#2366a4] cursor-pointer"
              />
              <span>
                <strong>Real-time Worksharing Sync</strong> — broadcast deliverable edits
                and collaborator presence live across connected sessions.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
              <input
                type="checkbox"
                checked={form.enforceUniqueDocNumbers}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    enforceUniqueDocNumbers: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-[#2366a4] cursor-pointer"
              />
              <span>
                <strong>Enforce Unique ISO 19650 Document Numbers</strong> — prevent duplicate
                9-segment document numbers within the same project register.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
              <input
                type="checkbox"
                checked={form.auditTrailEnabled}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    auditTrailEnabled: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-[#2366a4] cursor-pointer"
              />
              <span>
                <strong>Record Deliverable Audit Trail</strong> — log additions, edits, and
                deletions to the shared workspace audit history.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
              <input
                type="checkbox"
                checked={form.requireRevisionOnShared}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    requireRevisionOnShared: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-[#2366a4] cursor-pointer"
              />
              <span>
                <strong>Require Revision Code for Shared / Published Status</strong> — warn or
                prompt when marking deliverables as Shared, Published, or Accepted without a
                revision code.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoBackupPolicyEnabled}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    autoBackupPolicyEnabled: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-[#2366a4] cursor-pointer"
              />
              <span>
                <strong>Enable Workspace Auto-Backup Policy</strong> — recommend periodic
                local snapshot backups across team workstations.
              </span>
            </label>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() =>
                setForm({
                  ...defaultWorkspaceServerSettings(),
                  activeCloudServerId: serverSettings.activeCloudServerId,
                  customCloudServers: serverSettings.customCloudServers,
                })
              }
              className="bg-white border border-[#cbd6e4] hover:bg-[#f1f5fa] text-[#475e77] rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="bg-[#2366a4] text-white hover:bg-[#194f82] disabled:opacity-60 rounded-[6px] px-4 py-2 text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Server Settings'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Right Column: Active Cloud Server Endpoint & Test */}
      <div className="space-y-4">
        <div className="bg-[#f8fbff] border border-[#d3e2f2] rounded-[9px] p-5 text-[12px] text-[#334a64] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[14px] font-bold text-[#14253d] m-0 flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-[#2366a4]" />
              <span>Active Server Endpoint</span>
            </h4>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#eefaf4] text-[#197a54] border border-[#bde6cf] uppercase">
              {activeCustomServer ? 'Custom Cloud' : 'Built-in'}
            </span>
          </div>

          <div className="space-y-2 text-[12px]">
            <div className="flex justify-between gap-2 py-1 border-b border-[#dce6f2]">
              <span className="text-[#6c7e90]">Active Node:</span>
              <span className="font-bold text-[#14253d] truncate max-w-[180px]">
                {activeCustomServer
                  ? activeCustomServer.name
                  : 'Cloudflare Workers & D1'}
              </span>
            </div>
            <div className="flex justify-between gap-2 py-1 border-b border-[#dce6f2]">
              <span className="text-[#6c7e90]">Endpoint:</span>
              <span
                className="font-mono font-bold text-[#2b4c6e] truncate max-w-[180px]"
                title={
                  activeCustomServer
                    ? activeCustomServer.url
                    : 'Cloudflare Workers + D1 + R2'
                }
              >
                {activeCustomServer ? activeCustomServer.url : '/api (Cloudflare Workers)'}
              </span>
            </div>
            <div className="flex justify-between gap-2 py-1 border-b border-[#dce6f2]">
              <span className="text-[#6c7e90]">Database ID:</span>
              <span className="font-mono text-[#14253d] truncate max-w-[180px]">
                {activeCustomServer?.workspaceId || 'information-management-db'}
              </span>
            </div>
            <div className="flex justify-between gap-2 py-1 border-b border-[#dce6f2]">
              <span className="text-[#6c7e90]">Storage Engine:</span>
              <span className="font-semibold text-[#14253d]">
                {activeCustomServer ? 'Custom Cloud + Cloudflare D1' : 'Cloudflare D1 + R2 Storage'}
              </span>
            </div>
            {serverSettings.updatedAt && (
              <div className="flex justify-between gap-2 py-1 border-b border-[#dce6f2]">
                <span className="text-[#6c7e90]">Last Saved:</span>
                <span className="font-semibold text-[#14253d]">
                  {new Date(serverSettings.updatedAt).toLocaleString()}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleTestServer}
            disabled={testing}
            className="w-full bg-white border border-[#b5d5ef] hover:bg-[#edf6ff] text-[#205a87] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>
              {testing
                ? 'Checking Server...'
                : activeCustomServer
                ? `Test ${activeCustomServer.name}`
                : 'Test Built-in Server'}
            </span>
          </button>

          {activeCustomServer && (
            <button
              type="button"
              onClick={() => handleActivateServer('')}
              className="w-full bg-white border border-[#cbd6e4] hover:bg-[#f1f5fa] text-[#475e77] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer transition-colors"
            >
              Switch Back to Built-in Server
            </button>
          )}

          {diagnostic && (
            <div
              className={`p-3 rounded-[7px] border text-[11px] space-y-1 ${
                diagnostic.ok
                  ? 'bg-[#eefaf4] border-[#bde6cf] text-[#197a54]'
                  : 'bg-[#fdf2f2] border-[#f5c2c5] text-[#b73b42]'
              }`}
            >
              <div className="font-bold">
                {diagnostic.ok
                  ? `Connected to ${diagnostic.serverName} (${diagnostic.latencyMs} ms)`
                  : `Connection Check Failed (${diagnostic.serverName})`}
              </div>
              <div className="font-mono break-all opacity-90">
                {diagnostic.endpointUrl}
                {diagnostic.statusCode ? ` · HTTP ${diagnostic.statusCode}` : ''}
              </div>
              <div>
                Checked at {new Date(diagnostic.checkedAt).toLocaleTimeString()}
              </div>
              {diagnostic.error && <div className="break-words">{diagnostic.error}</div>}
            </div>
          )}
        </div>

        {/* Separate Testing Environment & Demonstration Sandbox */}
        <div className="bg-[#fbfcfe] border border-[#d3e2f2] rounded-[9px] p-5 text-[12px] text-[#334a64] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[14px] font-bold text-[#14253d] m-0">
              Testing Environment &amp; Demo Data
            </h4>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase border ${
                activeEnvironment === 'testing'
                  ? 'bg-[#fff8e7] text-[#855400] border-[#f2dca6]'
                  : 'bg-[#eefaf4] text-[#197a54] border-[#bde6cf]'
              }`}
            >
              {activeEnvironment}
            </span>
          </div>
          <p className="m-0 text-[#6c7e90] leading-relaxed">
            Isolates demonstration MIDP/TIDP registers from live Production projects in Cloudflare
            D1.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSwitchEnvironment('production')}
              className={`py-1.5 px-2.5 rounded-[6px] text-[11px] font-bold border cursor-pointer transition-colors ${
                activeEnvironment === 'production'
                  ? 'bg-[#2366a4] text-white border-[#2366a4]'
                  : 'bg-white text-[#14253d] border-[#cbd6e4] hover:bg-[#edf6ff]'
              }`}
            >
              Production
            </button>
            <button
              type="button"
              onClick={() => onSwitchEnvironment('testing')}
              className={`py-1.5 px-2.5 rounded-[6px] text-[11px] font-bold border cursor-pointer transition-colors ${
                activeEnvironment === 'testing'
                  ? 'bg-[#a36c06] text-white border-[#a36c06]'
                  : 'bg-white text-[#14253d] border-[#cbd6e4] hover:bg-[#fff8e7]'
              }`}
            >
              Testing Sandbox
            </button>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={testingEnvBusy}
              onClick={async () => {
                setTestingEnvBusy(true);
                try {
                  await onSeedTestingDemo();
                } finally {
                  setTestingEnvBusy(false);
                }
              }}
              className="w-full bg-white border border-[#b5d5ef] hover:bg-[#edf6ff] text-[#205a87] rounded-[6px] py-1.5 px-3 text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {testingEnvBusy ? 'Working...' : 'Seed Testing Demo Projects'}
            </button>
            <button
              type="button"
              disabled={testingEnvBusy}
              onClick={async () => {
                setTestingEnvBusy(true);
                try {
                  await onResetTestingDemo();
                } finally {
                  setTestingEnvBusy(false);
                }
              }}
              className="w-full bg-white border border-[#f0c2c5] hover:bg-[#ffeeee] text-[#a53e46] rounded-[6px] py-1.5 px-3 text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              Reset Testing Sandbox Data
            </button>
          </div>
        </div>
      </div>

      {/* Full-Width Section: My Cloud Servers (Add, Test, Push/Pull Sync, Switch) */}
      <div className="lg:col-span-3 bg-[#fbfcfe] border border-[#d3e2f2] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
        <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-[#14253d] m-0 flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#2366a4]" />
              <span>My Custom Cloud Servers ({customServers.length})</span>
            </h3>
            <p className="text-[12px] text-[#6c7e90] m-0 mt-0.5">
              Connect your own cloud server endpoint (self-hosted Node/Express, NAS, or
              company REST server) to store, push, and pull MIDP &amp; TIDP workspaces.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setServerActionErr('');
            }}
            className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddForm ? 'Cancel' : 'Add Cloud Server'}</span>
          </button>
        </div>

        {serverActionErr && (
          <div className="p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-semibold">
            {serverActionErr}
          </div>
        )}

        {serverActionMsg && (
          <div className="p-2.5 bg-[#eefaf4] border border-[#bde6cf] text-[#197a54] rounded-[6px] text-[12px] font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{serverActionMsg}</span>
          </div>
        )}

        {showAddForm && (
          <form
            onSubmit={handleAddCustomServer}
            className="bg-white border border-[#c5ddf5] rounded-[8px] p-4 space-y-3"
          >
            <div className="text-[13px] font-bold text-[#14253d]">
              Register New Cloud Server Endpoint
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Server Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newServerName}
                  onChange={(e) => setNewServerName(e.target.value)}
                  placeholder="e.g. NOD Dublin Server"
                  className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                />
              </div>

              <div className="flex flex-col gap-1 sm:col-span-2">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Server Endpoint URL
                </label>
                <input
                  type="url"
                  required
                  maxLength={300}
                  value={newServerUrl}
                  onChange={(e) => setNewServerUrl(e.target.value)}
                  placeholder="https://midp-cloud.yourcompany.com"
                  className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Workspace ID (Optional)
                </label>
                <input
                  type="text"
                  maxLength={128}
                  value={newWorkspaceId}
                  onChange={(e) => setNewWorkspaceId(e.target.value)}
                  placeholder="e.g. nod-prod-01"
                  className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Environment
                </label>
                <select
                  value={newServerEnv}
                  onChange={(e) =>
                    setNewServerEnv(e.target.value as ServerEnvironment)
                  }
                  className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                >
                  <option value="production">Production</option>
                  <option value="staging">Staging</option>
                  <option value="sandbox">Sandbox</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Sync Mode
                </label>
                <select
                  value={newSyncDir}
                  onChange={(e) =>
                    setNewSyncDir(e.target.value as CloudSyncDirection)
                  }
                  className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                >
                  <option value="bidirectional">Bidirectional (Push &amp; Pull)</option>
                  <option value="push">Push to Cloud Server</option>
                  <option value="pull">Pull from Cloud Server</option>
                  <option value="manual">Manual Sync Only</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-[12px] text-[#263449] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activateOnAdd}
                    onChange={(e) => setActivateOnAdd(e.target.checked)}
                    className="accent-[#2366a4] cursor-pointer"
                  />
                  <span>Set as active cloud server immediately</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="bg-white border border-[#cbd6e4] hover:bg-[#f1f5fa] text-[#475e77] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-4 py-1.5 text-[12px] font-bold cursor-pointer"
              >
                Save Cloud Server
              </button>
            </div>
          </form>
        )}

        {/* Built-in + Custom Server List */}
        <div className="space-y-2.5">
          <div
            className={`bg-white border rounded-[8px] p-3.5 flex flex-wrap items-center justify-between gap-3 ${
              !activeCustomServer
                ? 'border-[#2366a4] ring-1 ring-[#2366a4]/15'
                : 'border-[#dce6f2]'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-[13px] text-[#14253d]">
                  Built-in Cloudflare Workers &amp; D1 Workspace
                </span>
                {!activeCustomServer && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#eefaf4] text-[#197a54] border border-[#bde6cf]">
                    Active Default
                  </span>
                )}
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#f1f5fa] text-[#475e77] border border-[#dce6f2] uppercase">
                  Cloudflare Access &amp; RBAC Enforced
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#6c7e90] mt-0.5">
                Cloudflare D1 SQLite · Cloudflare R2 Object Storage · Cloudflare Access · Workers API
              </div>
            </div>
            {activeCustomServer && (
              <button
                type="button"
                onClick={() => handleActivateServer('')}
                className="h-[32px] px-3 bg-white hover:bg-[#edf6ff] text-[#2366a4] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer"
              >
                Use Built-in Cloud Workspace
              </button>
            )}
          </div>

          {customServers.length === 0 ? (
            <div className="bg-white border border-dashed border-[#cbd6e4] rounded-[8px] p-5 text-center text-[12px] text-[#6c7e90]">
              No custom cloud servers added yet. Click{' '}
              <strong>Add Cloud Server</strong> above to connect your own server URL.
            </div>
          ) : (
            customServers.map((srv) => {
              const isActive = srv.id === serverSettings.activeCloudServerId;
              const isBusy = busyServerId === srv.id;
              return (
                <div
                  key={srv.id}
                  className={`bg-white border rounded-[8px] p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                    isActive
                      ? 'border-[#2366a4] ring-1 ring-[#2366a4]/15'
                      : 'border-[#dce6f2]'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-[13px] text-[#14253d]">
                        {srv.name}
                      </span>
                      {isActive && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#eefaf4] text-[#197a54] border border-[#bde6cf]">
                          Active
                        </span>
                      )}
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#edf6ff] text-[#1c5580] border border-[#bdd7ee] uppercase">
                        {srv.environment}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#f8fafc] text-[#475e77] border border-[#dce6f2]">
                        {srv.syncDirection}
                      </span>
                    </div>

                    <div className="text-[11px] font-mono text-[#2b4c6e] break-all">
                      {srv.url}
                      {srv.workspaceId ? ` · Workspace: ${srv.workspaceId}` : ''}
                    </div>

                    {srv.lastStatusMessage && (
                      <div
                        className={`text-[11px] ${
                          srv.lastStatus === 'error'
                            ? 'text-[#b73b42]'
                            : srv.lastStatus === 'connected'
                            ? 'text-[#197a54]'
                            : 'text-[#6c7e90]'
                        }`}
                      >
                        {srv.lastStatusMessage}
                        {srv.lastSyncedAt
                          ? ` · Synced ${new Date(srv.lastSyncedAt).toLocaleTimeString()}`
                          : srv.lastTestedAt
                          ? ` · Tested ${new Date(srv.lastTestedAt).toLocaleTimeString()}`
                          : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleActivateServer(srv.id)}
                        className="h-[30px] px-2.5 bg-[#edf6ff] hover:bg-[#dceefa] text-[#1c5580] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer disabled:opacity-55"
                      >
                        Set Active
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTestCustomServer(srv)}
                      className="h-[30px] px-2.5 bg-white hover:bg-[#edf6ff] text-[#2366a4] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-55"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`}
                      />
                      <span>Test</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSyncCustomServer(srv, 'push')}
                      className="h-[30px] px-2.5 bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#c5d3e1] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-55"
                      title="Push current workspace projects & deliverables to this server"
                    >
                      <ArrowUpFromLine className="w-3 h-3 text-[#2366a4]" />
                      <span>Push</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSyncCustomServer(srv, 'pull')}
                      className="h-[30px] px-2.5 bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#c5d3e1] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-55"
                      title="Pull workspace projects & deliverables from this server"
                    >
                      <ArrowDownToLine className="w-3 h-3 text-[#197a54]" />
                      <span>Pull</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRemoveCustomServer(srv)}
                      aria-label={`Remove ${srv.name}`}
                      className="h-[30px] px-2 bg-white hover:bg-[#ffeeee] text-[#a53e46] border border-[#f0c2c5] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center disabled:opacity-55"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface LocalBackupSettingsPanelProps {
  project: Project;
  allProjects: Project[];
  backupSettings: LocalBackupSettings;
  snapshots: LocalBackupSnapshot[];
  onSaveBackupSettings: (settings: LocalBackupSettings) => void;
  onCreateSnapshot: (label?: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onClearSnapshots: () => void;
  onRestoreBackupProjects: (projects: Project[], sourceLabel: string) => void;
}

export const LocalBackupSettingsPanel: React.FC<LocalBackupSettingsPanelProps> = ({
  project,
  allProjects,
  backupSettings,
  snapshots,
  onSaveBackupSettings,
  onCreateSnapshot,
  onDeleteSnapshot,
  onClearSnapshots,
  onRestoreBackupProjects,
}) => {
  const [form, setForm] = useState<LocalBackupSettings>(backupSettings);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [savedFeedback, setSavedFeedback] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { isInstallable, isInstalled, install } = usePWAInstall();

  useEffect(() => {
    setForm(backupSettings);
  }, [backupSettings]);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveBackupSettings(form);
    setSavedFeedback('Saved cloud backup preferences to your Cloudflare D1 profile.');
    setTimeout(() => setSavedFeedback(''), 3000);
  };

  const handleUploadBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreError('');
    try {
      const text = await file.text();
      const parsedProjects = parseWorkspaceBackupArchive(text);
      onRestoreBackupProjects(parsedProjects, file.name);
    } catch (err) {
      setRestoreError(
        err instanceof Error ? err.message : 'Unable to parse backup JSON file.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRestoreSnapshot = (snap: LocalBackupSnapshot) => {
    setRestoreError('');
    try {
      const parsedProjects = parseWorkspaceBackupArchive(snap.dataJson);
      onRestoreBackupProjects(parsedProjects, snap.label);
    } catch (err) {
      setRestoreError(
        err instanceof Error ? err.message : 'Snapshot archive is invalid.'
      );
    }
  };

  const totalBytes = getLocalSnapshotTotalBytes(snapshots);
  const totalDeliverables = allProjects.reduce(
    (sum, p) => sum + (p.rows.length > 0 ? p.rows.length : p.deliverableCount ?? 0),
    0
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-6">
        <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <h3 className="text-[15px] font-bold text-[#14253d] mb-1 flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#2366a4]" />
            <span>Cloud Backup &amp; Recovery Snapshot Settings</span>
          </h3>
          <p className="text-[12px] text-[#6c7e90] mb-4">
            Configure automatic Cloudflare D1 &amp; R2 recovery snapshots and default offline
            backup exports for your account.
          </p>

          {savedFeedback && (
            <div className="mb-3 p-2.5 bg-[#eefaf4] border border-[#bde6cf] text-[#197a54] rounded-[6px] text-[12px] font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{savedFeedback}</span>
            </div>
          )}

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Auto-Snapshot Interval
                </label>
                <select
                  value={form.snapshotIntervalMinutes}
                  disabled={!form.autoSnapshotEnabled}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      snapshotIntervalMinutes: Number(e.target.value),
                    }))
                  }
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] disabled:opacity-55 focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                >
                  <option value={5}>Every 5 minutes</option>
                  <option value={15}>Every 15 minutes</option>
                  <option value={30}>Every 30 minutes</option>
                  <option value={60}>Every 60 minutes</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Snapshot Retention Limit
                </label>
                <select
                  value={form.maxLocalSnapshots}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      maxLocalSnapshots: Number(e.target.value),
                    }))
                  }
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                >
                  <option value={3}>Keep last 3 cloud snapshots</option>
                  <option value={5}>Keep last 5 cloud snapshots</option>
                  <option value={10}>Keep last 10 cloud snapshots</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Preferred Manual Backup Format
                </label>
                <select
                  value={form.preferredExportFormat}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      preferredExportFormat: e.target.value as BackupExportFormat,
                    }))
                  }
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                >
                  <option value="json">
                    Full Workspace JSON Archive (Projects, Code Lists &amp; Deliverables)
                  </option>
                  <option value="csv">Active Project CSV ({project.code}_MIDP.csv)</option>
                  <option value="xls">Active Project Excel ({project.code}_MIDP.xls)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2.5 text-[12px] text-[#263449] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.autoSnapshotEnabled}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      autoSnapshotEnabled: e.target.checked,
                    }))
                  }
                  className="accent-[#2366a4] cursor-pointer"
                />
                <span>
                  Automatically save Cloudflare D1 &amp; R2 recovery snapshots while working
                </span>
              </label>

              <label className="flex items-center gap-2.5 text-[12px] text-[#263449] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.includeAuditLogsInBackup}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      includeAuditLogsInBackup: e.target.checked,
                    }))
                  }
                  className="accent-[#2366a4] cursor-pointer"
                />
                <span>Include project audit log entries inside JSON backup files</span>
              </label>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setForm(defaultLocalBackupSettings())}
                className="bg-white border border-[#cbd6e4] hover:bg-[#f1f5fa] text-[#475e77] rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
              <button
                type="submit"
                className="bg-[#2366a4] text-white hover:bg-[#194f82] rounded-[6px] px-4 py-2 text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
              >
                <Save className="w-4 h-4" />
                <span>Save Cloud Backup Settings</span>
              </button>
            </div>
          </form>
        </div>

        <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div>
              <h3 className="text-[15px] font-bold text-[#14253d] m-0">
                Saved Cloud Snapshots ({snapshots.length})
              </h3>
              <p className="text-[12px] text-[#6c7e90] m-0 mt-0.5">
                Stored in Cloudflare D1 &amp; R2 under your user profile for point-in-time recovery.
              </p>
            </div>
            {snapshots.length > 0 && (
              <button
                type="button"
                onClick={onClearSnapshots}
                className="bg-white hover:bg-[#ffeeee] text-[#a53e46] border border-[#f0c2c5] rounded-[6px] px-3 py-1.5 text-[11px] font-bold cursor-pointer"
              >
                Clear Cloud Snapshots
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder={`Optional label (e.g. Pre-Submission ${project.code})`}
              maxLength={80}
              className="flex-1 min-w-[200px] h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[12px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
            />
            <button
              type="button"
              onClick={() => {
                onCreateSnapshot(
                  snapshotLabel.trim() || `Manual Snapshot (${project.code})`
                );
                setSnapshotLabel('');
              }}
              className="h-[36px] bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-3.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Snapshot Now</span>
            </button>
          </div>

          {restoreError && (
            <div className="mb-3 p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-semibold">
              {restoreError}
            </div>
          )}

          {snapshots.length === 0 ? (
            <div className="bg-white border border-dashed border-[#cbd6e4] rounded-[8px] p-6 text-center text-[12px] text-[#6c7e90]">
              No cloud recovery snapshots saved yet. Click{' '}
              <strong>Save Snapshot Now</strong> to create a recovery point.
            </div>
          ) : (
            <div className="space-y-2.5">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="bg-white border border-[#dce6f2] rounded-[8px] p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[13px] text-[#14253d] truncate">
                      {snap.label}
                    </div>
                    <div className="text-[11px] text-[#6c7e90] mt-0.5">
                      {new Date(snap.createdAt).toLocaleString()} · {snap.projectCount}{' '}
                      projects · {snap.deliverableCount} deliverables ·{' '}
                      {Math.max(1, Math.round(snap.sizeBytes / 1024))} KB
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `NOD_Snapshot_${snap.createdAt.slice(0, 10)}.json`,
                          snap.dataJson,
                          'application/json;charset=utf-8'
                        )
                      }
                      className="h-[30px] px-2.5 bg-white hover:bg-[#edf6ff] text-[#2366a4] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRestoreSnapshot(snap)}
                      className="h-[30px] px-2.5 bg-[#edf6ff] hover:bg-[#dceefa] text-[#1c5580] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(snap.id)}
                      aria-label={`Delete snapshot ${snap.label}`}
                      className="h-[30px] px-2 bg-white hover:bg-[#ffeeee] text-[#a53e46] border border-[#f0c2c5] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <div className="bg-[#f8fbff] border border-[#d3e2f2] rounded-[9px] p-5 space-y-3">
          <h4 className="text-[14px] font-bold text-[#14253d] m-0">
            Manual Backup &amp; Restore
          </h4>
          <p className="text-[12px] text-[#6c7e90] m-0 leading-relaxed">
            Download an offline archive to your computer or restore projects from a
            previously exported JSON backup.
          </p>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() =>
                downloadWorkspaceJsonBackup(allProjects, form.includeAuditLogsInBackup)
              }
              className="w-full bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Full Workspace (.json)</span>
            </button>

            <button
              type="button"
              onClick={() => exportToCSV(project)}
              className="w-full bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#c5d3e1] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#2366a4]" />
              <span>Export {project.code} CSV</span>
            </button>

            <button
              type="button"
              onClick={() => exportToExcel(project)}
              className="w-full bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#c5d3e1] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#197a54]" />
              <span>Export {project.code} Excel (.xls)</span>
            </button>

            <label className="w-full bg-white hover:bg-[#edf6ff] text-[#205a87] border border-[#b5d5ef] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>Restore Workspace from (.json)</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleUploadBackupFile}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 text-[12px] space-y-2">
          <h4 className="text-[14px] font-bold text-[#14253d] m-0">
            Cloud Backup Summary
          </h4>
          <div className="flex justify-between py-1 border-b border-[#edf2f7]">
            <span className="text-[#6c7e90]">Workspace Scope:</span>
            <span className="font-bold text-[#14253d]">
              {allProjects.length} projects · {totalDeliverables} rows
            </span>
          </div>
          <div className="flex justify-between py-1 border-b border-[#edf2f7]">
            <span className="text-[#6c7e90]">Saved Snapshots:</span>
            <span className="font-bold text-[#14253d]">
              {snapshots.length} / {form.maxLocalSnapshots}
            </span>
          </div>
          <div className="flex justify-between py-1 border-b border-[#edf2f7]">
            <span className="text-[#6c7e90]">D1 / R2 Archive Size:</span>
            <span className="font-bold text-[#14253d]">
              {Math.round(totalBytes / 1024)} KB
            </span>
          </div>
          {backupSettings.lastSnapshotAt && (
            <div className="flex justify-between py-1">
              <span className="text-[#6c7e90]">Last Snapshot:</span>
              <span className="font-semibold text-[#14253d]">
                {new Date(backupSettings.lastSnapshotAt).toLocaleTimeString()}
              </span>
            </div>
          )}
        </div>

        <div className="bg-[#f4f9ff] border border-[#c5ddf5] rounded-[9px] p-5 space-y-3">
          <h4 className="text-[14px] font-bold text-[#14253d] m-0 flex items-center gap-1.5">
            <MonitorDown className="w-4 h-4 text-[#2366a4]" />
            <span>PC Desktop App Installer</span>
          </h4>
          <p className="text-[12px] text-[#475e77] m-0 leading-relaxed">
            {isInstalled
              ? 'Currently running as an installed standalone desktop application.'
              : 'Download a standalone PC launcher to add Desktop & Start Menu shortcuts while keeping live workspace synchronization.'}
          </p>

          <div className="space-y-2">
            {isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={() => install()}
                className="w-full bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <MonitorDown className="w-3.5 h-3.5" />
                <span>Install Desktop App Now</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => downloadWindowsExeInstaller()}
              className="w-full bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Windows App (.exe)</span>
            </button>

            <button
              type="button"
              onClick={() => downloadWindowsDesktopInstaller()}
              className="w-full bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#b5d5ef] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#2366a4]" />
              <span>Download Windows Script (.cmd)</span>
            </button>

            <button
              type="button"
              onClick={() => downloadWindowsUrlShortcut()}
              className="w-full bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#c5d3e1] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#2366a4]" />
              <span>Download Windows Shortcut (.url)</span>
            </button>

            <button
              type="button"
              onClick={() => downloadMacDesktopLauncher()}
              className="w-full bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#c5d3e1] rounded-[6px] py-2 px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#2366a4]" />
              <span>Download macOS Launcher (.command)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
