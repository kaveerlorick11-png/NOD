import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2, X } from 'lucide-react';
import {
  formatApiError,
  onSessionAuthChanged,
  SessionUser,
  signOutUser,
  testConnection,
} from './services/authClient';
import {
  AuditLogEntry,
  CdeIntegrationConfig,
  CdeSyncFrequency,
  Deliverable,
  EnterpriseRole,
  FIELDS,
  LocalBackupSettings,
  LocalBackupSnapshot,
  NAMING_KEYS,
  NamingKey,
  OPTIONS,
  Project,
  ProjectMemberAccess,
  ProjectPresence,
  ProjectWiseConfig,
  PwAttributeMapping,
  PwAuditLogEntry,
  PwDocument,
  PwEnvironment,
  PwFolder,
  PwPlaceholderRequest,
  PwSyncHistoryEntry,
  UserPermissions,
  UserRole,
  WorkspaceEnvironment,
  WorkspaceServerSettings,
  WorkspaceTabId,
  WorkspaceUser,
} from './types';
import {
  buildNumber,
  createAuditEntry,
  createDeliverable,
  defaultPermissionsForRole,
  ensureCodeLists,
  exportToCSV,
  exportToExcel,
  isWorkspaceAdminRole,
  parseSpreadsheetImport,
} from './utils/helpers';
import { verifyDeliverablesAgainstCde } from './utils/cdeVerification';
import {
  addSharedDeliverablesBatch,
  addSharedWorkspaceMember,
  canUserManageProject,
  clearProjectPresence,
  clearSharedProjectDeliverables,
  createSharedProject,
  defaultWorkspaceServerSettings,
  deleteSharedDeliverable,
  deleteSharedProject,
  emailToKey,
  ensureWorkspaceSession,
  fetchProjectDeliverablesOnce,
  getEffectiveProjectPermissions,
  getEffectiveProjectRole,
  importSharedDeliverablesBatch,
  lookupProjectMemberOverride,
  normalizeEmail,
  refreshWorkspaceFromServer,
  removeSharedWorkspaceMember,
  resetTestingEnvironmentData,
  restoreProjectsFromBackup,
  saveSharedCodeLists,
  saveUserPreferences,
  saveWorkspaceServerSettings,
  seedTestingEnvironmentDemoData,
  subscribeToProjectAuditLogs,
  subscribeToProjectDeliverables,
  subscribeToProjectPresence,
  subscribeToProjects,
  subscribeToUserPreferences,
  subscribeToWorkspaceMembers,
  subscribeToWorkspaceServerSettings,
  updateSharedDeliverable,
  updateSharedProjectMemberAccess,
  updateSharedProjectMeta,
  updateSharedProjectWiseConfig,
  updateSharedWorkspaceMemberPermissions,
  updateSharedWorkspaceMemberRole,
  upsertProjectPresence,
  UserPreferencesData,
} from './services/worksharingService';
import {
  clearAllCloudBackupSnapshots,
  createCloudBackupSnapshot,
  defaultLocalBackupSettings,
  deleteCloudBackupSnapshot,
  saveCloudBackupSettings,
  subscribeToCloudBackupSnapshots,
} from './services/localBackupService';
import { uploadDeliverableDocument } from './services/storageService';
import {
  flushPendingScheduledSync,
  getCdeSchedulerStatusApi,
  runCdeSyncWorkflow,
  subscribeToCdeConfig,
  subscribeToPwAttributeMappings,
  subscribeToPwAuditLogs,
  subscribeToPwDocuments,
  subscribeToPwEnvironments,
  subscribeToPwFolders,
  subscribeToPwPlaceholderRequests,
  subscribeToPwSyncHistory,
} from './services/projectwiseCdeService';
import { AuthGate } from './components/AuthGate';
import { Header } from './components/Header';
import { ProjectControls } from './components/ProjectControls';
import { DocumentNumberBanner } from './components/DocumentNumberBanner';
import { HelpDetails } from './components/HelpDetails';
import { StatsBar } from './components/StatsBar';
import { Toolbar } from './components/Toolbar';
import { SpreadsheetGrid } from './components/SpreadsheetGrid';
import { DocumentNumberModal } from './components/DocumentNumberModal';
import { ManageCodesModal } from './components/ManageCodesModal';
import { ProjectModal } from './components/ProjectModal';
import { DashboardView } from './components/DashboardView';
import { ProjectWiseView } from './components/ProjectWiseView';
import { SettingsSubTab, SettingsView } from './components/SettingsView';
import { AuditLogModal } from './components/AuditLogModal';
import { HomeView } from './components/HomeView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CdeDocumentRegisterView } from './components/CdeDocumentRegisterView';
import { CdeFolderExplorerView } from './components/CdeFolderExplorerView';
import { CdeComplianceDashboardView } from './components/CdeComplianceDashboardView';
import { CdePlaceholderTemplateView } from './components/CdePlaceholderTemplateView';
import { CdeSchedulerSnapshot } from './components/CdeSyncHistoryView';

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}

interface ToastState {
  tone: 'info' | 'warning' | 'success';
  message: string;
}

