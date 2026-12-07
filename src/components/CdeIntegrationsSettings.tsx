import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FolderSync,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
  Wrench,
} from 'lucide-react';
import {
  CdeAuthMethod,
  CdeIntegrationConfig,
  CdeSyncFrequency,
  ExternalIntegrationProvider,
  ExternalIntegrationRecord,
  FIELDS,
  Project,
  PwAttributeMapping,
  PwEnvironment,
  PwFolder,
  PwMappingDirection,
  UserRole,
  WsgConnectionTestResponse,
} from '../types';
import {
  defaultCdeIntegrationConfig,
  deletePwAttributeMapping,
  disconnectCdeIntegration,
  listProjectExternalIntegrations,
  recordPwAuditLog,
  runCdeSyncWorkflow,
  saveCdeConfigDoc,
  saveCdeCredentialsApi,
  saveProjectExternalIntegration,
  savePwAttributeMapping,
  testCdeConnectionApi,
  testProjectExternalIntegration,
} from '../services/projectwiseCdeService';
import { uid } from '../utils/helpers';

interface CdeIntegrationsSettingsProps {
  project: Project;
  cdeConfig: CdeIntegrationConfig | null;
  pwEnvironments: PwEnvironment[];
  pwAttributeMappings: PwAttributeMapping[];
  pwFolders: PwFolder[];
  actorUid: string;
  actorEmail: string;
  userRole: UserRole;
  canManage: boolean;
  onNotify: (message: string, tone: 'info' | 'warning' | 'success') => void;
}

const MIDP_TARGET_FIELDS: Array<{ value: string; label: string }> = [
  ...FIELDS.map(([key, label]) => ({ value: String(key), label })),
  { value: 'taskTeam', label: 'TASK TEAM' },
  { value: 'plannedIssue', label: 'PLANNED ISSUE DATE' },
  { value: 'projectWiseId', label: 'PROJECTWISE GUID' },
];

export const CdeIntegrationsSettings: React.FC<CdeIntegrationsSettingsProps> = ({
  project,
  cdeConfig,
  pwEnvironments,
  pwAttributeMappings,
  pwFolders,
  actorUid,
  actorEmail,
  userRole,
  canManage,
  onNotify,
}) => {
  const effectiveConfig = cdeConfig || defaultCdeIntegrationConfig(project.id);

  // Configuration form state
  const [enabled, setEnabled] = useState(effectiveConfig.enabled);
  const [serverUrl, setServerUrl] = useState(effectiveConfig.serverUrl);
  const [authMethod, setAuthMethod] = useState<CdeAuthMethod>(effectiveConfig.authMethod);
  const [repositoryId, setRepositoryId] = useState(effectiveConfig.repositoryId);
  const [classDisplayLabel, setClassDisplayLabel] = useState(
    effectiveConfig.classDisplayLabel || 'Document'
  );
  const [environmentName, setEnvironmentName] = useState(
    effectiveConfig.environmentName || ''
  );
  const [rootFolder, setRootFolder] = useState(effectiveConfig.rootFolder || '');
  const [rootFolderGuid, setRootFolderGuid] = useState(effectiveConfig.rootFolderGuid || '');
  const [syncFrequency, setSyncFrequency] = useState<CdeSyncFrequency>(
    effectiveConfig.syncFrequency || 'manual'
  );
  const [allowWriteBack, setAllowWriteBack] = useState(effectiveConfig.allowWriteBack);
  const [allowTemplateCreation, setAllowTemplateCreation] = useState(
    effectiveConfig.allowTemplateCreation
  );

  // Ephemeral credential state — never persisted in browser storage or returned by API
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [oauthToken, setOauthToken] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [tokenUrl, setTokenUrl] = useState('');
  const [scope, setScope] = useState('pw-wsg');

  // Action & feedback state
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<WsgConnectionTestResponse | null>(null);
  const [formError, setFormError] = useState('');

  // Attribute mapping editor state
  const [mapId, setMapId] = useState('');
  const [pwAttribute, setPwAttribute] = useState('');
  const [pwDisplayLabel, setPwDisplayLabel] = useState('');
  const [midpField, setMidpField] = useState('documentNumber');
  const [direction, setDirection] = useState<PwMappingDirection>('pw_to_midp');
  const [savingMap, setSavingMap] = useState(false);

  // Connected External Systems (SharePoint, Teams, ACC, Power BI, Gemini)
  const [externalIntegrations, setExternalIntegrations] = useState<ExternalIntegrationRecord[]>([]);
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);
  const [extProvider, setExtProvider] = useState<ExternalIntegrationProvider>('sharepoint');
  const [extEndpointUrl, setExtEndpointUrl] = useState('');
  const [extTenantOrWorkspace, setExtTenantOrWorkspace] = useState('');
  const [extAuthMethod, setExtAuthMethod] = useState('oauth2');
  const [extSecretToken, setExtSecretToken] = useState('');
  const [extEnabled, setExtEnabled] = useState(true);
  const [extBusy, setExtBusy] = useState(false);

  useEffect(() => {
    const cfg = cdeConfig || defaultCdeIntegrationConfig(project.id);
    setEnabled(cfg.enabled);
    setServerUrl(cfg.serverUrl);
    setAuthMethod(cfg.authMethod);
    setRepositoryId(cfg.repositoryId);
    setClassDisplayLabel(cfg.classDisplayLabel || 'Document');
    setEnvironmentName(cfg.environmentName || '');
    setRootFolder(cfg.rootFolder || '');
    setRootFolderGuid(cfg.rootFolderGuid || '');
    setSyncFrequency(cfg.syncFrequency || 'manual');
    setAllowWriteBack(cfg.allowWriteBack);
    setAllowTemplateCreation(cfg.allowTemplateCreation);
    setUsername('');
    setPassword('');
    setOauthToken('');
    setClientId('');
    setClientSecret('');
    setTokenUrl('');
    setTestResult(null);
    setFormError('');
  }, [project.id, cdeConfig?.id, cdeConfig?.status, cdeConfig?.lastSyncAt]);

  useEffect(() => {
    let cancelled = false;
    void listProjectExternalIntegrations(project.id)
      .then((res) => {
        if (cancelled) return;
        setExternalIntegrations(res.integrations || []);
        setServerGeminiConfigured(res.serverGeminiConfigured);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  useEffect(() => {
    const existing = externalIntegrations.find((x) => x.provider === extProvider);
    if (existing) {
      setExtEnabled(existing.enabled);
      setExtAuthMethod(existing.authMethod || 'oauth2');
      setExtEndpointUrl(String(existing.config?.endpointUrl || existing.config?.siteUrl || existing.config?.webhookUrl || ''));
      setExtTenantOrWorkspace(String(existing.config?.workspaceId || existing.config?.tenantId || existing.config?.hubId || ''));
      setExtSecretToken('');
    } else {
      setExtEnabled(true);
      setExtAuthMethod(extProvider === 'gemini' ? 'workers_secret' : 'oauth2');
      setExtEndpointUrl('');
      setExtTenantOrWorkspace('');
      setExtSecretToken('');
    }
  }, [extProvider, externalIntegrations]);

  const validateBaseInputs = (): string | null => {
    const cleanUrl = serverUrl.trim();
    if (!cleanUrl) return 'ProjectWise Web Services URL is required.';
    try {
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return 'ProjectWise Web Services URL must use https:// or http://.';
      }
    } catch {
      return 'Enter a valid ProjectWise WSG URL (e.g. https://pw.company.com/ws/v2.8).';
    }
    if (!repositoryId.trim()) return 'ProjectWise Repository ID is required.';
    return null;
  };

  const buildPayload = (isEnabledOverride?: boolean) => ({
    serverUrl: serverUrl.trim(),
    authMethod,
    username: username.trim() || undefined,
    password: password || undefined,
    oauthToken: oauthToken.trim() || undefined,
    clientId: clientId.trim() || undefined,
    clientSecret: clientSecret || undefined,
    tokenUrl: tokenUrl.trim() || undefined,
    scope: scope.trim() || undefined,
    repositoryId: repositoryId.trim(),
    classDisplayLabel: classDisplayLabel.trim() || 'Document',
    environmentName: environmentName.trim(),
    rootFolder: rootFolder.trim(),
    rootFolderGuid: rootFolderGuid.trim(),
    syncFrequency,
    enabled: isEnabledOverride !== undefined ? isEnabledOverride : enabled,
  });

  const handleTestConnection = async () => {
    setFormError('');
    const err = validateBaseInputs();
    if (err) {
      setFormError(err);
      return;
    }
    setBusyAction('test');
    try {
      const result = await testCdeConnectionApi(project.id, buildPayload());
      setTestResult(result);
      await saveCdeConfigDoc({
        project,
        actorUid,
        actorEmail,
        config: {
          ...effectiveConfig,
          enabled,
          serverUrl: serverUrl.trim(),
          authMethod,
          repositoryId: repositoryId.trim(),
          classDisplayLabel: classDisplayLabel.trim() || 'Document',
          environmentName: environmentName.trim(),
          rootFolder: rootFolder.trim(),
          rootFolderGuid: rootFolderGuid.trim(),
          syncFrequency,
          allowWriteBack,
          allowTemplateCreation,
          status: result.ok ? 'connected' : result.status,
          wsgVersion: result.wsgVersion || effectiveConfig.wsgVersion || '',
          lastTestedAt: result.checkedAt,
          lastError: result.ok ? '' : result.message,
        },
      });
      await recordPwAuditLog({
        project,
        actorUid,
        actorEmail,
        userRole,
        eventType: 'connection_tested',
        target: repositoryId.trim() || serverUrl.trim(),
        status: result.ok ? 'success' : 'failure',
        errorMessage: result.ok ? undefined : result.message,
        summary: result.ok
          ? `WSG connection succeeded (${result.latencyMs ?? 0}ms).`
          : `WSG connection test failed: ${result.message}`,
      });
      onNotify(result.message, result.ok ? 'success' : 'warning');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unable to test WSG connection.';
      setFormError(msg);
      onNotify(msg, 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const err = validateBaseInputs();
    if (err) {
      setFormError(err);
      return;
    }
    setBusyAction('save');
    try {
      const hasSecretInputs = Boolean(
        password || oauthToken.trim() || (clientId.trim() && clientSecret)
      );
      const savedMeta = await saveCdeCredentialsApi(project.id, buildPayload(true));

      const writeBackChanged =
        allowWriteBack !== effectiveConfig.allowWriteBack ||
        allowTemplateCreation !== effectiveConfig.allowTemplateCreation;

      await saveCdeConfigDoc({
        project,
        actorUid,
        actorEmail,
        config: {
          ...effectiveConfig,
          enabled: true,
          serverUrl: serverUrl.trim(),
          authMethod,
          usernameHint: savedMeta.usernameHint || effectiveConfig.usernameHint || '',
          repositoryId: repositoryId.trim(),
          classDisplayLabel: classDisplayLabel.trim() || 'Document',
          environmentName: environmentName.trim(),
          rootFolder: rootFolder.trim(),
          rootFolderGuid: rootFolderGuid.trim(),
          syncFrequency,
          allowWriteBack,
          allowTemplateCreation,
          hasSavedCredentials:
            savedMeta.hasSavedCredentials || effectiveConfig.hasSavedCredentials,
          credentialStorageMode: savedMeta.storageMode,
          secretName: savedMeta.secretName,
          status:
            effectiveConfig.status === 'connected' ? 'connected' : 'configured',
          nextSyncAt: savedMeta.nextSyncAt,
          lastError: '',
        },
      });

      await recordPwAuditLog({
        project,
        actorUid,
        actorEmail,
        userRole,
        eventType: writeBackChanged ? 'writeback_toggled' : 'config_updated',
        target: repositoryId.trim(),
        status: 'success',
        summary: `Saved ProjectWise CDE configuration for ${project.code} (${authMethod}, schedule: ${syncFrequency}, writeBack=${allowWriteBack}, templates=${allowTemplateCreation}).`,
      });

      // Clear ephemeral credentials from memory immediately
      if (hasSecretInputs) {
        setPassword('');
        setOauthToken('');
        setClientSecret('');
      }
      setEnabled(true);
      onNotify(
        savedMeta.warning
          ? `Configuration saved (${savedMeta.warning})`
          : `Saved ProjectWise CDE configuration for ${project.code}.`,
        savedMeta.warning ? 'info' : 'success'
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unable to save CDE configuration.';
      setFormError(msg);
      onNotify(msg, 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async (scopeChoice: 'documents' | 'environments' | 'folders' | 'all') => {
    setFormError('');
    const err = validateBaseInputs();
    if (err) {
      setFormError(err);
      return;
    }
    setBusyAction(`sync-${scopeChoice}`);
    try {
      const configSnapshot: CdeIntegrationConfig = {
        ...effectiveConfig,
        enabled: true,
        serverUrl: serverUrl.trim(),
        authMethod,
        repositoryId: repositoryId.trim(),
        classDisplayLabel: classDisplayLabel.trim() || 'Document',
        environmentName: environmentName.trim(),
        rootFolder: rootFolder.trim(),
        rootFolderGuid: rootFolderGuid.trim(),
        syncFrequency,
        allowWriteBack,
        allowTemplateCreation,
      };
      const res = await runCdeSyncWorkflow({
        project,
        config: configSnapshot,
        scope: scopeChoice,
        mappings: pwAttributeMappings,
        environments: pwEnvironments,
        actorUid,
        actorEmail,
        userRole,
      });
      if (!res.ok) {
        setFormError(res.error || 'Synchronisation failed.');
        onNotify(res.error || 'Synchronisation failed.', 'warning');
      } else {
        onNotify(
          `Synced ${res.documentsCount} document(s), ${res.foldersCount} folder(s), ${res.environmentsCount} environment(s).`,
          'success'
        );
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Synchronisation failed.';
      setFormError(msg);
      onNotify(msg, 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    setFormError('');
    setBusyAction('disconnect');
    try {
      await disconnectCdeIntegration({
        project,
        config: effectiveConfig,
        actorUid,
        actorEmail,
        userRole,
      });
      setEnabled(false);
      setUsername('');
      setPassword('');
      setOauthToken('');
      setClientSecret('');
      setTestResult(null);
      onNotify(`Disconnected ProjectWise CDE integration for ${project.code}.`, 'info');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unable to disconnect integration.';
      setFormError(msg);
      onNotify(msg, 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwAttribute.trim() || !midpField.trim()) return;
    setSavingMap(true);
    try {
      await savePwAttributeMapping({
        project,
        actorUid,
        actorEmail,
        mapping: {
          id: mapId || uid(),
          pwAttribute: pwAttribute.trim(),
          pwDisplayLabel: pwDisplayLabel.trim(),
          midpField: midpField.trim(),
          direction,
          enabled: true,
        },
      });
      await recordPwAuditLog({
        project,
        actorUid,
        actorEmail,
        userRole,
        eventType: 'mapping_updated',
        target: `${pwAttribute.trim()} -> ${midpField.trim()}`,
        status: 'success',
        summary: `Saved attribute mapping ${pwAttribute.trim()} -> ${midpField.trim()}.`,
      });
      setMapId('');
      setPwAttribute('');
      setPwDisplayLabel('');
      onNotify('Saved ProjectWise attribute mapping.', 'success');
    } catch (err: unknown) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to save attribute mapping.',
        'warning'
      );
    } finally {
      setSavingMap(false);
    }
  };

  const statusBadge = (() => {
    if (effectiveConfig.status === 'connected') {
      return {
        label: 'Connected',
        cls: 'bg-[#eefaf4] text-[#146445] border-[#9fd8b9]',
      };
    }
    if (effectiveConfig.status === 'configured') {
      return {
        label: 'Configured (Ready to Test / Sync)',
        cls: 'bg-[#edf6ff] text-[#1c5580] border-[#a5cbe9]',
      };
    }
    if (effectiveConfig.status === 'error') {
      return {
        label: 'Connection Error',
        cls: 'bg-[#fef2f2] text-[#9f1d28] border-[#f5b7be]',
      };
    }
    if (effectiveConfig.status === 'disconnected') {
      return {
        label: 'Disconnected',
        cls: 'bg-[#f4f6f9] text-[#475e77] border-[#cbd6e4]',
      };
    }
    return {
      label: 'Configuration Required',
      cls: 'bg-[#fff8e7] text-[#855400] border-[#eec772]',
    };
  })();

  const storageLabel =
    effectiveConfig.credentialStorageMode === 'secret_manager'
      ? 'Cloudflare Workers Secrets'
      : effectiveConfig.credentialStorageMode === 'encrypted_vault'
      ? 'Cloudflare D1 AES-256-GCM Vault'
      : 'Not Stored Yet';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Main WSG Connection Configuration Card */}
        <div className="xl:col-span-2 bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
            <div>
              <h3 className="text-[16px] font-bold text-[#14253d] m-0 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#2366a4]" />
                <span>CDE Integrations — Bentley ProjectWise WSG ({project.code})</span>
              </h3>
              <p className="text-[12px] text-[#6c7e90] mt-1 m-0">
                Direct connection to Bentley ProjectWise Web Services Gateway (WSG) REST API.
                Credentials are encrypted and stored strictly server-side in Cloudflare D1 &amp; Workers Secrets.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-[5px] border text-[11px] font-bold whitespace-nowrap ${statusBadge.cls}`}
            >
              {effectiveConfig.status === 'connected' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" />
              )}
              <span>{statusBadge.label}</span>
            </span>
          </div>

          {(formError || effectiveConfig.lastError) && (
            <div className="p-3 bg-[#fef2f2] border border-[#f5c2c5] text-[#9f1d28] rounded-[6px] text-[12px] font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError || effectiveConfig.lastError}</span>
            </div>
          )}

          {testResult && (
            <div
              className={`p-3.5 rounded-[7px] border text-[12px] space-y-1.5 ${
                testResult.ok
                  ? 'bg-[#eefaf4] border-[#bde6cf] text-[#14533b]'
                  : 'bg-[#fff8e7] border-[#eec772] text-[#7c4e00]'
              }`}
            >
              <div className="font-bold flex items-center justify-between gap-2 flex-wrap">
                <span>
                  {testResult.ok ? '✓ Connection Verified' : '⚠ Connection Check Notice'} —{' '}
                  {testResult.message}
                </span>
                {testResult.latencyMs !== undefined && (
                  <span className="font-mono text-[11px]">{testResult.latencyMs} ms</span>
                )}
              </div>
              {testResult.repositoriesFound && testResult.repositoriesFound.length > 0 && (
                <div className="text-[11px] font-mono">
                  Repositories discovered:{' '}
                  {testResult.repositoriesFound
                    .map((r) => (r.description ? `${r.id} (${r.description})` : r.id))
                    .join(', ')}
                </div>
              )}
              {testResult.secretWarning && (
                <div className="text-[11px]">{testResult.secretWarning}</div>
              )}
            </div>
          )}

          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  ProjectWise Web Services URL
                </label>
                <input
                  type="url"
                  disabled={!canManage}
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://pw-wsg.yourcompany.com/ws/v2.8"
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca] disabled:bg-[#f1f5fa]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Authentication Method
                </label>
                <select
                  disabled={!canManage}
                  value={authMethod}
                  onChange={(e) => setAuthMethod(e.target.value as CdeAuthMethod)}
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                >
                  <option value="basic">Basic Authentication (Username &amp; Password)</option>
                  <option value="ims_oauth">Bentley IMS / OAuth 2.0 Client Credentials</option>
                  <option value="windows_sso">Windows / NTLM / Domain Credentials</option>
                  <option value="wsg_token">WSG Bearer / Service Token</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  ProjectWise Repository ID
                </label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={repositoryId}
                  onChange={(e) => setRepositoryId(e.target.value)}
                  placeholder="e.g. Bentley.PW--server~3Adatasource"
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                />
              </div>

              {(authMethod === 'basic' || authMethod === 'windows_sso') && (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                      ProjectWise Username
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      disabled={!canManage}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={
                        effectiveConfig.usernameHint
                          ? `Saved: ${effectiveConfig.usernameHint} (leave blank to keep)`
                          : 'Enter ProjectWise service username'
                      }
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                      ProjectWise Password
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      disabled={!canManage}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        effectiveConfig.hasSavedCredentials
                          ? '•••••••••• (saved securely server-side)'
                          : 'Enter ProjectWise password'
                      }
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>
                </>
              )}

              {authMethod === 'ims_oauth' && (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                      IMS / OAuth Client ID
                    </label>
                    <input
                      type="text"
                      disabled={!canManage}
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      placeholder="service-client-id"
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d]"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                      IMS / OAuth Client Secret
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      disabled={!canManage}
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder={
                        effectiveConfig.hasSavedCredentials
                          ? '•••••••••• (saved server-side)'
                          : 'Enter client secret'
                      }
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#14253d]"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                      OAuth Token Endpoint URL
                    </label>
                    <input
                      type="url"
                      disabled={!canManage}
                      value={tokenUrl}
                      onChange={(e) => setTokenUrl(e.target.value)}
                      placeholder="https://ims.bentley.com/connect/token"
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d]"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                      OAuth Scope
                    </label>
                    <input
                      type="text"
                      disabled={!canManage}
                      value={scope}
                      onChange={(e) => setScope(e.target.value)}
                      placeholder="pw-wsg"
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d]"
                    />
                  </div>
                </>
              )}

              {authMethod === 'wsg_token' && (
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                    WSG Bearer / Service Token
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={!canManage}
                    value={oauthToken}
                    onChange={(e) => setOauthToken(e.target.value)}
                    placeholder={
                      effectiveConfig.hasSavedCredentials
                        ? '•••••••••• (saved server-side)'
                        : 'Paste WSG bearer token'
                    }
                    className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d]"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  ProjectWise Class Display Label
                </label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={classDisplayLabel}
                  onChange={(e) => setClassDisplayLabel(e.target.value)}
                  placeholder="Document"
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#14253d]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  ProjectWise Environment Name
                </label>
                <input
                  type="text"
                  list="pw-env-suggestions"
                  disabled={!canManage}
                  value={environmentName}
                  onChange={(e) => setEnvironmentName(e.target.value)}
                  placeholder="e.g. ISO19650_Environment"
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#14253d]"
                />
                <datalist id="pw-env-suggestions">
                  {pwEnvironments.map((env) => (
                    <option key={env.id} value={env.environmentName}>
                      {env.displayLabel || env.wsgClassName}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  ProjectWise Root Folder
                </label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={rootFolder}
                  onChange={(e) => setRootFolder(e.target.value)}
                  placeholder={`Projects/${project.code}`}
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Root Folder GUID (Optional)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    disabled={!canManage}
                    value={rootFolderGuid}
                    onChange={(e) => setRootFolderGuid(e.target.value)}
                    placeholder="e.g. 9f2c8e1a-..."
                    className="flex-1 min-w-0 h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono bg-white text-[#14253d]"
                  />
                  {pwFolders.length > 0 && canManage && (
                    <select
                      aria-label="Pick synced folder as root"
                      value=""
                      onChange={(e) => {
                        const fld = pwFolders.find((f) => f.folderGuid === e.target.value);
                        if (fld) {
                          setRootFolderGuid(fld.folderGuid);
                          setRootFolder(fld.fullFolderPath);
                        }
                      }}
                      className="h-[38px] max-w-[140px] border border-[#cbd6e4] rounded-[5px] px-2 text-[11px] bg-white text-[#14253d]"
                    >
                      <option value="">Pick folder...</option>
                      {pwFolders.map((f) => (
                        <option key={f.id} value={f.folderGuid}>
                          {f.fullFolderPath}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className="text-[#475e77] font-bold text-[11px] uppercase tracking-[0.3px]">
                  Automatic Synchronisation Frequency
                </label>
                <select
                  disabled={!canManage}
                  value={syncFrequency}
                  onChange={(e) => setSyncFrequency(e.target.value as CdeSyncFrequency)}
                  className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#14253d]"
                >
                  <option value="manual">Manual Only (Sync On Demand)</option>
                  <option value="15m">Every 15 Minutes (Incremental ModifyDate Sync)</option>
                  <option value="30m">Every 30 Minutes (Incremental ModifyDate Sync)</option>
                  <option value="hourly">Hourly (Incremental ModifyDate Sync)</option>
                  <option value="daily">Daily (Incremental ModifyDate Sync)</option>
                  <option value="weekly">Weekly (Incremental ModifyDate Sync)</option>
                </select>
              </div>
            </div>

            {/* Controlled Write-Back Guardrails */}
            <div className="bg-white border border-[#dce6f2] rounded-[7px] p-3.5 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#344a64] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#2366a4]" />
                <span>Write-Back Governance Controls (Disabled by Default)</span>
              </div>
              <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={allowWriteBack}
                  onChange={(e) => setAllowWriteBack(e.target.checked)}
                  className="mt-0.5 accent-[#2366a4] cursor-pointer"
                />
                <span>
                  <strong>Allow Placeholder Creation in ProjectWise</strong> — permits authorised
                  users to create metadata-only placeholder records from MIDP/TIDP rows after
                  duplicate verification.
                </span>
              </label>
              <label className="flex items-start gap-2.5 text-[12px] text-[#263449] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={allowTemplateCreation}
                  onChange={(e) => setAllowTemplateCreation(e.target.checked)}
                  className="mt-0.5 accent-[#2366a4] cursor-pointer"
                />
                <span>
                  <strong>Allow Template-Based Document Creation</strong> — permits creating new
                  ProjectWise documents from designated template folders and files.
                </span>
              </label>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canManage || busyAction !== null}
                onClick={handleTestConnection}
                className="bg-white border border-[#b5d5ef] hover:enabled:bg-[#edf6ff] text-[#1c5580] disabled:opacity-50 rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{busyAction === 'test' ? 'Testing...' : 'Test Connection'}</span>
              </button>

              <button
                type="submit"
                disabled={!canManage || busyAction !== null}
                className="bg-[#2366a4] text-white hover:enabled:bg-[#194f82] border border-[#2366a4] disabled:opacity-50 rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 shadow-xs"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{busyAction === 'save' ? 'Saving...' : 'Save Configuration'}</span>
              </button>

              <button
                type="button"
                disabled={!canManage || busyAction !== null}
                onClick={() => handleSync('documents')}
                className="bg-white border border-[#cbd6e4] hover:enabled:bg-[#f1f5fa] text-[#14253d] disabled:opacity-50 rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    busyAction === 'sync-documents' ? 'animate-spin' : ''
                  }`}
                />
                <span>Sync Documents</span>
              </button>

              <button
                type="button"
                disabled={!canManage || busyAction !== null}
                onClick={() => handleSync('environments')}
                className="bg-white border border-[#cbd6e4] hover:enabled:bg-[#f1f5fa] text-[#14253d] disabled:opacity-50 rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Sync Environments</span>
              </button>

              <button
                type="button"
                disabled={!canManage || busyAction !== null}
                onClick={() => handleSync('folders')}
                className="bg-white border border-[#cbd6e4] hover:enabled:bg-[#f1f5fa] text-[#14253d] disabled:opacity-50 rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <FolderSync className="w-3.5 h-3.5" />
                <span>Sync Folders</span>
              </button>

              <button
                type="button"
                disabled={!canManage || busyAction !== null}
                onClick={() => handleSync('all')}
                className="bg-[#14253d] text-white hover:enabled:bg-[#1e3759] border border-[#14253d] disabled:opacity-50 rounded-[6px] px-3.5 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{busyAction === 'sync-all' ? 'Syncing All...' : 'Sync All'}</span>
              </button>

              <button
                type="button"
                disabled={!canManage || busyAction !== null}
                onClick={handleDisconnect}
                className="bg-white border border-[#f0c2c5] hover:enabled:bg-[#fef2f2] text-[#a53e46] disabled:opacity-50 rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ml-auto"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          </form>
        </div>

        {/* Status & Security Summary Panel */}
        <div className="space-y-4">
          <div className="bg-[#f8fbff] border border-[#d3e2f2] rounded-[9px] p-5 text-[12px] text-[#334a64] space-y-3">
            <h4 className="text-[14px] font-bold text-[#14253d] m-0">
              Connection Telemetry &amp; Security
            </h4>
            <div className="space-y-2">
              <div className="flex justify-between gap-2 py-1 border-b border-[#e4ecf5]">
                <span className="text-[#6c7e90]">Status</span>
                <span className="font-bold text-[#14253d]">{statusBadge.label}</span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-[#e4ecf5]">
                <span className="text-[#6c7e90]">Credential Storage</span>
                <span className="font-semibold text-[#14253d] text-right">{storageLabel}</span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-[#e4ecf5]">
                <span className="text-[#6c7e90]">Credentials Saved</span>
                <span className="font-semibold text-[#14253d]">
                  {effectiveConfig.hasSavedCredentials ? 'Yes (Server-Side)' : 'No'}
                </span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-[#e4ecf5]">
                <span className="text-[#6c7e90]">WSG Version</span>
                <span className="font-mono font-semibold text-[#14253d]">
                  {effectiveConfig.wsgVersion || 'Pending Test'}
                </span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-[#e4ecf5]">
                <span className="text-[#6c7e90]">Last Tested</span>
                <span className="tabular-nums text-[#14253d]">
                  {effectiveConfig.lastTestedAt
                    ? new Date(effectiveConfig.lastTestedAt).toLocaleString()
                    : 'Never'}
                </span>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-[#e4ecf5]">
                <span className="text-[#6c7e90]">Last Successful Sync</span>
                <span className="tabular-nums text-[#14253d]">
                  {effectiveConfig.lastSyncAt
                    ? new Date(effectiveConfig.lastSyncAt).toLocaleString()
                    : 'Never'}
                </span>
              </div>
              <div className="flex justify-between gap-2 py-1">
                <span className="text-[#6c7e90]">Next Scheduled Sync</span>
                <span className="tabular-nums text-[#14253d]">
                  {effectiveConfig.nextSyncAt
                    ? new Date(effectiveConfig.nextSyncAt).toLocaleString()
                    : syncFrequency === 'manual'
                    ? 'Manual Only'
                    : 'On Save / Next Tick'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[#52657a] bg-white border border-[#dce6f2] rounded-[6px] p-2.5 m-0 leading-relaxed">
              Configure <code className="font-mono text-[10px]">CF_SECRET_ENCRYPTION_KEY</code> in
              Cloudflare Workers Secrets for AES-256-GCM encrypted server-side credential storage in
              Cloudflare D1.
            </p>
          </div>
        </div>
      </div>

      {/* Dynamic Environment & Configurable Attribute Mappings */}
      <div className="bg-white border border-[#dce6f2] rounded-[9px] p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
          <div>
            <h4 className="text-[15px] font-bold text-[#14253d] m-0">
              ProjectWise Environment &amp; Attribute Mappings
            </h4>
            <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
              Map discovered ProjectWise WSG environment attributes to MIDP columns without modifying
              source code.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#344a64] bg-[#f4f7fb] border border-[#dce6f2] px-2.5 py-1 rounded">
            {pwEnvironments.length} synced environment(s) · {pwAttributeMappings.length} mapping(s)
          </span>
        </div>

        {pwEnvironments.length > 0 && (
          <div className="bg-[#f8fbff] border border-[#dce6f2] rounded-[7px] p-3 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#344a64]">
              Discovered Environment Attributes (click any attribute to populate mapping form)
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-[120px] overflow-y-auto">
              {pwEnvironments.flatMap((env) =>
                env.attributes.slice(0, 40).map((attr) => (
                  <button
                    key={`${env.id}:${attr.name}`}
                    type="button"
                    onClick={() => {
                      setPwAttribute(attr.name);
                      setPwDisplayLabel(attr.displayLabel || attr.name);
                    }}
                    className="px-2 py-1 text-[11px] bg-white hover:bg-[#edf6ff] border border-[#cbd6e4] rounded text-[#14253d] font-mono cursor-pointer transition-colors"
                    title={`${env.environmentName} · ${attr.typeName}${
                      attr.readOnly ? ' (read-only)' : ''
                    }`}
                  >
                    {attr.displayLabel || attr.name}{' '}
                    <span className="text-[#6c7e90]">({attr.name})</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {canManage && (
          <form
            onSubmit={handleSaveMapping}
            className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-end bg-[#fbfcfe] border border-[#e4ecf5] p-3.5 rounded-[7px]"
          >
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-[#52657a]">
                PW Attribute Name
              </label>
              <input
                type="text"
                required
                value={pwAttribute}
                onChange={(e) => setPwAttribute(e.target.value)}
                placeholder="e.g. DocumentCode"
                className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] font-mono bg-white text-[#14253d]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-[#52657a]">
                Display Label (Optional)
              </label>
              <input
                type="text"
                value={pwDisplayLabel}
                onChange={(e) => setPwDisplayLabel(e.target.value)}
                placeholder="e.g. Document Code"
                className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-[#52657a]">
                MIDP Target Field
              </label>
              <select
                value={midpField}
                onChange={(e) => setMidpField(e.target.value)}
                className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2 text-[12px] bg-white text-[#14253d]"
              >
                {MIDP_TARGET_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label} ({f.value})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-[#52657a]">Direction</label>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as PwMappingDirection)}
                className="h-[34px] border border-[#cbd6e4] rounded-[5px] px-2 text-[12px] bg-white text-[#14253d]"
              >
                <option value="pw_to_midp">PW → Verification</option>
                <option value="midp_to_pw">MIDP → Placeholder</option>
                <option value="bidirectional">Bidirectional</option>
              </select>
            </div>
            <div className="flex gap-1.5">
              <button
                type="submit"
                disabled={savingMap}
                className="flex-1 h-[34px] bg-[#2366a4] hover:bg-[#194f82] text-white border-0 rounded-[5px] px-3 text-[12px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{mapId ? 'Update' : 'Add Mapping'}</span>
              </button>
              {mapId && (
                <button
                  type="button"
                  onClick={() => {
                    setMapId('');
                    setPwAttribute('');
                    setPwDisplayLabel('');
                  }}
                  className="h-[34px] px-2.5 bg-white border border-[#cbd6e4] rounded-[5px] text-[11px] font-bold text-[#475e77] cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[#f4f7fb] text-[#344a64] font-bold border-b border-[#dce6f2]">
              <tr>
                <th className="py-2 px-3">ProjectWise Attribute</th>
                <th className="py-2 px-3">Label</th>
                <th className="py-2 px-3">MIDP Field</th>
                <th className="py-2 px-3">Direction</th>
                <th className="py-2 px-3">Enabled</th>
                {canManage && <th className="py-2 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {pwAttributeMappings.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 6 : 5}
                    className="py-6 text-center text-[#6c7e90] text-[12px]"
                  >
                    No custom attribute mappings defined yet. Standard WSG properties (Name,
                    DocumentCode, Revision, State, Suitability) are matched automatically.
                  </td>
                </tr>
              ) : (
                pwAttributeMappings.map((m) => (
                  <tr key={m.id} className="hover:bg-[#f8fbff]">
                    <td className="py-2 px-3 font-mono font-bold text-[#14253d]">
                      {m.pwAttribute}
                    </td>
                    <td className="py-2 px-3 text-[#475e77]">{m.pwDisplayLabel || '—'}</td>
                    <td className="py-2 px-3 font-mono text-[#1c5580]">{m.midpField}</td>
                    <td className="py-2 px-3 capitalize">{m.direction.replace(/_/g, ' ')}</td>
                    <td className="py-2 px-3">
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          savePwAttributeMapping({
                            project,
                            actorUid,
                            actorEmail,
                            mapping: { ...m, enabled: !m.enabled },
                          })
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                          m.enabled
                            ? 'bg-[#eefaf4] text-[#146445] border-[#9fd8b9]'
                            : 'bg-[#f4f6f9] text-[#52657a] border-[#cbd6e4]'
                        }`}
                      >
                        {m.enabled ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                    {canManage && (
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMapId(m.id);
                              setPwAttribute(m.pwAttribute);
                              setPwDisplayLabel(m.pwDisplayLabel || '');
                              setMidpField(m.midpField);
                              setDirection(m.direction);
                            }}
                            className="px-2 py-1 text-[11px] font-bold bg-white border border-[#cbd6e4] hover:bg-[#edf6ff] text-[#14253d] rounded cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePwAttributeMapping(project.id, m.id)}
                            aria-label={`Delete mapping ${m.pwAttribute}`}
                            className="p-1 text-[#a53e46] hover:bg-[#fef2f2] border border-transparent rounded cursor-pointer bg-transparent"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* External Systems Integration Vault (SharePoint, Teams, ACC, Power BI, Gemini AI) */}
      <div className="bg-white border border-[#dce6f2] rounded-[9px] p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-3 pb-3 border-b border-[#edf2f7]">
          <div>
            <h4 className="text-[15px] font-bold text-[#14253d] m-0">
              External System Integrations ({project.code})
            </h4>
            <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
              Configure SharePoint, Microsoft Teams, Autodesk ACC, Power BI, and server-side Gemini
              AI connectors with encrypted credential storage.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#344a64] bg-[#f4f7fb] border border-[#dce6f2] px-2.5 py-1 rounded">
            Gemini Workers Secret: {serverGeminiConfigured ? 'Configured' : 'Optional / Not Set'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end bg-[#fbfcfe] border border-[#e4ecf5] p-3.5 rounded-[7px]">
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase text-[#52657a]">System Provider</label>
            <select
              disabled={!canManage}
              value={extProvider}
              onChange={(e) => setExtProvider(e.target.value as ExternalIntegrationProvider)}
              className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] font-semibold bg-white text-[#14253d]"
            >
              <option value="sharepoint">Microsoft SharePoint</option>
              <option value="teams">Microsoft Teams (Webhook / Graph)</option>
              <option value="acc">Autodesk Construction Cloud (ACC)</option>
              <option value="powerbi">Microsoft Power BI</option>
              <option value="gemini">Google Gemini AI (Server Secret)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase text-[#52657a]">
              {extProvider === 'gemini' ? 'Model Alias' : 'Endpoint / Site / Webhook URL'}
            </label>
            <input
              type="text"
              disabled={!canManage}
              value={extEndpointUrl}
              onChange={(e) => setExtEndpointUrl(e.target.value)}
              placeholder={
                extProvider === 'gemini'
                  ? 'gemini-2.5-flash'
                  : 'https://company.sharepoint.com/sites/project'
              }
              className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] font-mono bg-white text-[#14253d]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase text-[#52657a]">
              {extProvider === 'gemini'
                ? 'Project Scope'
                : 'Workspace / Tenant / Project ID'}
            </label>
            <input
              type="text"
              disabled={!canManage}
              value={extTenantOrWorkspace}
              onChange={(e) => setExtTenantOrWorkspace(e.target.value)}
              placeholder={extProvider === 'gemini' ? project.code : 'Optional ID'}
              className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] font-mono bg-white text-[#14253d]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase text-[#52657a]">
              API Token / Secret (Encrypted)
            </label>
            <input
              type="password"
              autoComplete="new-password"
              disabled={!canManage}
              value={extSecretToken}
              onChange={(e) => setExtSecretToken(e.target.value)}
              placeholder={
                extProvider === 'gemini' && serverGeminiConfigured
                  ? 'Uses Workers GEMINI_API_KEY'
                  : 'Leave blank to keep saved secret'
              }
              className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[12px] bg-white text-[#14253d]"
            />
          </div>

          {canManage && (
            <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 text-[12px] text-[#263449] cursor-pointer">
                <input
                  type="checkbox"
                  checked={extEnabled}
                  onChange={(e) => setExtEnabled(e.target.checked)}
                  className="accent-[#2366a4]"
                />
                <span>Enable {extProvider.toUpperCase()} connector for {project.code}</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={extBusy}
                  onClick={async () => {
                    setExtBusy(true);
                    try {
                      const res = await testProjectExternalIntegration(project.id, extProvider);
                      onNotify(res.message, res.ok ? 'success' : 'warning');
                      const fresh = await listProjectExternalIntegrations(project.id);
                      setExternalIntegrations(fresh.integrations);
                    } catch (err: unknown) {
                      onNotify(
                        err instanceof Error ? err.message : 'Integration test failed.',
                        'warning'
                      );
                    } finally {
                      setExtBusy(false);
                    }
                  }}
                  className="h-[32px] px-3 bg-white border border-[#b5d5ef] hover:bg-[#edf6ff] text-[#1c5580] rounded-[5px] text-[12px] font-bold cursor-pointer"
                >
                  Test Connector
                </button>
                <button
                  type="button"
                  disabled={extBusy}
                  onClick={async () => {
                    setExtBusy(true);
                    try {
                      await saveProjectExternalIntegration({
                        projectId: project.id,
                        provider: extProvider,
                        enabled: extEnabled,
                        authMethod: extAuthMethod,
                        config: {
                          endpointUrl: extEndpointUrl.trim(),
                          workspaceId: extTenantOrWorkspace.trim(),
                        },
                        secrets: extSecretToken ? { token: extSecretToken } : undefined,
                      });
                      setExtSecretToken('');
                      const fresh = await listProjectExternalIntegrations(project.id);
                      setExternalIntegrations(fresh.integrations);
                      onNotify(`Saved ${extProvider.toUpperCase()} integration.`, 'success');
                    } catch (err: unknown) {
                      onNotify(
                        err instanceof Error ? err.message : 'Unable to save integration.',
                        'warning'
                      );
                    } finally {
                      setExtBusy(false);
                    }
                  }}
                  className="h-[32px] px-3.5 bg-[#2366a4] hover:bg-[#194f82] text-white border-0 rounded-[5px] text-[12px] font-bold cursor-pointer"
                >
                  Save Connector
                </button>
              </div>
            </div>
          )}
        </div>

        {externalIntegrations.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {externalIntegrations.map((ext) => (
              <div
                key={ext.id}
                className="border border-[#dce6f2] rounded-[7px] p-3 bg-[#fafcff] text-[12px] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold uppercase text-[#14253d]">{ext.provider}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      ext.status === 'connected'
                        ? 'bg-[#eefaf4] text-[#146445] border-[#9fd8b9]'
                        : ext.status === 'error'
                        ? 'bg-[#fef2f2] text-[#9f1d28] border-[#f5b7be]'
                        : 'bg-[#edf6ff] text-[#1c5580] border-[#a5cbe9]'
                    }`}
                  >
                    {ext.status}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[#475e77] truncate">
                  {String(ext.config?.endpointUrl || 'Server-configured endpoint')}
                </div>
                <div className="text-[10px] text-[#6c7e90]">
                  {ext.hasSavedCredentials ? 'Encrypted secret stored' : 'No local secret stored'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