export default function App() {
  // Authentication & session state
  const [sessionUser, setSessionUser] = useState<SessionUser | null | undefined>(
    undefined
  );
  const [sessionStatus, setSessionStatus] = useState<
    'loading' | 'ready' | 'unauthorized'
  >('loading');
  const [sessionMember, setSessionMember] = useState<WorkspaceUser | null>(null);

  // Workspace real-time state
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [rawProjects, setRawProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [deliverablesByProject, setDeliverablesByProject] = useState<
    Record<string, Deliverable[]>
  >({});
  const [auditLogsByProject, setAuditLogsByProject] = useState<
    Record<string, AuditLogEntry[]>
  >({});
  const [presenceByProject, setPresenceByProject] = useState<
    Record<string, ProjectPresence[]>
  >({});
  const [userPrefs, setUserPrefs] = useState<UserPreferencesData>({
    favoriteProjectIds: [],
    recentProjectIds: [],
  });
  const [serverSettings, setServerSettings] = useState<WorkspaceServerSettings>(() =>
    defaultWorkspaceServerSettings()
  );
  const [localSnapshots, setLocalSnapshots] = useState<LocalBackupSnapshot[]>([]);

  // ProjectWise CDE state keyed per projectId
  const [cdeConfigByProject, setCdeConfigByProject] = useState<
    Record<string, CdeIntegrationConfig | null>
  >({});
  const [pwDocsByProject, setPwDocsByProject] = useState<Record<string, PwDocument[]>>({});
  const [pwFoldersByProject, setPwFoldersByProject] = useState<Record<string, PwFolder[]>>({});
  const [pwEnvsByProject, setPwEnvsByProject] = useState<Record<string, PwEnvironment[]>>({});
  const [pwMappingsByProject, setPwMappingsByProject] = useState<
    Record<string, PwAttributeMapping[]>
  >({});
  const [pwSyncHistoryByProject, setPwSyncHistoryByProject] = useState<
    Record<string, PwSyncHistoryEntry[]>
  >({});
  const [pwPlaceholderReqByProject, setPwPlaceholderReqByProject] = useState<
    Record<string, PwPlaceholderRequest[]>
  >({});
  const [pwAuditLogsByProject, setPwAuditLogsByProject] = useState<
    Record<string, PwAuditLogEntry[]>
  >({});
  const [schedulerStatusByProject, setSchedulerStatusByProject] = useState<
    Record<string, CdeSchedulerSnapshot | null>
  >({});
  const [isCdeSyncing, setIsCdeSyncing] = useState<boolean>(false);
  const [showCdeColumns, setShowCdeColumns] = useState<boolean>(true);
  const [placeholderTargetFolderGuid, setPlaceholderTargetFolderGuid] = useState<string>('');

  const backupSettings = useMemo<LocalBackupSettings>(
    () => userPrefs.backupSettings || defaultLocalBackupSettings(),
    [userPrefs.backupSettings]
  );

  // Local cell draft buffer while typing in SpreadsheetGrid (commits on blur)
  const [draftCellEdits, setDraftCellEdits] = useState<
    Record<string, Partial<Deliverable>>
  >({});

  // Navigation & Filters
  const [activePage, setActivePage] = useState<'home' | 'workspace' | 'settings'>('home');
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>('midp');
  const [settingsProjectId, setSettingsProjectId] = useState<string>('');
  const [settingsInitialSubTab, setSettingsInitialSubTab] =
    useState<SettingsSubTab>('project');
  const [search, setSearch] = useState<string>('');
  const [teamFilter, setTeamFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  // Modals & UI feedback
  const [isBuilderOpen, setIsBuilderOpen] = useState<boolean>(false);
  const [builderTargetRowId, setBuilderTargetRowId] = useState<string | null>(null);
  const [isManageCodesOpen, setIsManageCodesOpen] = useState<boolean>(false);
  const [manageCodesProjectId, setManageCodesProjectId] = useState<string | null>(null);
  const [projectModalMode, setProjectModalMode] = useState<'create' | 'edit' | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState<boolean>(false);
  const [isProjectWiseModalOpen, setIsProjectWiseModalOpen] = useState<boolean>(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [uploadingRowId, setUploadingRowId] = useState<string | null>(null);
  const [emailLinkError, setEmailLinkError] = useState<string>('');
  const [fatalError, setFatalError] = useState<Error | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fetchedFavIdsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((message: string, tone: ToastState['tone'] = 'info') => {
    setToast({ message, tone });
  }, []);

  const formatActionError = useCallback((err: unknown, fallback: string): string => {
    return formatApiError(err, fallback);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // 1. Check Cloudflare Workers server connectivity and subscribe to auth session
  useEffect(() => {
    testConnection();
    const unsub = onSessionAuthChanged((user) => {
      setSessionUser(user);
      if (!user) {
        setSessionStatus('loading');
        setSessionMember(null);
        setFatalError(null);
        setUsers([]);
        setRawProjects([]);
        setProjectsLoaded(false);
        setDeliverablesByProject({});
        setAuditLogsByProject({});
        setPresenceByProject({});
        setLocalSnapshots([]);
        setCdeConfigByProject({});
        setPwDocsByProject({});
        setPwFoldersByProject({});
        setPwEnvsByProject({});
        setPwMappingsByProject({});
        setPwSyncHistoryByProject({});
        setPwPlaceholderReqByProject({});
        setPwAuditLogsByProject({});
        setSchedulerStatusByProject({});
        fetchedFavIdsRef.current.clear();
        setUserPrefs({ favoriteProjectIds: [], recentProjectIds: [] });
      } else {
        setEmailLinkError('');
      }
    });
    return () => unsub();
  }, []);

  // 2. Initialize / verify workspace session whenever sessionUser changes
  const initSession = useCallback(async (user: SessionUser) => {
    setSessionStatus('loading');
    try {
      const result = await ensureWorkspaceSession(user);
      if (result.authorized && result.member) {
        setSessionMember(result.member);
        setSessionStatus('ready');
      } else {
        setSessionMember(null);
        setSessionStatus('unauthorized');
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }, []);

  useEffect(() => {
    if (sessionUser) {
      initSession(sessionUser);
    }
  }, [sessionUser, initSession]);

  // Derived active user from live workspaceMembers snapshot (or initial sessionMember)
  const userEmail = normalizeEmail(sessionUser?.email);
  const activeUser = useMemo<WorkspaceUser>(() => {
    const matched = users.find((u) => u.email === userEmail);
    if (matched) return matched;
    if (sessionMember) return sessionMember;
    const fallbackRole = sessionUser?.role || 'Viewer';
    const fallbackEnterpriseRole = sessionUser?.enterpriseRole;
    return {
      id: sessionUser?.id || userEmail || 'user',
      uid: sessionUser?.uid || '',
      orgId: sessionUser?.orgId,
      name: sessionUser?.displayName || userEmail || 'Workspace User',
      email: userEmail,
      role: fallbackRole,
      enterpriseRole: fallbackEnterpriseRole,
      permissions:
        sessionUser?.permissions ||
        defaultPermissionsForRole(fallbackRole, fallbackEnterpriseRole),
      addedAt: new Date().toISOString(),
    };
  }, [users, userEmail, sessionMember, sessionUser]);

  const isAdmin = isWorkspaceAdminRole(activeUser.role, activeUser.enterpriseRole);
  const workspacePerms = activeUser.permissions;
  const currentUser = activeUser.email || activeUser.name;

  // 3. Subscribe to workspace members & user preferences & projects
  useEffect(() => {
    if (sessionStatus !== 'ready' || !sessionUser || !userEmail) return;

    const unsubMembers = subscribeToWorkspaceMembers((members) => {
      setUsers(members);
      const me = members.find((m) => m.email === userEmail);
      if (me) {
        setSessionMember(me);
      }
    });

    const unsubPrefs = subscribeToUserPreferences(sessionUser.uid, (prefs) => {
      setUserPrefs(prefs);
    });

    const unsubProjects = subscribeToProjects(userEmail, isAdmin, (list) => {
      setRawProjects(list);
      setProjectsLoaded(true);
    });

    const unsubServerSettings = subscribeToWorkspaceServerSettings((settings) => {
      setServerSettings(settings);
    });

    const unsubSnapshots = subscribeToCloudBackupSnapshots(sessionUser.uid, (snaps) => {
      setLocalSnapshots(snaps);
    });

    return () => {
      unsubMembers();
      unsubPrefs();
      unsubProjects();
      unsubServerSettings();
      unsubSnapshots();
    };
  }, [sessionStatus, sessionUser, userEmail, isAdmin]);

  // Merged live projects across all accessible environments
  const allHydratedProjects = useMemo<Project[]>(() => {
    return rawProjects.map((proj) => {
      const baseRows = deliverablesByProject[proj.id] || [];
      const rows = baseRows.map((row) => {
        const draft = draftCellEdits[`${proj.id}:${row._id}`];
        return draft ? { ...row, ...draft } : row;
      });
      const hydrated: Project = {
        ...proj,
        rows,
        auditLog: auditLogsByProject[proj.id] || [],
      };
      ensureCodeLists(hydrated);
      return hydrated;
    });
  }, [rawProjects, deliverablesByProject, auditLogsByProject, draftCellEdits]);

  const activeEnvironment = useMemo<WorkspaceEnvironment>(() => {
    if (userPrefs.activeEnvironment === 'testing' || userPrefs.activeEnvironment === 'production') {
      const hasAnyInSelected = allHydratedProjects.some(
        (p) => (p.environment || 'production') === userPrefs.activeEnvironment
      );
      if (hasAnyInSelected) return userPrefs.activeEnvironment;
      // On initial DB where only testing demo projects exist, show testing unless user explicitly stays
      if (userPrefs.activeEnvironment === 'production') return 'production';
    }
    const hasProd = allHydratedProjects.some(
      (p) => (p.environment || 'production') === 'production'
    );
    if (hasProd) return 'production';
    const hasTest = allHydratedProjects.some((p) => p.environment === 'testing');
    return hasTest ? 'testing' : 'production';
  }, [userPrefs.activeEnvironment, allHydratedProjects]);

  const projects = useMemo<Project[]>(
    () =>
      allHydratedProjects.filter(
        (p) => (p.environment || 'production') === activeEnvironment
      ),
    [allHydratedProjects, activeEnvironment]
  );

  const activeProjectId = useMemo(() => {
    if (
      userPrefs.activeProjectId &&
      projects.some((p) => p.id === userPrefs.activeProjectId)
    ) {
      return userPrefs.activeProjectId;
    }
    return projects[0]?.id || '';
  }, [userPrefs.activeProjectId, projects]);

  const currentProject = useMemo<Project | null>(() => {
    return (
      projects.find((p) => p.id === activeProjectId) || projects[0] || null
    );
  }, [projects, activeProjectId]);

  const settingsProject = useMemo<Project | null>(() => {
    if (settingsProjectId) {
      const found = projects.find((p) => p.id === settingsProjectId);
      if (found) return found;
    }
    return currentProject;
  }, [projects, settingsProjectId, currentProject]);

  const manageCodesProject = useMemo<Project | null>(() => {
    if (manageCodesProjectId) {
      const found = projects.find((p) => p.id === manageCodesProjectId);
      if (found) return found;
    }
    return currentProject;
  }, [projects, manageCodesProjectId, currentProject]);

  const perms = useMemo<UserPermissions>(
    () => getEffectiveProjectPermissions(currentProject, activeUser),
    [currentProject, activeUser]
  );

  const roleLabel = useMemo<UserRole>(
    () => getEffectiveProjectRole(currentProject, activeUser),
    [currentProject, activeUser]
  );

  const canManageCurrentProject = useMemo<boolean>(
    () => canUserManageProject(currentProject, activeUser),
    [currentProject, activeUser]
  );

  const canManageSettingsProject = useMemo<boolean>(
    () => canUserManageProject(settingsProject, activeUser),
    [settingsProject, activeUser]
  );

  const canManageAnyProject = useMemo<boolean>(
    () => isAdmin || projects.some((p) => canUserManageProject(p, activeUser)),
    [isAdmin, projects, activeUser]
  );

  // Merge memberEmails onto users list when Project Manager (non-admin) opens Project Permissions
  const settingsUsers = useMemo<WorkspaceUser[]>(() => {
    if (isAdmin || !settingsProject) return users;
    const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
    const merged = [...users];
    for (const rawEmail of settingsProject.memberEmails || []) {
      const email = normalizeEmail(rawEmail);
      if (!email || byEmail.has(email)) continue;
      const key = emailToKey(email);
      const ov = lookupProjectMemberOverride(settingsProject.memberPermissions, email, key);
      const role: UserRole = ov?.role || 'Contributor';
      merged.push({
        id: key,
        name: email.split('@')[0],
        email,
        role,
        permissions: ov?.permissions || defaultPermissionsForRole(role),
        addedAt: new Date().toISOString(),
      });
    }
    return merged;
  }, [isAdmin, settingsProject, users]);

  // 4. Subscribe ONLY to active project's deliverables, auditLogs & live presence (cost minimization)
  useEffect(() => {
    if (sessionStatus !== 'ready' || !userEmail || !currentProject?.id) return;
    const projectId = currentProject.id;
    const projectCode = currentProject.code;

    const unsubDeliverables = subscribeToProjectDeliverables(
      projectId,
      projectCode,
      (rows) => {
        setDeliverablesByProject((prev) => ({
          ...prev,
          [projectId]: rows,
        }));
      }
    );

    const unsubAudit = subscribeToProjectAuditLogs(projectId, (logs) => {
      setAuditLogsByProject((prev) => ({
        ...prev,
        [projectId]: logs,
      }));
    });

    const unsubPresence = subscribeToProjectPresence(projectId, (items) => {
      setPresenceByProject((prev) => ({
        ...prev,
        [projectId]: items,
      }));
    });

    return () => {
      unsubDeliverables();
      unsubAudit();
      unsubPresence();
    };
  }, [sessionStatus, userEmail, currentProject?.id, currentProject?.code]);

  // 4c. Subscribe ONLY to active workspace or settings project's ProjectWise CDE collections
  const cdeTargetProject =
    activePage === 'settings' && settingsProject ? settingsProject : currentProject;

  useEffect(() => {
    if (sessionStatus !== 'ready' || !userEmail || !cdeTargetProject?.id) return;
    const projectId = cdeTargetProject.id;

    const u1 = subscribeToCdeConfig(projectId, (cfg) => {
      setCdeConfigByProject((prev) => ({ ...prev, [projectId]: cfg }));
    });
    const u2 = subscribeToPwDocuments(projectId, (docs) => {
      setPwDocsByProject((prev) => ({ ...prev, [projectId]: docs }));
    });
    const u3 = subscribeToPwFolders(projectId, (folders) => {
      setPwFoldersByProject((prev) => ({ ...prev, [projectId]: folders }));
    });
    const u4 = subscribeToPwEnvironments(projectId, (envs) => {
      setPwEnvsByProject((prev) => ({ ...prev, [projectId]: envs }));
    });
    const u5 = subscribeToPwAttributeMappings(projectId, (mappings) => {
      setPwMappingsByProject((prev) => ({ ...prev, [projectId]: mappings }));
    });
    const u6 = subscribeToPwSyncHistory(projectId, (entries) => {
      setPwSyncHistoryByProject((prev) => ({ ...prev, [projectId]: entries }));
    });
    const u7 = subscribeToPwPlaceholderRequests(projectId, (reqs) => {
      setPwPlaceholderReqByProject((prev) => ({ ...prev, [projectId]: reqs }));
    });
    const u8 = subscribeToPwAuditLogs(projectId, (logs) => {
      setPwAuditLogsByProject((prev) => ({ ...prev, [projectId]: logs }));
    });

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
      u8();
    };
  }, [sessionStatus, userEmail, cdeTargetProject?.id]);

  const currentCdeConfig = currentProject
    ? cdeConfigByProject[currentProject.id] || null
    : null;
  const currentPwDocs = currentProject ? pwDocsByProject[currentProject.id] || [] : [];
  const currentPwFolders = currentProject ? pwFoldersByProject[currentProject.id] || [] : [];
  const currentPwEnvs = currentProject ? pwEnvsByProject[currentProject.id] || [] : [];
  const currentPwMappings = currentProject ? pwMappingsByProject[currentProject.id] || [] : [];
  const currentPwSyncHistory = currentProject
    ? pwSyncHistoryByProject[currentProject.id] || []
    : [];
  const currentPwPlaceholderReqs = currentProject
    ? pwPlaceholderReqByProject[currentProject.id] || []
    : [];
  const currentPwAuditLogs = currentProject
    ? pwAuditLogsByProject[currentProject.id] || []
    : [];
  const currentSchedulerStatus = currentProject
    ? schedulerStatusByProject[currentProject.id] || null
    : null;

  const settingsCdeConfig = settingsProject
    ? cdeConfigByProject[settingsProject.id] || null
    : null;
  const settingsPwEnvs = settingsProject ? pwEnvsByProject[settingsProject.id] || [] : [];
  const settingsPwMappings = settingsProject
    ? pwMappingsByProject[settingsProject.id] || []
    : [];
  const settingsPwFolders = settingsProject ? pwFoldersByProject[settingsProject.id] || [] : [];
  const settingsPwSyncHistory = settingsProject
    ? pwSyncHistoryByProject[settingsProject.id] || []
    : [];
  const settingsPwAuditLogs = settingsProject
    ? pwAuditLogsByProject[settingsProject.id] || []
    : [];
  const settingsSchedulerStatus = settingsProject
    ? schedulerStatusByProject[settingsProject.id] || null
    : null;

  const cdeVerification = useMemo(
    () =>
      verifyDeliverablesAgainstCde(
        currentProject?.rows || [],
        currentPwDocs,
        currentCdeConfig
      ),
    [currentProject?.rows, currentPwDocs, currentCdeConfig]
  );

  const refreshCdeScheduler = useCallback(
    async (targetProj = cdeTargetProject) => {
      if (!targetProj || !sessionUser) return;
      try {
        const res = await getCdeSchedulerStatusApi(targetProj.id);
        if (res.ok) {
          setSchedulerStatusByProject((prev) => ({
            ...prev,
            [targetProj.id]: {
              scheduled: res.scheduled,
              frequency: (res.frequency as CdeSyncFrequency) || 'manual',
              lastRunAt: res.lastRunAt,
              nextRunAt: res.nextRunAt,
              lastStatus: res.lastStatus,
              lastError: res.lastError,
              retryCount: res.retryCount,
              hasPendingResult: res.hasPendingResult,
            },
          }));
          if (res.hasPendingResult && (isAdmin || canUserManageProject(targetProj, activeUser))) {
            await flushPendingScheduledSync({
              project: targetProj,
              actorUid: sessionUser.uid,
              actorEmail: userEmail,
              userRole: roleLabel,
            });
          }
        }
      } catch {
        // Non-fatal scheduler check
      }
    },
    [cdeTargetProject, sessionUser, isAdmin, activeUser, userEmail, roleLabel]
  );

  const activeCdeConfigForScheduler =
    activePage === 'settings' && settingsProject ? settingsCdeConfig : currentCdeConfig;

  useEffect(() => {
    if (
      sessionStatus !== 'ready' ||
      !cdeTargetProject?.id ||
      !activeCdeConfigForScheduler?.enabled ||
      activeCdeConfigForScheduler.syncFrequency === 'manual'
    ) {
      return;
    }
    void refreshCdeScheduler(cdeTargetProject);
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshCdeScheduler(cdeTargetProject);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [
    sessionStatus,
    cdeTargetProject,
    activeCdeConfigForScheduler?.enabled,
    activeCdeConfigForScheduler?.syncFrequency,
    refreshCdeScheduler,
  ]);

  const handleQuickCdeSync = useCallback(
    async (scope: 'documents' | 'folders' | 'environments' | 'all') => {
      if (!currentProject || !currentCdeConfig || !sessionUser || isCdeSyncing) return;
      setIsCdeSyncing(true);
      try {
        const res = await runCdeSyncWorkflow({
          project: currentProject,
          config: currentCdeConfig,
          scope,
          mappings: currentPwMappings,
          environments: currentPwEnvs,
          actorUid: sessionUser.uid,
          actorEmail: userEmail,
          userRole: roleLabel,
        });
        if (res.ok) {
          showToast(
            `Synchronised ${res.documentsCount} doc(s), ${res.foldersCount} folder(s), ${res.environmentsCount} environment(s).`,
            'success'
          );
        } else {
          showToast(res.error || 'ProjectWise synchronisation failed.', 'warning');
        }
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'Unable to synchronise ProjectWise.',
          'warning'
        );
      } finally {
        setIsCdeSyncing(false);
      }
    },
    [
      currentProject,
      currentCdeConfig,
      sessionUser,
      isCdeSyncing,
      currentPwMappings,
      currentPwEnvs,
      userEmail,
      roleLabel,
      showToast,
    ]
  );

  // 4b. Lazily fetch deliverables once for Favourite projects shown on HomeView (cost-efficient)
  useEffect(() => {
    if (sessionStatus !== 'ready' || !userEmail || activePage !== 'home') return;
    const favSet = new Set(userPrefs.favoriteProjectIds);
    const toFetch = projects.filter(
      (p) =>
        favSet.has(p.id) &&
        p.id !== currentProject?.id &&
        !fetchedFavIdsRef.current.has(p.id) &&
        !(p.id in deliverablesByProject)
    );
    if (toFetch.length === 0) return;

    toFetch.forEach((proj) => {
      fetchedFavIdsRef.current.add(proj.id);
      fetchProjectDeliverablesOnce(proj.id, proj.code)
        .then((rows) => {
          setDeliverablesByProject((prev) => ({
            ...prev,
            [proj.id]: rows,
          }));
        })
        .catch(() => {
          fetchedFavIdsRef.current.delete(proj.id);
        });
    });
  }, [
    sessionStatus,
    userEmail,
    activePage,
    userPrefs.favoriteProjectIds,
    projects,
    currentProject?.id,
    deliverablesByProject,
  ]);

  // 5. Visibility-aware presence heartbeat for current project
  useEffect(() => {
    if (
      sessionStatus !== 'ready' ||
      !sessionUser ||
      !userEmail ||
      !currentProject ||
      !serverSettings.realtimeSyncEnabled
    ) {
      return;
    }

    const tabForPresence =
      activePage === 'home'
        ? 'home'
        : activePage === 'settings'
        ? 'settings'
        : activeTab;
    const sendHeartbeat = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      upsertProjectPresence({
        projectId: currentProject.id,
        uid: sessionUser.uid,
        displayName: activeUser.name,
        role: roleLabel,
        activeTab: tabForPresence,
      });
    };

    const intervalMs = Math.max(30_000, (serverSettings.presenceHeartbeatSeconds || 60) * 1000);
    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        sendHeartbeat();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearProjectPresence(currentProject.id, sessionUser.uid);
    };
  }, [
    sessionStatus,
    sessionUser,
    userEmail,
    currentProject?.id,
    activeUser.name,
    roleLabel,
    activePage,
    activeTab,
    serverSettings.realtimeSyncEnabled,
    serverSettings.presenceHeartbeatSeconds,
  ]);

  // 6. Automatic Cloudflare D1 & R2 recovery snapshots
  const latestProjectsRef = useRef<Project[]>([]);
  latestProjectsRef.current = projects;
  const latestBackupSettingsRef = useRef<LocalBackupSettings>(backupSettings);
  latestBackupSettingsRef.current = backupSettings;
  const latestSnapshotsRef = useRef<LocalBackupSnapshot[]>(localSnapshots);
  latestSnapshotsRef.current = localSnapshots;

  useEffect(() => {
    if (
      sessionStatus !== 'ready' ||
      !sessionUser?.uid ||
      !projectsLoaded ||
      !backupSettings.autoSnapshotEnabled
    ) {
      return;
    }

    const intervalMs = Math.max(
      60_000,
      (backupSettings.snapshotIntervalMinutes || 15) * 60_000
    );
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const currentProjects = latestProjectsRef.current;
      if (currentProjects.length === 0) return;
      void createCloudBackupSnapshot(
        sessionUser.uid,
        currentProjects,
        'Auto Snapshot',
        latestBackupSettingsRef.current,
        latestSnapshotsRef.current
      ).catch(() => undefined);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [
    sessionStatus,
    sessionUser?.uid,
    projectsLoaded,
    backupSettings.autoSnapshotEnabled,
    backupSettings.snapshotIntervalMinutes,
  ]);

  const activeCollaborators = useMemo<ProjectPresence[]>(() => {
    if (!currentProject) return [];
    return presenceByProject[currentProject.id] || [];
  }, [presenceByProject, currentProject]);

  // Preferences helpers
  const favoriteProjectIds = useMemo<string[]>(() => {
    const valid = new Set(projects.map((p) => p.id));
    return userPrefs.favoriteProjectIds.filter((id) => valid.has(id));
  }, [userPrefs.favoriteProjectIds, projects]);

  const recentProjectIds = useMemo<string[]>(() => {
    const valid = new Set(projects.map((p) => p.id));
    const filtered = userPrefs.recentProjectIds.filter((id) => valid.has(id));
    if (filtered.length > 0) return filtered;
    return activeProjectId ? [activeProjectId] : [];
  }, [userPrefs.recentProjectIds, projects, activeProjectId]);

  const persistPrefs = useCallback(
    (updater: (prev: UserPreferencesData) => UserPreferencesData) => {
      if (!sessionUser) return;
      setUserPrefs((prev) => {
        const next = updater(prev);
        saveUserPreferences(sessionUser.uid, next);
        return next;
      });
    },
    [sessionUser]
  );

  const recordRecent = (existing: string[], id: string): string[] => {
    return [id, ...existing.filter((x) => x !== id)].slice(0, 6);
  };

  // Filters & derived row data
  const clearFilters = () => {
    setSearch('');
    setTeamFilter('');
    setStatusFilter('');
  };

  const availableOriginators = useMemo(() => {
    if (!currentProject) return [];
    return Array.from(
      new Set(currentProject.rows.map((r) => r.originator).filter(Boolean))
    ).sort();
  }, [currentProject]);

  const availableStatuses = useMemo(() => {
    if (!currentProject) return OPTIONS.status.slice(1);
    const fromRows = currentProject.rows.map((r) => r.status).filter(Boolean);
    return Array.from(new Set([...OPTIONS.status.slice(1), ...fromRows]));
  }, [currentProject]);

  const filteredRows = useMemo(() => {
    if (!currentProject) return [];
    const q = search.toLowerCase().trim();
    return currentProject.rows.filter((r) => {
      const matchesSearch =
        !q ||
        FIELDS.some(([key]) =>
          String(r[key] ?? '').toLowerCase().includes(q)
        );
      const matchesTeam = !teamFilter || r.originator === teamFilter;
      const matchesStatus = !statusFilter || r.status === statusFilter;
      return matchesSearch && matchesTeam && matchesStatus;
    });
  }, [currentProject, search, teamFilter, statusFilter]);

  const handleTabChange = (tab: WorkspaceTabId) => {
    setActiveTab(tab);
    if (tab === 'tidp') {
      if (!teamFilter && currentProject) {
        const firstTeam = currentProject.rows.find((r) => r.originator)?.originator;
        if (firstTeam) setTeamFilter(firstTeam);
      }
    } else if (tab === 'midp') {
      setTeamFilter('');
    }
  };

  const handleToggleFavorite = (projectId: string) => {
    persistPrefs((prev) => {
      const exists = prev.favoriteProjectIds.includes(projectId);
      return {
        ...prev,
        favoriteProjectIds: exists
          ? prev.favoriteProjectIds.filter((id) => id !== projectId)
          : [...prev.favoriteProjectIds, projectId],
      };
    });
  };

  const handleSelectProject = (id: string) => {
    persistPrefs((prev) => ({
      ...prev,
      activeProjectId: id,
      recentProjectIds: recordRecent(prev.recentProjectIds, id),
    }));
    clearFilters();
  };

  const handleOpenProjectFromHome = (
    projectId: string,
    targetTab: 'midp' | 'tidp' | 'dashboard' | 'projectwise' | 'settings' = 'midp',
    searchQuery = ''
  ) => {
    persistPrefs((prev) => ({
      ...prev,
      activeProjectId: projectId,
      recentProjectIds: recordRecent(prev.recentProjectIds, projectId),
    }));
    setSearch(searchQuery);
    setStatusFilter('');
    if (targetTab === 'projectwise') {
      setTeamFilter('');
      setActiveTab('midp');
      setActivePage('workspace');
      setIsProjectWiseModalOpen(true);
      return;
    }
    if (targetTab === 'settings') {
      setSettingsProjectId(projectId);
      setSettingsInitialSubTab('project');
      setActivePage('settings');
      return;
    }
    if (targetTab === 'tidp') {
      const targetProj = projects.find((p) => p.id === projectId);
      const firstTeam = targetProj?.rows.find((r) => r.originator)?.originator || '';
      setTeamFilter(firstTeam);
    } else {
      setTeamFilter('');
    }
    setActiveTab(targetTab);
    setActivePage('workspace');
  };

  // =======================================================================
  // User & Permissions Management (Admin Only)
  // =======================================================================

  const handleAddUser = async (newUser: {
    name: string;
    email: string;
    role: UserRole;
    enterpriseRole?: EnterpriseRole;
    team: string;
    permissions: UserPermissions;
    assignedProjectIds?: string[];
  }) => {
    if (!isAdmin) {
      throw new Error('Administrator privileges are required to add workspace members.');
    }
    return await addSharedWorkspaceMember({
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      enterpriseRole: newUser.enterpriseRole,
      team: newUser.team,
      permissions: newUser.permissions,
      assignedProjectIds: newUser.assignedProjectIds,
      projects: rawProjects,
      currentAdminEmail: userEmail,
    });
  };

  const handleUpdateUserRole = async (
    userId: string,
    role: UserRole,
    enterpriseRole?: EnterpriseRole
  ) => {
    if (!isAdmin) return;
    const adminCount = users.filter((u) =>
      isWorkspaceAdminRole(u.role, u.enterpriseRole)
    ).length;
    const target = users.find((u) => u.id === userId);
    if (
      target &&
      isWorkspaceAdminRole(target.role, target.enterpriseRole) &&
      !isWorkspaceAdminRole(role, enterpriseRole) &&
      adminCount <= 1
    ) {
      return;
    }
    const nextEnterpriseRole = enterpriseRole || target?.enterpriseRole;
    try {
      await updateSharedWorkspaceMemberRole({
        memberId: userId,
        email: target?.email || '',
        role,
        enterpriseRole: nextEnterpriseRole,
        permissions: defaultPermissionsForRole(role, nextEnterpriseRole),
        projects: rawProjects,
      });
    } catch (err: unknown) {
      showToast(
        `Could not update role: ${formatActionError(err, 'Unable to update member role.')}`,
        'warning'
      );
    }
  };

  const handleUpdateUserPermissions = async (
    userId: string,
    permissions: UserPermissions
  ) => {
    if (!isAdmin) return;
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    try {
      await updateSharedWorkspaceMemberPermissions({
        memberId: userId,
        role: target.role,
        permissions,
      });
    } catch (err: unknown) {
      showToast(
        `Could not update permissions: ${formatActionError(err, 'Unable to update member permissions.')}`,
        'warning'
      );
    }
  };

  const handleSwitchEnvironment = useCallback(
    (nextEnv: WorkspaceEnvironment) => {
      persistPrefs((prev) => ({
        ...prev,
        activeEnvironment: nextEnv,
        activeProjectId: undefined,
      }));
      setSettingsProjectId('');
      clearFilters();
      showToast(
        nextEnv === 'testing'
          ? 'Switched to Testing Sandbox (Demo Data).'
          : 'Switched to Production Workspace.',
        'info'
      );
    },
    [persistPrefs, showToast]
  );

  const handleSeedTestingDemo = useCallback(async () => {
    if (!isAdmin || !sessionUser) return;
    try {
      const res = await seedTestingEnvironmentDemoData({
        adminUid: sessionUser.uid,
        adminEmail: userEmail,
        workspaceUsers: users,
      });
      handleSwitchEnvironment('testing');
      showToast(
        `Seeded ${res.projectCount} Testing demo projects (${res.deliverableCount} deliverables).`,
        'success'
      );
    } catch (err: unknown) {
      showToast(
        `Could not seed demo data: ${formatActionError(err, 'Unable to seed testing projects.')}`,
        'warning'
      );
    }
  }, [isAdmin, sessionUser, userEmail, users, handleSwitchEnvironment, showToast, formatActionError]);

  const handleResetTestingDemo = useCallback(async () => {
    if (!isAdmin || !sessionUser) return;
    const testingProjects = allHydratedProjects.filter(
      (p) => p.environment === 'testing'
    );
    try {
      const res = await resetTestingEnvironmentData({
        testingProjects,
        adminUid: sessionUser.uid,
        adminEmail: userEmail,
        workspaceUsers: users,
      });
      handleSwitchEnvironment('testing');
      showToast(
        `Reset Testing Sandbox with ${res.projectCount} demo projects (${res.deliverableCount} deliverables).`,
        'success'
      );
    } catch (err: unknown) {
      showToast(
        `Could not reset demo data: ${formatActionError(err, 'Unable to reset testing sandbox.')}`,
        'warning'
      );
    }
  }, [
    isAdmin,
    sessionUser,
    allHydratedProjects,
    userEmail,
    users,
    handleSwitchEnvironment,
    showToast,
    formatActionError,
  ]);

  const handleUpdateProjectMemberAccess = async (
    targetProject: Project,
    member: WorkspaceUser,
    access: ProjectMemberAccess
  ) => {
    if (!isAdmin && !canUserManageProject(targetProject, activeUser)) return;
    if (!isAdmin && (member.role === 'Administrator' || access.role === 'Administrator')) {
      showToast('Only Workspace Administrators can modify Administrator permissions.', 'warning');
      return;
    }
    try {
      await updateSharedProjectMemberAccess({
        project: targetProject,
        member,
        access,
        allUsers: settingsUsers,
      });
      showToast(
        `Updated ${member.name}'s access for ${targetProject.code}.`,
        'success'
      );
    } catch (err: unknown) {
      showToast(
        `Could not update project access: ${formatActionError(err, 'Unable to update project permissions.')}`,
        'warning'
      );
    }
  };

  const handleUpdateProjectWiseConfig = async (
    projectId: string,
    config: ProjectWiseConfig
  ) => {
    const targetProj = projects.find((p) => p.id === projectId);
    if (!isAdmin && !canUserManageProject(targetProj, activeUser)) return;
    try {
      await updateSharedProjectWiseConfig({ projectId, config });
      showToast('Saved ProjectWise connection settings.', 'success');
    } catch (err: unknown) {
      showToast(
        `Could not save ProjectWise settings: ${formatActionError(err, 'Unable to save ProjectWise settings.')}`,
        'warning'
      );
    }
  };

  const handleSaveServerSettings = async (nextSettings: WorkspaceServerSettings) => {
    if (!isAdmin || !sessionUser) return;
    try {
      const saved = await saveWorkspaceServerSettings({
        settings: nextSettings,
        actorUid: sessionUser.uid,
      });
      setServerSettings(saved);
      showToast('Saved workspace server settings.', 'success');
    } catch (err: unknown) {
      showToast(
        `Could not save server settings: ${formatActionError(err, 'Unable to save server settings.')}`,
        'warning'
      );
    }
  };

  const handleSaveBackupSettings = async (nextSettings: LocalBackupSettings) => {
    if (!sessionUser) return;
    try {
      await saveCloudBackupSettings(sessionUser.uid, nextSettings);
      showToast('Saved Cloudflare D1 backup preferences.', 'success');
    } catch (err: unknown) {
      showToast(
        `Could not save backup preferences: ${formatActionError(err, 'Unable to save backup preferences.')}`,
        'warning'
      );
    }
  };

  const handleCreateLocalSnapshot = async (label?: string) => {
    if (!sessionUser) return;
    try {
      const created = await createCloudBackupSnapshot(
        sessionUser.uid,
        projects,
        label || 'Manual Cloud Snapshot',
        backupSettings,
        localSnapshots
      );
      showToast(`Saved cloud snapshot "${created.label}".`, 'success');
    } catch (err) {
      showToast(
        formatActionError(err, 'Unable to save cloud snapshot.'),
        'warning'
      );
    }
  };

  const handleDeleteLocalSnapshot = async (snapshotId: string) => {
    if (!sessionUser) return;
    try {
      await deleteCloudBackupSnapshot(sessionUser.uid, snapshotId);
      showToast('Removed cloud snapshot.', 'info');
    } catch (err: unknown) {
      showToast(
        `Could not remove cloud snapshot: ${formatActionError(err, 'Unable to delete snapshot.')}`,
        'warning'
      );
    }
  };

  const handleClearLocalSnapshots = async () => {
    if (!sessionUser) return;
    try {
      await clearAllCloudBackupSnapshots(sessionUser.uid);
      showToast('Cleared all cloud snapshots.', 'info');
    } catch (err: unknown) {
      showToast(
        `Could not clear snapshots: ${formatActionError(err, 'Unable to clear snapshots.')}`,
        'warning'
      );
    }
  };

  const handleRestoreBackupProjects = (
    backupProjects: Project[],
    sourceLabel: string
  ) => {
    if (!isAdmin || !sessionUser) {
      showToast('Administrator access is required to restore workspace backups.', 'warning');
      return;
    }
    const rowCount = backupProjects.reduce((sum, p) => sum + p.rows.length, 0);
    setConfirmDialog({
      title: 'Restore Workspace Backup',
      message: `Restore ${backupProjects.length} project(s) and ${rowCount} deliverable(s) from "${sourceLabel}" into the ${activeEnvironment} Cloudflare D1 workspace? Existing matching deliverables will be updated and missing ones added.`,
      confirmLabel: 'Restore Backup',
      onConfirm: async () => {
        try {
          const res = await restoreProjectsFromBackup({
            projects: backupProjects,
            ownerUid: sessionUser.uid,
            ownerEmail: userEmail,
            workspaceUsers: users,
          });
          showToast(
            `Restored ${res.restoredProjects} project(s) and ${res.restoredDeliverables} deliverable(s).`,
            'success'
          );
        } catch (err: unknown) {
          showToast(
            `Restore failed: ${formatActionError(err, 'Unable to restore backup.')}`,
            'warning'
          );
        }
      },
    });
  };

  const handleRemoveUser = async (userId: string) => {
    if (!isAdmin || userId === activeUser.id) return;
    const target = users.find((u) => u.id === userId);
    const adminCount = users.filter((u) => u.role === 'Administrator').length;
    if (target?.role === 'Administrator' && adminCount <= 1) return;
    try {
      await removeSharedWorkspaceMember({
        memberId: userId,
        email: target?.email || '',
        projects: rawProjects,
      });
      showToast(`Removed ${target?.name || 'user'} from shared workspace.`, 'info');
    } catch (err: unknown) {
      showToast(
        `Could not remove user: ${formatActionError(err, 'Unable to remove workspace member.')}`,
        'warning'
      );
    }
  };

  // =======================================================================
  // Project CRUD
  // =======================================================================

  const handleCreateProject = async (name: string, code: string) => {
    if (!isAdmin || !workspacePerms.canCreateProject || !sessionUser) {
      showToast('Only Administrator users are allowed to create a new project.', 'warning');
      return;
    }
    try {
      const created = await createSharedProject({
        name,
        code,
        environment: activeEnvironment,
        ownerUid: sessionUser.uid,
        creatorEmail: userEmail,
        workspaceMemberEmails: users.map((u) => u.email),
        users,
      });
      persistPrefs((prev) => ({
        ...prev,
        activeEnvironment,
        activeProjectId: created.id,
        recentProjectIds: recordRecent(prev.recentProjectIds, created.id),
      }));
      setSettingsProjectId(created.id);
      clearFilters();
      showToast(`Created shared project ${created.code} (${activeEnvironment}).`, 'success');
    } catch (err: unknown) {
      showToast(
        `Could not create project: ${formatActionError(err, 'Unable to create project.')}`,
        'warning'
      );
      throw err;
    }
  };

  const handleEditProject = async (name: string, code: string) => {
    if (!currentProject || !sessionUser) return;
    if (!isAdmin && !canUserManageProject(currentProject, activeUser)) return;
    try {
      await updateSharedProjectMeta({
        projectId: currentProject.id,
        updates: { name, code },
      });
      showToast(`Updated project ${code}.`, 'success');
    } catch (err: unknown) {
      showToast(
        `Could not update project: ${formatActionError(err, 'Unable to update project.')}`,
        'warning'
      );
      throw err;
    }
  };

  const handleUpdateProjectMeta = async (
    targetProject: Project,
    name: string,
    code: string,
    clientName?: string,
    infoManager?: string,
    standard?: string
  ) => {
    if (!sessionUser) return;
    if (!isAdmin && !canUserManageProject(targetProject, activeUser)) return;
    try {
      await updateSharedProjectMeta({
        projectId: targetProject.id,
        updates: {
          name,
          code,
          clientName,
          informationManager: infoManager,
          standard,
        },
      });
    } catch (err: unknown) {
      showToast(
        `Could not save project details: ${formatActionError(err, 'Unable to update project details.')}`,
        'warning'
      );
    }
  };

  const handleDeleteProject = (targetProject: Project) => {
    if (!isAdmin) return;
    if (projects.length <= 1) {
      showToast('At least one project must remain in the workspace.', 'warning');
      return;
    }

    setConfirmDialog({
      title: `Delete Project ${targetProject.code}`,
      message: `Permanently delete project ${targetProject.code} and its ${targetProject.rows.length} shared MIDP records for all team members? Export a CSV backup first.`,
      confirmLabel: 'Delete Project',
      onConfirm: async () => {
        try {
          const remaining = projects.filter((p) => p.id !== targetProject.id);
          await deleteSharedProject(targetProject.id);
          persistPrefs((prev) => {
            const nextFavs = prev.favoriteProjectIds.filter((id) => id !== targetProject.id);
            const nextRecent = prev.recentProjectIds.filter((id) => id !== targetProject.id);
            const fallbackId = remaining[0]?.id;
            return {
              activeProjectId: fallbackId,
              favoriteProjectIds: nextFavs,
              recentProjectIds:
                nextRecent.length > 0 ? nextRecent : fallbackId ? [fallbackId] : [],
            };
          });
          if (settingsProjectId === targetProject.id) {
            setSettingsProjectId(remaining[0]?.id || '');
          }
          setActiveTab('midp');
          clearFilters();
          showToast(`Deleted project ${targetProject.code}.`, 'info');
        } catch (err: unknown) {
          showToast(
            `Could not delete project: ${formatActionError(err, 'Unable to delete project.')}`,
            'warning'
          );
        }
      },
    });
  };

  // =======================================================================
  // Deliverables & Audit Log CRUD
  // =======================================================================

  const handleClearDeliverables = (targetProject: Project) => {
    if (!sessionUser) return;
    if (!isAdmin && !canUserManageProject(targetProject, activeUser)) return;
    setConfirmDialog({
      title: `Clear All Deliverables (${targetProject.code})`,
      message: `Remove all ${targetProject.rows.length} deliverables from ${targetProject.code} across the shared workspace? This cannot be undone.`,
      confirmLabel: 'Clear All Deliverables',
      onConfirm: async () => {
        try {
          const clearEntry = serverSettings.auditTrailEnabled
            ? createAuditEntry({
                user: currentUser,
                userRole: roleLabel,
                action: 'deleted',
                documentNumber: `${targetProject.code} Register`,
                summary: `Cleared ${targetProject.rows.length} deliverable(s) from ${targetProject.code} register.`,
              })
            : null;
          await clearSharedProjectDeliverables({
            project: targetProject,
            auditEntry: clearEntry,
          });
          showToast(`Cleared all deliverables from ${targetProject.code}.`, 'info');
        } catch (err: unknown) {
          showToast(
            `Could not clear deliverables: ${formatActionError(err, 'Unable to clear deliverables.')}`,
            'warning'
          );
        }
      },
    });
  };

  const handleAddRows = async (count = 1) => {
    if (!perms.canAddDeliverables || !currentProject || !sessionUser) return;

    const tidpOriginator =
      activeTab === 'tidp' && teamFilter ? teamFilter : undefined;
    const newDeliverables: Deliverable[] = [];
    for (let i = 0; i < count; i++) {
      newDeliverables.push(
        createDeliverable(
          currentProject.code,
          tidpOriginator ? { originator: tidpOriginator } : {}
        )
      );
    }

    const addedEntries: AuditLogEntry[] = serverSettings.auditTrailEnabled
      ? newDeliverables.map((d) =>
          createAuditEntry({
            user: currentUser,
            userRole: roleLabel,
            action: 'added',
            deliverableId: d._id,
            documentNumber: d.documentNumber || 'New Deliverable Row',
            description: d.description,
            summary:
              count > 1
                ? `Added new deliverable row (batch of ${count}).`
                : 'Added new deliverable row to MIDP register.',
          })
        )
      : [];

    try {
      await addSharedDeliverablesBatch({
        project: currentProject,
        deliverables: newDeliverables,
        auditEntries: addedEntries,
        actorUid: sessionUser.uid,
      });

      if (tidpOriginator) {
        if (search) setSearch('');
        if (statusFilter) setStatusFilter('');
      } else if (search || teamFilter || statusFilter) {
        clearFilters();
      }
      showToast(
        count > 1
          ? `Added ${count} deliverable rows to ${currentProject.code}.`
          : `Added new deliverable row to ${currentProject.code}.`,
        'success'
      );
    } catch (err: unknown) {
      const msg = formatActionError(err, 'Unable to add deliverable rows.');
      showToast(`Could not add deliverable: ${msg}`, 'warning');
    }
  };

  const handleUpdateCell = async (
    rowId: string,
    key: keyof Deliverable,
    value: string,
    commitAudit = false,
    previousValue?: string
  ) => {
    if (!perms.canEditDeliverables || !currentProject || !sessionUser) return;
    const draftKey = `${currentProject.id}:${rowId}`;

    if (!commitAudit) {
      setDraftCellEdits((prev) => ({
        ...prev,
        [draftKey]: {
          ...(prev[draftKey] || {}),
          [key]: value,
        },
      }));
      return;
    }

    // Clear local draft for this cell/row when committing to workspace store
    setDraftCellEdits((prev) => {
      if (!(draftKey in prev)) return prev;
      const next = { ...prev };
      const rowDraft = { ...next[draftKey] };
      delete rowDraft[key];
      if (Object.keys(rowDraft).length === 0) {
        delete next[draftKey];
      } else {
        next[draftKey] = rowDraft;
      }
      return next;
    });

    const baseRow = (deliverablesByProject[currentProject.id] || []).find(
      (r) => r._id === rowId
    );
    if (!baseRow) return;

    const oldVal =
      previousValue !== undefined ? previousValue : String(baseRow[key] ?? '');
    if (oldVal === value) return;

    const changedFields: Partial<Deliverable> = { [key]: value };
    if (key === 'type') changedFields.informationType = value;
    if (key === 'informationType') changedFields.type = value;

    const mergedRow: Deliverable = { ...baseRow, ...changedFields };

    if (NAMING_KEYS.includes(key as NamingKey) || key === 'type') {
      const potentialDocNo = buildNumber(mergedRow);
      if (
        serverSettings.enforceUniqueDocNumbers &&
        potentialDocNo &&
        currentProject.rows.some(
          (other) =>
            other._id !== baseRow._id &&
            other.documentNumber?.toUpperCase() === potentialDocNo.toUpperCase()
        )
      ) {
        showToast(
          'That document number combination already exists in this project. Choose a different code or number.',
          'warning'
        );
        return;
      }
      changedFields.documentNumber = potentialDocNo;
      mergedRow.documentNumber = potentialDocNo;
    }

    if (
      key === 'status' &&
      serverSettings.requireRevisionOnShared &&
      ['Shared', 'Published', 'Accepted'].includes(value) &&
      !String(mergedRow.revision || mergedRow.revisionIssued || '').trim()
    ) {
      showToast(
        'Server governance reminder: add a Revision code for Shared, Published, or Accepted deliverables.',
        'warning'
      );
    }

    const fieldLabel = FIELDS.find((f) => f[0] === key)?.[1] || String(key).toUpperCase();
    const auditEntry = serverSettings.auditTrailEnabled
      ? createAuditEntry({
          user: currentUser,
          userRole: roleLabel,
          action: 'edited',
          deliverableId: baseRow._id,
          documentNumber:
            mergedRow.documentNumber || baseRow.documentNumber || 'Unassigned Document No.',
          description: mergedRow.description || baseRow.description,
          field: fieldLabel,
          oldValue: oldVal,
          newValue: value,
          summary: `Updated ${fieldLabel} on deliverable.`,
        })
      : null;

    try {
      await updateSharedDeliverable({
        project: currentProject,
        deliverableId: baseRow._id,
        patch: changedFields,
        auditEntry,
        actorUid: sessionUser.uid,
      });
    } catch (err: unknown) {
      const msg = formatActionError(err, 'Unable to save cell change.');
      showToast(`Could not save deliverable update: ${msg}`, 'warning');
    }
  };

  const handleUploadDeliverableFile = async (rowId: string, file: File) => {
    if (!perms.canEditDeliverables || !currentProject || !sessionUser) {
      showToast('Edit Deliverables permission required to upload files.', 'warning');
      return;
    }
    const baseRow = (deliverablesByProject[currentProject.id] || []).find(
      (r) => r._id === rowId
    );
    if (!baseRow) return;

    setUploadingRowId(rowId);
    try {
      const uploaded = await uploadDeliverableDocument({
        projectId: currentProject.id,
        deliverableId: rowId,
        file,
      });

      const changedFields: Partial<Deliverable> = {
        cdeDocumentUrl: uploaded.attachmentUrl,
        attachmentUrl: uploaded.attachmentUrl,
        attachmentPath: uploaded.attachmentPath,
        attachmentName: uploaded.attachmentName,
        attachmentType: uploaded.attachmentType,
        attachmentSize: uploaded.attachmentSize,
        attachmentUploadedAt: uploaded.attachmentUploadedAt,
      };

      const auditEntry = serverSettings.auditTrailEnabled
        ? createAuditEntry({
            user: currentUser,
            userRole: roleLabel,
            action: 'edited',
            deliverableId: baseRow._id,
            documentNumber: baseRow.documentNumber || 'Unassigned Document No.',
            description: baseRow.description,
            field: 'CDE DOCUMENT URL',
            oldValue: baseRow.cdeDocumentUrl || '',
            newValue: uploaded.attachmentUrl,
            summary: `Uploaded "${uploaded.attachmentName}" to Cloudflare R2 Storage.`,
          })
        : null;

      await updateSharedDeliverable({
        project: currentProject,
        deliverableId: baseRow._id,
        patch: changedFields,
        auditEntry,
        actorUid: sessionUser.uid,
      });

      showToast(
        `Uploaded "${uploaded.attachmentName}" to Cloudflare R2 Storage.`,
        'success'
      );
    } catch (err: unknown) {
      const msg = formatActionError(err, 'Unable to upload deliverable file.');
      showToast(`Upload failed: ${msg}`, 'warning');
    } finally {
      setUploadingRowId((prev) => (prev === rowId ? null : prev));
    }
  };

  const handleDeleteRow = (rowId: string) => {
    if (!perms.canDeleteDeliverables || !currentProject || !sessionUser) return;
    const targetProject = currentProject;
    const targetRow = targetProject.rows.find((r) => r._id === rowId);
    if (!targetRow) return;

    setConfirmDialog({
      title: 'Delete Deliverable',
      message: `Remove deliverable "${targetRow.documentNumber || targetRow.description || 'Row'}" from ${targetProject.code}?`,
      confirmLabel: 'Delete Deliverable',
      onConfirm: async () => {
        try {
          const deleteEntry = serverSettings.auditTrailEnabled
            ? createAuditEntry({
                user: currentUser,
                userRole: roleLabel,
                action: 'deleted',
                deliverableId: targetRow._id,
                documentNumber: targetRow.documentNumber || 'Unassigned Document No.',
                description: targetRow.description,
                summary: 'Removed deliverable from MIDP register.',
              })
            : null;
          await deleteSharedDeliverable({
            project: targetProject,
            deliverableId: targetRow._id,
            remainingRows: targetProject.rows.filter((r) => r._id !== targetRow._id),
            auditEntry: deleteEntry,
          });
          showToast(
            `Deleted deliverable ${targetRow.documentNumber || 'row'}.`,
            'info'
          );
        } catch (err: unknown) {
          const msg = formatActionError(err, 'Unable to delete deliverable.');
          showToast(`Could not delete deliverable: ${msg}`, 'warning');
        }
      },
    });
  };

  const handleCSVImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentProject || !sessionUser) return;

    try {
      const text = await file.text();
      const lines = parseSpreadsheetImport(text);
      if (lines.length < 2) throw new Error('Import file has no data rows.');

      const headers = lines[0].map((x) => x.trim().toUpperCase());
      const mapping = FIELDS.map((f) => headers.indexOf(f[1]));
      const docNoFieldIdx = FIELDS.findIndex((f) => f[0] === 'documentNumber');
      const docNoColIndex = docNoFieldIdx >= 0 ? mapping[docNoFieldIdx] : -1;
      if (docNoColIndex < 0) {
        throw new Error('Import file requires a DOCUMENT NUMBER column.');
      }
      if (!perms.canImportExport) {
        throw new Error('You do not have permission to import spreadsheet files.');
      }

      const existingByDocNo = new Map<string, Deliverable>();
      for (const r of currentProject.rows) {
        const key = String(r.documentNumber || '').trim().toUpperCase();
        if (key && !existingByDocNo.has(key)) {
          existingByDocNo.set(key, r);
        }
      }

      const createdById = new Map<string, Deliverable>();
      const createdIdByDocNo = new Map<string, string>();
      const updatedById = new Map<string, Deliverable>();
      const importAuditEntries: AuditLogEntry[] = [];

      for (const row of lines.slice(1)) {
        const obj: Record<string, string> = {};
        FIELDS.forEach((f, i) => {
          if (mapping[i] >= 0) {
            obj[f[0]] = String(row[mapping[i]] ?? '');
          }
        });

        const docNo = String(obj.documentNumber || buildNumber(obj) || '').trim();
        if (!docNo) continue;
        obj.documentNumber = docNo;
        const docKey = docNo.toUpperCase();

        const existingMatch = existingByDocNo.get(docKey);
        if (existingMatch) {
          const prior = updatedById.get(existingMatch._id) || existingMatch;
          const merged = createDeliverable(currentProject.code, {
            ...prior,
            ...obj,
            _id: existingMatch._id,
          });
          updatedById.set(existingMatch._id, merged);
          if (serverSettings.auditTrailEnabled) {
            importAuditEntries.push(
              createAuditEntry({
                user: currentUser,
                userRole: roleLabel,
                action: 'edited',
                deliverableId: existingMatch._id,
                documentNumber: docNo,
                description: obj.description || prior.description,
                summary: 'Updated deliverable via spreadsheet import.',
              })
            );
          }
        } else {
          const pendingCreateId = createdIdByDocNo.get(docKey);
          if (pendingCreateId) {
            const priorCreate = createdById.get(pendingCreateId)!;
            const mergedCreate = createDeliverable(currentProject.code, {
              ...priorCreate,
              ...obj,
              _id: pendingCreateId,
            });
            createdById.set(pendingCreateId, mergedCreate);
          } else {
            const newDeliv = createDeliverable(currentProject.code, obj);
            createdById.set(newDeliv._id, newDeliv);
            createdIdByDocNo.set(docKey, newDeliv._id);
            if (serverSettings.auditTrailEnabled) {
              importAuditEntries.push(
                createAuditEntry({
                  user: currentUser,
                  userRole: roleLabel,
                  action: 'added',
                  deliverableId: newDeliv._id,
                  documentNumber: newDeliv.documentNumber || docNo,
                  description: newDeliv.description,
                  summary: 'Added deliverable via CSV import.',
                })
              );
            }
          }
        }
      }

      const toCreate = Array.from(createdById.values());
      const toUpdate = Array.from(updatedById.values());

      if (toCreate.length === 0 && toUpdate.length === 0) {
        showToast(
          'No deliverable rows with a Document Number were found in the CSV.',
          'warning'
        );
        return;
      }

      if (toCreate.length > 0 && !perms.canAddDeliverables) {
        throw new Error(
          'Add Deliverables permission is required to create new deliverables from CSV.'
        );
      }
      if (toUpdate.length > 0 && !perms.canEditDeliverables) {
        throw new Error(
          'Edit Deliverables permission is required to update existing deliverables from CSV.'
        );
      }

      await importSharedDeliverablesBatch({
        project: currentProject,
        toCreate,
        toUpdate,
        auditEntries: importAuditEntries,
        actorUid: sessionUser.uid,
      });

      showToast(
        `CSV synced to ${currentProject.code}: added ${toCreate.length}, updated ${toUpdate.length} deliverables.`,
        'success'
      );
    } catch (err: unknown) {
      const msg = formatActionError(err, 'Unknown error');
      showToast('Import failed: ' + msg, 'warning');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApplyBuilder = async (data: Record<NamingKey, string>) => {
    if (!currentProject || !sessionUser) return;
    if (builderTargetRowId && !perms.canEditDeliverables) return;
    if (!builderTargetRowId && !perms.canAddDeliverables) return;
    const newDocNumber = buildNumber(data);

    try {
      if (builderTargetRowId) {
        const existingRow = currentProject.rows.find((r) => r._id === builderTargetRowId);
        if (!existingRow) return;
        const prevDocNo = existingRow.documentNumber || '';
        const changedFields: Partial<Deliverable> = {
          ...data,
          documentNumber: newDocNumber,
          type: data.informationType || existingRow.type,
        };
        const auditEntry =
          serverSettings.auditTrailEnabled && prevDocNo !== newDocNumber
            ? createAuditEntry({
                user: currentUser,
                userRole: roleLabel,
                action: 'edited',
                deliverableId: existingRow._id,
                documentNumber: newDocNumber,
                description: existingRow.description,
                field: 'DOCUMENT NUMBER',
                oldValue: prevDocNo,
                newValue: newDocNumber,
                summary: 'Updated Document Number using Document Number Builder.',
              })
            : null;

        await updateSharedDeliverable({
          project: currentProject,
          deliverableId: existingRow._id,
          patch: changedFields,
          auditEntry,
          actorUid: sessionUser.uid,
        });
        showToast(`Updated deliverable ${newDocNumber || 'row'}.`, 'success');
      } else {
        const newDeliv = createDeliverable(currentProject.code, {
          ...data,
          documentNumber: newDocNumber,
          type: data.informationType || 'DR',
        });
        const auditEntry = serverSettings.auditTrailEnabled
          ? createAuditEntry({
              user: currentUser,
              userRole: roleLabel,
              action: 'added',
              deliverableId: newDeliv._id,
              documentNumber: newDocNumber,
              description: newDeliv.description,
              summary: 'Added new deliverable via Document Number Builder.',
            })
          : null;
        await addSharedDeliverablesBatch({
          project: currentProject,
          deliverables: [newDeliv],
          auditEntries: auditEntry ? [auditEntry] : [],
          actorUid: sessionUser.uid,
        });
        if (activeTab === 'tidp' && data.originator) {
          setTeamFilter(data.originator);
          if (search) setSearch('');
          if (statusFilter) setStatusFilter('');
        } else {
          if (search || teamFilter || statusFilter) {
            clearFilters();
          }
          if (activeTab !== 'midp') {
            setActiveTab('midp');
          }
        }
        showToast(`Added deliverable ${newDocNumber}.`, 'success');
      }
    } catch (err: unknown) {
      const msg = formatActionError(err, 'Unable to save deliverable.');
      showToast(`Could not save deliverable: ${msg}`, 'warning');
    }
  };

  const handleSaveCodeLists = async (newLists: Record<NamingKey, string[]>) => {
    const targetProj = manageCodesProject || currentProject;
    if (!targetProj) return;
    if (!isAdmin && !canUserManageProject(targetProj, activeUser)) return;
    try {
      await saveSharedCodeLists({
        projectId: targetProj.id,
        projectCode: targetProj.code,
        codeLists: newLists,
      });
      showToast(`Saved naming dropdown lists for ${targetProj.code}.`, 'success');
    } catch (err: unknown) {
      showToast(
        `Could not save naming dropdowns: ${formatActionError(err, 'Unable to save code lists.')}`,
        'warning'
      );
    }
  };

  const builderTargetRow = useMemo(() => {
    if (!currentProject) return null;
    return currentProject.rows.find((r) => r._id === builderTargetRowId) || null;
  }, [currentProject, builderTargetRowId]);

  const handleSignOut = async () => {
    if (sessionUser && currentProject) {
      await clearProjectPresence(currentProject.id, sessionUser.uid);
    }
    await signOutUser();
  };

  const handleRefreshWorkspace = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    fetchedFavIdsRef.current.clear();
    try {
      const res = await refreshWorkspaceFromServer({
        userEmail,
        isAdmin,
        activeProjectId: currentProject?.id,
        activeProjectCode: currentProject?.code,
      });
      if (res.ok) {
        showToast(
          `Refreshed from ${res.source} (${res.projectCount} projects, ${res.deliverableCount} deliverables).`,
          'success'
        );
      } else {
        showToast(
          res.error
            ? `Refresh warning: ${res.error} Showing cached data.`
            : 'Cloudflare D1 unavailable; showing cached data.',
          'warning'
        );
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, isAdmin, currentProject?.id, currentProject?.code, userEmail, showToast]);

  // =======================================================================
  // Auth & Loading Gates
  // =======================================================================

  if (sessionUser === undefined) {
    return (
      <div className="min-h-screen bg-[#f3f6fa] flex items-center justify-center p-6 font-sans text-[#263449]">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-3 border-[#2366a4] border-t-transparent rounded-full animate-spin mx-auto" />
          <div className="text-[13px] font-semibold text-[#475e77]">
            Connecting to Nicholas O&apos;Dwyer Cloud Workspace...
          </div>
        </div>
      </div>
    );
  }

  if (sessionUser === null) {
    return <AuthGate mode="signin" initialEmailError={emailLinkError} />;
  }

  if (!sessionUser.emailVerified) {
    return (
      <AuthGate
        mode="verify-email"
        userEmail={sessionUser.email}
        userName={sessionUser.displayName}
        onSessionRefreshed={(refreshed) => {
          setSessionUser(refreshed);
        }}
      />
    );
  }

  if (sessionStatus === 'loading' || (sessionStatus === 'ready' && !projectsLoaded)) {
    return (
      <div className="min-h-screen bg-[#f3f6fa] flex items-center justify-center p-6 font-sans text-[#263449]">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-3 border-[#2366a4] border-t-transparent rounded-full animate-spin mx-auto" />
          <div className="text-[13px] font-semibold text-[#475e77]">
            Syncing shared MIDP &amp; TIDP registers...
          </div>
        </div>
      </div>
    );
  }

  if (sessionStatus === 'unauthorized') {
    return (
      <AuthGate
        mode="unauthorized"
        userEmail={sessionUser.email}
        userName={sessionUser.displayName}
        onRetryCheck={() => initSession(sessionUser)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f3f6fa] text-[#263449] font-sans antialiased flex flex-col">
      <Header
        isAdmin={isAdmin}
        canManageSettings={canManageAnyProject}
        activeEnvironment={activeEnvironment}
        activeUser={activeUser}
        userPhotoUrl={sessionUser.photoURL}
        onlineCollaborators={activeCollaborators}
        activePage={activePage}
        onNavigatePage={setActivePage}
        onOpenSettings={() => {
          if (currentProject && !settingsProjectId) {
            setSettingsProjectId(currentProject.id);
          }
          setSettingsInitialSubTab('project');
          setActivePage('settings');
        }}
        onRefresh={handleRefreshWorkspace}
        isRefreshing={isRefreshing}
        activeProjectCode={currentProject?.code}
        onSignOut={handleSignOut}
      />

      {toast && (
        <div
          role="status"
          className={`px-5 py-2.5 text-[12px] font-semibold border-b flex items-center justify-between gap-3 ${
            toast.tone === 'warning'
              ? 'bg-[#fff8e7] text-[#855400] border-[#f2dca6]'
              : toast.tone === 'success'
              ? 'bg-[#eefaf4] text-[#197a54] border-[#bde6cf]'
              : 'bg-[#edf6ff] text-[#1c5580] border-[#bdd7ee]'
          }`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="bg-transparent border-0 text-current font-bold cursor-pointer px-1"
            aria-label="Dismiss notification"
          >
            ✕
          </button>
        </div>
      )}

      {!currentProject ? (
        <main className="p-6 max-w-xl mx-auto flex-1 flex items-center justify-center">
          <div className="bg-white border border-[#d9e2ed] rounded-[12px] p-8 text-center shadow-sm space-y-4">
            <h1 className="text-[18px] font-bold text-[#14253d] m-0">
              No {activeEnvironment === 'testing' ? 'Testing Demo' : 'Production'} Projects Available
            </h1>
            <p className="text-[13px] text-[#6c7e90] m-0">
              {isAdmin
                ? `Create a shared MIDP/TIDP project in ${activeEnvironment}, or switch to the Testing Sandbox with demonstration data.`
                : 'Ask a Workspace Administrator to assign an MIDP project to your account or switch to Testing (Demo Data).'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {isAdmin && workspacePerms.canCreateProject && (
                <button
                  type="button"
                  onClick={() => setProjectModalMode('create')}
                  className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-4 py-2 text-[13px] font-bold cursor-pointer"
                >
                  + New Project
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  handleSwitchEnvironment(
                    activeEnvironment === 'production' ? 'testing' : 'production'
                  )
                }
                className="bg-white hover:bg-[#edf6ff] text-[#2366a4] border border-[#b5d5ef] rounded-[6px] px-4 py-2 text-[13px] font-bold cursor-pointer"
              >
                {activeEnvironment === 'production'
                  ? 'Open Testing (Demo Data)'
                  : 'Switch to Production'}
              </button>
            </div>
          </div>
        </main>
      ) : activePage === 'home' ? (
        <HomeView
          projects={projects}
          activeProjectId={currentProject.id}
          favoriteProjectIds={favoriteProjectIds}
          recentProjectIds={recentProjectIds}
          activeUser={activeUser}
          isAdmin={isAdmin}
          canCreateProject={workspacePerms.canCreateProject}
          activeEnvironment={activeEnvironment}
          onSwitchEnvironment={handleSwitchEnvironment}
          onToggleFavorite={handleToggleFavorite}
          onOpenProject={handleOpenProjectFromHome}
          onOpenNewProject={() => setProjectModalMode('create')}
        />
      ) : activePage === 'settings' && settingsProject ? (
        <main className="p-4 sm:p-5 max-w-7xl w-full mx-auto flex-1">
          <SettingsView
            project={settingsProject}
            allProjects={projects}
            totalProjects={projects.length}
            isAdmin={isAdmin}
            canManageProject={canManageSettingsProject}
            users={settingsUsers}
            activeUser={activeUser}
            activeEnvironment={activeEnvironment}
            onSwitchEnvironment={handleSwitchEnvironment}
            onSeedTestingDemo={handleSeedTestingDemo}
            onResetTestingDemo={handleResetTestingDemo}
            initialSubTab={settingsInitialSubTab}
            onSelectSettingsProject={(pid) => setSettingsProjectId(pid)}
            onAddUser={handleAddUser}
            onUpdateUserRole={handleUpdateUserRole}
            onUpdateUserPermissions={handleUpdateUserPermissions}
            onRemoveUser={handleRemoveUser}
            onUpdateProjectMemberAccess={handleUpdateProjectMemberAccess}
            onUpdateProjectMeta={handleUpdateProjectMeta}
            onUpdateProjectWiseConfig={handleUpdateProjectWiseConfig}
            onOpenManageCodes={(pid) => {
              setManageCodesProjectId(pid);
              setIsManageCodesOpen(true);
            }}
            onApplyStandardCodeLists={async (pid, pcode, codeLists) => {
              await saveSharedCodeLists({
                projectId: pid,
                projectCode: pcode,
                codeLists,
              });
              showToast(`Applied standard naming code lists to ${pcode}.`, 'success');
            }}
            onOpenNewProject={() => setProjectModalMode('create')}
            onDeleteProject={handleDeleteProject}
            onClearDeliverables={handleClearDeliverables}
            serverSettings={serverSettings}
            onSaveServerSettings={handleSaveServerSettings}
            backupSettings={backupSettings}
            localSnapshots={localSnapshots}
            onSaveBackupSettings={handleSaveBackupSettings}
            onCreateLocalSnapshot={handleCreateLocalSnapshot}
            onDeleteLocalSnapshot={handleDeleteLocalSnapshot}
            onClearLocalSnapshots={handleClearLocalSnapshots}
            onRestoreBackupProjects={handleRestoreBackupProjects}
            cdeConfig={settingsCdeConfig}
            pwEnvironments={settingsPwEnvs}
            pwAttributeMappings={settingsPwMappings}
            pwFolders={settingsPwFolders}
            pwSyncHistory={settingsPwSyncHistory}
            pwAuditLogs={settingsPwAuditLogs}
            schedulerStatus={settingsSchedulerStatus}
            onRefreshScheduler={() => void refreshCdeScheduler(settingsProject)}
            onFlushScheduled={() => {
              if (!sessionUser || !settingsProject) return;
              void flushPendingScheduledSync({
                project: settingsProject,
                actorUid: sessionUser.uid,
                actorEmail: userEmail,
                userRole: roleLabel,
              }).then((flushed) => {
                if (flushed) {
                  showToast('Applied scheduled ProjectWise sync results.', 'success');
                  void refreshCdeScheduler(settingsProject);
                }
              });
            }}
            actorUid={sessionUser.uid}
            onNotify={showToast}
            onBackToRegister={() => {
              if (settingsProject) {
                handleSelectProject(settingsProject.id);
              }
              setActiveTab('midp');
              setActivePage('workspace');
            }}
          />
        </main>
      ) : (
        <main className="p-4 sm:p-5 max-w-full overflow-x-hidden flex-1 flex flex-col">
          {/* Heading & Top Primary Actions */}
          <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
            <div>
              <h1 className="text-[21px] font-bold text-[#14253d] m-0 tracking-tight">
                Master Information Delivery Plan
              </h1>
            </div>

            <div className="flex flex-wrap gap-2 items-center">
              <button
                type="button"
                disabled={!perms.canAddDeliverables}
                onClick={() => handleAddRows(1)}
                title={
                  perms.canAddDeliverables
                    ? 'Add a new deliverable row'
                    : 'Add Deliverables permission required'
                }
                className="bg-[#2366a4] text-white border border-[#2366a4] hover:enabled:bg-[#194f82] disabled:opacity-45 disabled:cursor-not-allowed rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                + Add Deliverable
              </button>
              <button
                type="button"
                disabled={!perms.canAddDeliverables}
                onClick={() => handleAddRows(5)}
                title={
                  perms.canAddDeliverables
                    ? 'Add 5 deliverable rows'
                    : 'Add Deliverables permission required'
                }
                className="bg-white text-[#14253d] border border-[#c5d3e1] hover:enabled:bg-[#ecf5ff] disabled:opacity-45 disabled:cursor-not-allowed rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors cursor-pointer whitespace-nowrap"
              >
                + 5 Rows
              </button>
              <label
                title={
                  perms.canImportExport
                    ? 'Import deliverables from CSV or Excel (.xls)'
                    : 'Import / Export permission required'
                }
                className={`bg-white text-[#14253d] border border-[#c5d3e1] rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors whitespace-nowrap inline-flex items-center ${
                  perms.canImportExport
                    ? 'hover:bg-[#ecf5ff] cursor-pointer'
                    : 'opacity-45 cursor-not-allowed'
                }`}
              >
                Import CSV
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xls,text/csv,application/vnd.ms-excel"
                  disabled={!perms.canImportExport}
                  onChange={handleCSVImport}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                disabled={!perms.canImportExport}
                onClick={() => exportToCSV(currentProject)}
                title={
                  perms.canImportExport
                    ? 'Export MIDP to CSV'
                    : 'Import / Export permission required'
                }
                className="bg-white text-[#14253d] border border-[#c5d3e1] hover:enabled:bg-[#ecf5ff] disabled:opacity-45 disabled:cursor-not-allowed rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors cursor-pointer whitespace-nowrap"
              >
                Export CSV
              </button>
              <button
                type="button"
                disabled={!perms.canImportExport}
                onClick={() => exportToExcel(currentProject)}
                title={
                  perms.canImportExport
                    ? 'Export MIDP to Excel (.xls)'
                    : 'Import / Export permission required'
                }
                className="bg-white text-[#14253d] border border-[#c5d3e1] hover:enabled:bg-[#ecf5ff] disabled:opacity-45 disabled:cursor-not-allowed rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors cursor-pointer whitespace-nowrap"
              >
                Export Excel (.xls)
              </button>
              <button
                type="button"
                onClick={() => setIsProjectWiseModalOpen(true)}
                title="Open ProjectWise CDE sync status, diagnostics, and connection settings"
                className="bg-[#edf6ff] text-[#1c5580] border border-[#b5d5ef] hover:bg-[#dceefa] rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>ProjectWise Sync</span>
                {(currentCdeConfig?.enabled ||
                  (currentProject.projectWise?.enabled &&
                    currentProject.projectWise.serverUrl.trim())) && (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      currentCdeConfig?.status === 'connected' ||
                      currentProject.projectWise?.status === 'connected'
                        ? 'bg-[#197a54]'
                        : currentCdeConfig?.status === 'error'
                        ? 'bg-[#b73b42]'
                        : 'bg-[#2366a4]'
                    }`}
                  />
                )}
              </button>
            </div>
          </div>

          {/* Project Controls */}
          <ProjectControls
            projects={projects}
            activeProjectId={currentProject.id}
            onSelectProject={handleSelectProject}
          />

          {/* Document Number Banner */}
          <DocumentNumberBanner
            canAdd={perms.canAddDeliverables}
            onManageCodes={() => {
              setManageCodesProjectId(currentProject.id);
              setIsManageCodesOpen(true);
            }}
            onOpenNewNumber={() => {
              if (!perms.canAddDeliverables) return;
              setBuilderTargetRowId(null);
              setIsBuilderOpen(true);
            }}
          />

          {/* Help */}
          <HelpDetails />

          {/* Stats Bar */}
          <StatsBar rows={currentProject.rows} />

          {/* Toolbar */}
          <Toolbar
            projectName={currentProject.name}
            projectCode={currentProject.code}
            search={search}
            onSearchChange={setSearch}
            teamFilter={teamFilter}
            onTeamFilterChange={setTeamFilter}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            teams={availableOriginators}
            statuses={availableStatuses}
            onClearFilters={clearFilters}
            auditCount={(currentProject.auditLog || []).length}
            onOpenAudit={() => setIsAuditModalOpen(true)}
            activeCollaborators={activeCollaborators}
          />

          {/* Tabs */}
          <div className="flex items-center justify-between border-b border-[#d9e2ed] bg-white pl-1 pr-3 shadow-sm gap-2 overflow-x-auto">
            <div className="flex items-center shrink-0">
              {(
                [
                  { id: 'midp', label: 'MIDP Register' },
                  { id: 'tidp', label: 'Task Team TIDP' },
                  { id: 'dashboard', label: 'Dashboard' },
                  {
                    id: 'cde_register',
                    label: `CDE Document Register${
                      currentPwDocs.length > 0 ? ` (${currentPwDocs.length})` : ''
                    }`,
                  },
                  {
                    id: 'cde_folders',
                    label: `CDE Folder Explorer${
                      currentPwFolders.length > 0 ? ` (${currentPwFolders.length})` : ''
                    }`,
                  },
                  { id: 'cde_compliance', label: 'CDE Compliance Dashboard' },
                  { id: 'cde_placeholders', label: 'Placeholder Creation' },
                ] as Array<{ id: WorkspaceTabId; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab.id)}
                  className={`border-0 rounded-none bg-white font-bold px-3.5 py-3 text-[12px] border-b-[3px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'text-[#2366a4] border-b-[#2366a4]'
                      : 'text-[#687b90] border-b-transparent hover:text-[#14253d]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {(activeTab === 'midp' || activeTab === 'tidp') && (
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#344a64] cursor-pointer whitespace-nowrap shrink-0 py-1.5">
                <input
                  type="checkbox"
                  checked={showCdeColumns}
                  onChange={(e) => setShowCdeColumns(e.target.checked)}
                  className="accent-[#2366a4] cursor-pointer"
                />
                <span>CDE Verification Columns</span>
              </label>
            )}
          </div>

          {/* Main Content Area based on Tab */}
          {(activeTab === 'midp' || activeTab === 'tidp') && (
            <SpreadsheetGrid
              project={currentProject}
              filteredRows={filteredRows}
              totalRowsCount={currentProject.rows.length}
              activeTab={activeTab}
              canEdit={perms.canEditDeliverables}
              canDelete={perms.canDeleteDeliverables}
              onUpdateCell={handleUpdateCell}
              onUploadDeliverableFile={handleUploadDeliverableFile}
              uploadingRowId={uploadingRowId}
              onOpenBuilder={(id) => {
                if (!perms.canEditDeliverables) return;
                setBuilderTargetRowId(id);
                setIsBuilderOpen(true);
              }}
              onDeleteRow={handleDeleteRow}
              cdeVerificationByRowId={cdeVerification.byDeliverableId}
              showCdeColumns={showCdeColumns}
            />
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              rows={currentProject.rows}
              projectCode={currentProject.code}
            />
          )}

          {activeTab === 'cde_register' && (
            <CdeDocumentRegisterView
              project={currentProject}
              cdeConfig={currentCdeConfig}
              pwDocs={currentPwDocs}
              verifications={cdeVerification.byDeliverableId}
              canManage={isAdmin || canManageCurrentProject}
              isSyncing={isCdeSyncing}
              onSyncDocuments={() => void handleQuickCdeSync('documents')}
              onGoToSettings={() => {
                setSettingsProjectId(currentProject.id);
                setSettingsInitialSubTab('projectwise');
                setActivePage('settings');
              }}
            />
          )}

          {activeTab === 'cde_folders' && (
            <CdeFolderExplorerView
              project={currentProject}
              cdeConfig={currentCdeConfig}
              pwFolders={currentPwFolders}
              pwDocs={currentPwDocs}
              canManage={isAdmin || canManageCurrentProject}
              isSyncing={isCdeSyncing}
              onSyncFolders={() => void handleQuickCdeSync('folders')}
              onGoToSettings={() => {
                setSettingsProjectId(currentProject.id);
                setSettingsInitialSubTab('projectwise');
                setActivePage('settings');
              }}
              onUseFolderForPlaceholder={(folder) => {
                setPlaceholderTargetFolderGuid(folder.folderGuid);
                handleTabChange('cde_placeholders');
              }}
            />
          )}

          {activeTab === 'cde_compliance' && (
            <CdeComplianceDashboardView
              project={currentProject}
              rows={currentProject.rows}
              pwDocs={currentPwDocs}
              cdeConfig={currentCdeConfig}
              verificationResult={cdeVerification}
              onNavigateToRow={(docNo) => {
                setSearch(docNo);
                setTeamFilter('');
                setStatusFilter('');
                setActiveTab('midp');
              }}
              onOpenPlaceholderCreation={() => handleTabChange('cde_placeholders')}
              onGoToSettings={() => {
                setSettingsProjectId(currentProject.id);
                setSettingsInitialSubTab('projectwise');
                setActivePage('settings');
              }}
            />
          )}

          {activeTab === 'cde_placeholders' && (
            <CdePlaceholderTemplateView
              project={currentProject}
              cdeConfig={currentCdeConfig}
              rows={currentProject.rows}
              pwDocs={currentPwDocs}
              pwFolders={currentPwFolders}
              pwEnvironments={currentPwEnvs}
              placeholderRequests={currentPwPlaceholderReqs}
              verifications={cdeVerification.byDeliverableId}
              initialDestinationFolderGuid={placeholderTargetFolderGuid}
              actorUid={sessionUser.uid}
              actorEmail={userEmail}
              userRole={roleLabel}
              canWrite={isAdmin || canManageCurrentProject || perms.canAddDeliverables}
              onGoToSettings={() => {
                setSettingsProjectId(currentProject.id);
                setSettingsInitialSubTab('projectwise');
                setActivePage('settings');
              }}
              onNotify={showToast}
            />
          )}

          {/* Footer info bar */}
          <div className="flex justify-between items-center gap-4 flex-wrap p-3 px-4 bg-white border border-[#d9e2ed] border-t-0 text-[#6c7e90] text-[12px] rounded-b-[8px] shadow-sm">
            <span className="font-semibold text-[#334a64]">
              {currentProject.code} · Showing {filteredRows.length} of{' '}
              {currentProject.rows.length} deliverables
              {activeTab === 'tidp' ? ' · TIDP view' : ''}
            </span>
            <span className="text-[11px] text-[#788899]">
              Tip: edit nine naming containers to generate Document Number · All edits sync live
              across team members
            </span>
          </div>
        </main>
      )}

      {/* Modals */}
      {currentProject && (
        <>
          <DocumentNumberModal
            isOpen={isBuilderOpen}
            onClose={() => setIsBuilderOpen(false)}
            project={currentProject}
            targetRow={builderTargetRow}
            onApply={handleApplyBuilder}
          />

          <ManageCodesModal
            isOpen={isManageCodesOpen}
            onClose={() => {
              setIsManageCodesOpen(false);
              setManageCodesProjectId(null);
            }}
            project={manageCodesProject || currentProject}
            onSaveCodes={handleSaveCodeLists}
          />

          <AuditLogModal
            isOpen={isAuditModalOpen}
            onClose={() => setIsAuditModalOpen(false)}
            project={currentProject}
            currentUser={currentUser}
            isAdmin={isAdmin}
            userRole={roleLabel}
          />

          {isProjectWiseModalOpen && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0a1728]/60 backdrop-blur-[2px]"
              onClick={() => setIsProjectWiseModalOpen(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="ProjectWise Sync"
                onClick={(e) => e.stopPropagation()}
                className="bg-white border border-[#d9e2ed] rounded-[11px] shadow-[0_20px_60px_rgba(20,37,61,0.35)] max-w-4xl w-full max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between px-5 py-3.5 bg-[#f7f9fc] border-b border-[#e4ecf5]">
                  <div className="flex items-center gap-2 text-[14px] font-bold text-[#14253d]">
                    <Link2 className="w-4 h-4 text-[#2366a4]" />
                    <span>ProjectWise Sync · {currentProject.code}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsProjectWiseModalOpen(false)}
                    aria-label="Close ProjectWise Sync"
                    className="w-7 h-7 rounded-[5px] border border-[#cbd6e4] bg-white hover:bg-[#f1f5fa] text-[#475e77] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <ProjectWiseView
                  rows={currentProject.rows}
                  projectCode={currentProject.code}
                  projectWise={currentProject.projectWise}
                  cdeConfig={currentCdeConfig}
                  complianceSummary={cdeVerification.summary}
                  isAdmin={canManageCurrentProject}
                  onOpenComplianceDashboard={() => {
                    setIsProjectWiseModalOpen(false);
                    setActiveTab('cde_compliance');
                  }}
                  onOpenProjectWiseSettings={() => {
                    setIsProjectWiseModalOpen(false);
                    setSettingsProjectId(currentProject.id);
                    setSettingsInitialSubTab('projectwise');
                    setActivePage('settings');
                  }}
                />
              </div>
            </div>
          )}
        </>
      )}

      <ProjectModal
        isOpen={projectModalMode !== null}
        mode={projectModalMode || 'create'}
        projectToEdit={projectModalMode === 'edit' ? currentProject : null}
        existingProjects={projects}
        onClose={() => setProjectModalMode(null)}
        onSubmit={
          projectModalMode === 'create' ? handleCreateProject : handleEditProject
        }
      />

      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0a1728]/60 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white border border-[#d9e2ed] rounded-[11px] shadow-[0_20px_60px_rgba(20,37,61,0.35)] max-w-md w-full p-6 space-y-4"
          >
            <h2 className="text-[17px] font-bold text-[#14253d] m-0">
              {confirmDialog.title}
            </h2>
            <p className="text-[13px] text-[#475e77] leading-relaxed m-0">
              {confirmDialog.message}
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 bg-white border border-[#cbd6e4] hover:bg-[#f8fafc] text-[#263449] rounded-[6px] text-[13px] font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  try {
                    await action();
                  } catch (err: unknown) {
                    showToast(
                      formatActionError(err, 'Unable to complete action.'),
                      'warning'
                    );
                  }
                }}
                className="px-3.5 py-2 bg-[#a53e46] hover:bg-[#882e35] text-white border border-[#a53e46] rounded-[6px] text-[13px] font-bold cursor-pointer"
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
