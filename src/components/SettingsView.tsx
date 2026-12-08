import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  Trash2,
  ShieldCheck,
  Users,
  Settings as SettingsIcon,
  RotateCcw,
  Lock,
  CheckCircle2,
  Mail,
  Copy,
  Check,
  KeyRound,
  Link2,
  FolderPlus,
  ExternalLink,
  Server,
  HardDrive,
  History,
} from 'lucide-react';
import {
  CdeIntegrationConfig,
  EnterpriseRole,
  LocalBackupSettings,
  LocalBackupSnapshot,
  NamingKey,
  Project,
  ProjectMemberAccess,
  ProjectWiseConfig,
  PwAttributeMapping,
  PwAuditLogEntry,
  PwEnvironment,
  PwFolder,
  PwSyncHistoryEntry,
  UserPermissions,
  UserRole,
  WorkspaceEnvironment,
  WorkspaceServerSettings,
  WorkspaceUser,
} from '../types';
import {
  defaultPermissionsForRole,
  exportToCSV,
  isWorkspaceAdminRole,
  uniqueCodes,
} from '../utils/helpers';
import { formatApiError } from '../services/authClient';
import {
  CORK_DOCKLANDS_SPEC,
  CORK_DOCKLANDS_STANDARD_NAME,
  INFORMATION_STANDARD_OPTIONS,
  NATIONAL_ANNEX_SPEC,
  NATIONAL_ANNEX_STANDARD_NAME,
  getStandardDefaultCodeLists,
  isCorkDocklandsStandard,
  isNationalAnnexStandard,
} from '../utils/informationStandards';
import { lookupProjectMemberOverride } from '../services/worksharingService';
import {
  LocalBackupSettingsPanel,
  ServerSettingsPanel,
} from './ServerBackupSettings';
import { CdeIntegrationsSettings } from './CdeIntegrationsSettings';
import { CdeSchedulerSnapshot, CdeSyncHistoryView } from './CdeSyncHistoryView';

export type SettingsSubTab =
  | 'project'
  | 'permissions'
  | 'people'
  | 'projectwise'
  | 'cde_history'
  | 'server'
  | 'backup';

interface SettingsViewProps {
  project: Project;
  allProjects: Project[];
  totalProjects: number;
  isAdmin: boolean;
  canManageProject: boolean;
  users: WorkspaceUser[];
  activeUser: WorkspaceUser;
  activeEnvironment: WorkspaceEnvironment;
  onSwitchEnvironment: (env: WorkspaceEnvironment) => void;
  onSeedTestingDemo: () => Promise<void>;
  onResetTestingDemo: () => Promise<void>;
  initialSubTab?: SettingsSubTab;
  onSelectSettingsProject: (projectId: string) => void;
  onAddUser: (user: {
    name: string;
    email: string;
    role: UserRole;
    enterpriseRole?: EnterpriseRole;
    team: string;
    permissions: UserPermissions;
    assignedProjectIds?: string[];
  }) => Promise<WorkspaceUser | void> | void;
  onUpdateUserRole: (
    userId: string,
    role: UserRole,
    enterpriseRole?: EnterpriseRole
  ) => void | Promise<void>;
  onUpdateUserPermissions: (
    userId: string,
    permissions: UserPermissions
  ) => void | Promise<void>;
  onRemoveUser: (userId: string) => void | Promise<void>;
  onUpdateProjectMemberAccess: (
    project: Project,
    member: WorkspaceUser,
    access: ProjectMemberAccess
  ) => void | Promise<void>;
  onUpdateProjectMeta: (
    project: Project,
    name: string,
    code: string,
    clientName?: string,
    infoManager?: string,
    standard?: string
  ) => void | Promise<void>;
  onUpdateProjectWiseConfig: (
    projectId: string,
    config: ProjectWiseConfig
  ) => void | Promise<void>;
  onOpenManageCodes: (projectId: string) => void;
  onApplyStandardCodeLists?: (
    projectId: string,
    projectCode: string,
    codeLists: Record<NamingKey, string[]>
  ) => Promise<void> | void;
  onOpenNewProject: () => void;
  onDeleteProject?: (project: Project) => void;
  onClearDeliverables?: (project: Project) => void;
  serverSettings: WorkspaceServerSettings;
  onSaveServerSettings: (settings: WorkspaceServerSettings) => Promise<void>;
  backupSettings: LocalBackupSettings;
  localSnapshots: LocalBackupSnapshot[];
  onSaveBackupSettings: (settings: LocalBackupSettings) => void;
  onCreateLocalSnapshot: (label?: string) => void;
  onDeleteLocalSnapshot: (snapshotId: string) => void;
  onClearLocalSnapshots: () => void;
  onRestoreBackupProjects: (projects: Project[], sourceLabel: string) => void;
  onBackToRegister: () => void;
  cdeConfig?: CdeIntegrationConfig | null;
  pwEnvironments?: PwEnvironment[];
  pwAttributeMappings?: PwAttributeMapping[];
  pwFolders?: PwFolder[];
  pwSyncHistory?: PwSyncHistoryEntry[];
  pwAuditLogs?: PwAuditLogEntry[];
  schedulerStatus?: CdeSchedulerSnapshot | null;
  onRefreshScheduler?: () => void;
  onFlushScheduled?: () => void;
  actorUid?: string;
  onNotify?: (message: string, tone: 'info' | 'warning' | 'success') => void;
}

const PERMISSION_LABELS: {
  key: keyof UserPermissions;
  label: string;
  hint: string;
  adminOnly?: boolean;
}[] = [
  {
    key: 'canCreateProject',
    label: 'Create Projects',
    hint: 'Admin only: provision new MIDP projects',
    adminOnly: true,
  },
  {
    key: 'canAddDeliverables',
    label: 'Add Deliverables',
    hint: 'Add rows & generate document numbers',
  },
  {
    key: 'canEditDeliverables',
    label: 'Edit Deliverables',
    hint: 'Modify cell values, statuses & CDE links',
  },
  {
    key: 'canDeleteDeliverables',
    label: 'Remove Deliverables',
    hint: 'Delete rows from MIDP / TIDP registers',
  },
  {
    key: 'canImportExport',
    label: 'Import / Export',
    hint: 'Import CSV and export CSV / Excel files',
  },
  {
    key: 'canManageSettings',
    label: 'Access Settings',
    hint: 'Configure project settings & user access',
  },
];

const ENTERPRISE_ROLES: { label: EnterpriseRole; legacyRole: UserRole }[] = [
  { label: 'System Administrator', legacyRole: 'Administrator' },
  { label: 'Organisation Administrator', legacyRole: 'Administrator' },
  { label: 'Project Administrator', legacyRole: 'Project Manager' },
  { label: 'Information Manager', legacyRole: 'Project Manager' },
  { label: 'Task Team Member', legacyRole: 'Contributor' },
  { label: 'Reviewer', legacyRole: 'Viewer' },
  { label: 'Read-only User', legacyRole: 'Viewer' },
];

const legacyToDefaultEnterpriseRole = (role: UserRole): EnterpriseRole => {
  if (role === 'Administrator') return 'System Administrator';
  if (role === 'Project Manager') return 'Information Manager';
  if (role === 'Contributor') return 'Task Team Member';
  return 'Read-only User';
};

const getInitials = (name: string): string => {
  const parts = name.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  project,
  allProjects,
  isAdmin,
  canManageProject,
  users,
  activeUser,
  activeEnvironment,
  onSwitchEnvironment,
  onSeedTestingDemo,
  onResetTestingDemo,
  initialSubTab = 'project',
  onSelectSettingsProject,
  onAddUser,
  onUpdateUserRole,
  onUpdateUserPermissions,
  onRemoveUser,
  onUpdateProjectMemberAccess,
  onUpdateProjectMeta,
  onUpdateProjectWiseConfig,
  onOpenManageCodes,
  onApplyStandardCodeLists,
  onOpenNewProject,
  onDeleteProject,
  onClearDeliverables,
  serverSettings,
  onSaveServerSettings,
  backupSettings,
  localSnapshots,
  onSaveBackupSettings,
  onCreateLocalSnapshot,
  onDeleteLocalSnapshot,
  onClearLocalSnapshots,
  onRestoreBackupProjects,
  onBackToRegister,
  cdeConfig = null,
  pwEnvironments = [],
  pwAttributeMappings = [],
  pwFolders = [],
  pwSyncHistory = [],
  pwAuditLogs = [],
  schedulerStatus = null,
  onRefreshScheduler,
  onFlushScheduled,
  actorUid = '',
  onNotify,
}) => {
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>(initialSubTab);

  useEffect(() => {
    if (!isAdmin && (initialSubTab === 'people' || initialSubTab === 'server')) {
      setSettingsSubTab('project');
    } else {
      setSettingsSubTab(initialSubTab);
    }
  }, [initialSubTab, isAdmin]);

  // Project metadata state
  const [name, setName] = useState(project.name);
  const [code, setCode] = useState(project.code);
  const [clientName, setClientName] = useState(
    project.clientName || 'Transport & Infrastructure Authority'
  );
  const [infoManager, setInfoManager] = useState(
    project.informationManager || 'NOD Digital Information Delivery Lead'
  );
  const [standard, setStandard] = useState(
    project.standard || 'ISO 19650-2:2018 (National Annex)'
  );
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [applyingStandardCodes, setApplyingStandardCodes] = useState(false);
  const [appliedStandardFeedback, setAppliedStandardFeedback] = useState('');

  // Sync local form state when selected project changes
  useEffect(() => {
    setName(project.name);
    setCode(project.code);
    setClientName(project.clientName || 'Transport & Infrastructure Authority');
    setInfoManager(project.informationManager || 'NOD Digital Information Delivery Lead');
    setStandard(project.standard || 'ISO 19650-2:2018 (National Annex)');
    setAppliedStandardFeedback('');
  }, [
    project.id,
    project.name,
    project.code,
    project.clientName,
    project.informationManager,
    project.standard,
  ]);

  // Add & Invite User form state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeam, setNewTeam] = useState('Civil Engineering');
  const [newRole, setNewRole] = useState<UserRole>('Contributor');
  const [newEnterpriseRole, setNewEnterpriseRole] =
    useState<EnterpriseRole>('Task Team Member');
  const [newPermissions, setNewPermissions] = useState<UserPermissions>(() =>
    defaultPermissionsForRole('Contributor', 'Task Team Member')
  );
  const [assignedProjectIds, setAssignedProjectIds] = useState<string[]>(() =>
    allProjects.map((p) => p.id)
  );
  const [addingUser, setAddingUser] = useState(false);
  const [userFormError, setUserFormError] = useState('');
  const [userFormSuccess, setUserFormSuccess] = useState('');
  const [inviteTarget, setInviteTarget] = useState<{
    name: string;
    email: string;
    role: UserRole;
    projectCodes: string[];
  } | null>(null);
  const [copiedType, setCopiedType] = useState<'link' | 'message' | null>(null);

  // Keep assignedProjectIds updated when new projects are added
  useEffect(() => {
    setAssignedProjectIds((prev) => {
      const existingSet = new Set(prev);
      const allIds = allProjects.map((p) => p.id);
      if (prev.length === 0) return allIds;
      const merged = allIds.filter((id) => existingSet.has(id));
      const newOnes = allIds.filter((id) => !existingSet.has(id));
      return [...merged, ...newOnes];
    });
  }, [allProjects.length]);

  const buildMergedStandardCodeLists = (
    targetStandard: string,
    targetCode: string
  ): Record<NamingKey, string[]> => {
    const defaults = getStandardDefaultCodeLists(targetStandard, targetCode);
    const existingRows = project.rows || [];
    return {
      project: uniqueCodes([
        targetCode,
        ...defaults.project,
        ...existingRows.map((r) => r.project),
      ]),
      phase: uniqueCodes([...defaults.phase, ...existingRows.map((r) => r.phase)]),
      element: uniqueCodes([...defaults.element, ...existingRows.map((r) => r.element)]),
      spatial: uniqueCodes([...defaults.spatial, ...existingRows.map((r) => r.spatial)]),
      level: uniqueCodes([...defaults.level, ...existingRows.map((r) => r.level)]),
      informationType: uniqueCodes([
        ...defaults.informationType,
        ...existingRows.map((r) => r.informationType),
      ]),
      originator: uniqueCodes([...defaults.originator, ...existingRows.map((r) => r.originator)]),
      projectRole: uniqueCodes([
        ...defaults.projectRole,
        ...existingRows.map((r) => r.projectRole),
      ]),
      number: uniqueCodes([...defaults.number, ...existingRows.map((r) => r.number)]),
    };
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;
    const cleanCode = code.trim().toUpperCase();
    const cleanStandard = standard.trim();
    const prevStandard = (project.standard || NATIONAL_ANNEX_STANDARD_NAME).trim();
    const standardChanged = cleanStandard !== prevStandard;
    const supportsPresetCodes =
      isCorkDocklandsStandard(cleanStandard) || isNationalAnnexStandard(cleanStandard);

    await onUpdateProjectMeta(
      project,
      name.trim(),
      cleanCode,
      clientName.trim(),
      infoManager.trim(),
      cleanStandard
    );
    if (standardChanged && supportsPresetCodes && onApplyStandardCodeLists) {
      await onApplyStandardCodeLists(
        project.id,
        cleanCode,
        buildMergedStandardCodeLists(cleanStandard, cleanCode)
      );
      setAppliedStandardFeedback(
        isCorkDocklandsStandard(cleanStandard)
          ? 'Applied Cork Docklands code lists.'
          : 'Applied ISO 19650-2:2018 (National Annex) code lists.'
      );
      setTimeout(() => setAppliedStandardFeedback(''), 3500);
    }
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handleApplyActiveStandard = async (targetStandard: string) => {
    if (!onApplyStandardCodeLists || applyingStandardCodes) return;
    setApplyingStandardCodes(true);
    try {
      const cleanCode = (code.trim() || project.code).toUpperCase();
      setStandard(targetStandard);
      if ((project.standard || NATIONAL_ANNEX_STANDARD_NAME).trim() !== targetStandard) {
        await onUpdateProjectMeta(
          project,
          name.trim() || project.name,
          cleanCode,
          clientName.trim(),
          infoManager.trim(),
          targetStandard
        );
      }
      await onApplyStandardCodeLists(
        project.id,
        cleanCode,
        buildMergedStandardCodeLists(targetStandard, cleanCode)
      );
      setAppliedStandardFeedback(
        isCorkDocklandsStandard(targetStandard)
          ? 'Cork Docklands Information Standard & code lists applied to this project.'
          : 'ISO 19650-2:2018 (National Annex) code lists applied to this project.'
      );
      setTimeout(() => setAppliedStandardFeedback(''), 4000);
    } finally {
      setApplyingStandardCodes(false);
    }
  };

  const handleNewRoleChange = (role: UserRole) => {
    const defaultEnterprise = legacyToDefaultEnterpriseRole(role);
    setNewRole(role);
    setNewEnterpriseRole(defaultEnterprise);
    setNewPermissions(defaultPermissionsForRole(role, defaultEnterprise));
  };

  const handleNewEnterpriseRoleChange = (enterpriseRole: EnterpriseRole) => {
    setNewEnterpriseRole(enterpriseRole);
    const mapped =
      ENTERPRISE_ROLES.find((r) => r.label === enterpriseRole)?.legacyRole || 'Viewer';
    setNewRole(mapped);
    setNewPermissions(defaultPermissionsForRole(mapped, enterpriseRole));
  };

  const handleToggleNewPerm = (key: keyof UserPermissions) => {
    if (key === 'canCreateProject' && newRole !== 'Administrator') return;
    setNewPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleToggleAssignedProject = (projectId: string) => {
    setAssignedProjectIds((prev) =>
      prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId]
    );
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingUser) return;
    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();

    if (!cleanName) {
      setUserFormError('Please enter the colleague’s full name.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setUserFormError('Please enter a valid email address.');
      return;
    }
    if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      setUserFormError(`A user with email "${cleanEmail}" already exists.`);
      return;
    }

    const projectCodes = allProjects
      .filter((p) => assignedProjectIds.includes(p.id))
      .map((p) => p.code);

    setAddingUser(true);
    setUserFormError('');
    setUserFormSuccess('');
    try {
      await onAddUser({
        name: cleanName,
        email: cleanEmail,
        role: newRole,
        enterpriseRole: newEnterpriseRole,
        team: newTeam.trim() || 'General',
        permissions: {
          ...newPermissions,
          canCreateProject: newRole === 'Administrator' ? newPermissions.canCreateProject : false,
        },
        assignedProjectIds,
      });
    } catch (err: unknown) {
      setUserFormError(formatApiError(err, 'Unable to provision user in workspace.'));
      setAddingUser(false);
      return;
    } finally {
      setAddingUser(false);
    }

    setInviteTarget({
      name: cleanName,
      email: cleanEmail,
      role: newRole,
      projectCodes,
    });

    setNewName('');
    setNewEmail('');
    setNewTeam('Civil Engineering');
    setNewRole('Contributor');
    setNewEnterpriseRole('Task Team Member');
    setNewPermissions(defaultPermissionsForRole('Contributor', 'Task Team Member'));
    setUserFormError('');
    setUserFormSuccess(
      `Provisioned ${cleanName} (${newEnterpriseRole}) and prepared invite for ${cleanEmail}.`
    );
    setTimeout(() => setUserFormSuccess(''), 4000);
  };

  const handlePrepareInviteForExistingUser = (u: WorkspaceUser) => {
    const projectCodes = allProjects
      .filter((p) => {
        const override = lookupProjectMemberOverride(
          p.memberPermissions,
          u.email,
          u.id,
          u.uid
        );
        if (override) return override.enabled;
        return (p.memberEmails || []).includes(u.email.toLowerCase());
      })
      .map((p) => p.code);

    setInviteTarget({
      name: u.name,
      email: u.email,
      role: u.role,
      projectCodes,
    });
  };

  const workspaceUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://midp-workspace.app';

  const getPersonalInviteLink = (targetEmail: string) =>
    `${workspaceUrl}/?invite=${encodeURIComponent(targetEmail.trim().toLowerCase())}`;

  const buildInviteText = (target: NonNullable<typeof inviteTarget>) => {
    const projLine =
      target.projectCodes.length > 0
        ? `Assigned Projects: ${target.projectCodes.join(', ')}`
        : 'Workspace Access Granted';
    return [
      `Hi ${target.name},`,
      '',
      `You have been invited by ${activeUser.name} to collaborate in the Nicholas O'Dwyer Information Delivery Plan (MIDP/TIDP) workspace.`,
      '',
      `Role: ${target.role}`,
      projLine,
      `Sign-in Email: ${target.email}`,
      `Workspace Link: ${getPersonalInviteLink(target.email)}`,
      '',
      `Open the link above and sign in with ${target.email} to start editing in real time.`,
    ].join('\n');
  };

  const handleCopyInvite = async (mode: 'link' | 'message') => {
    if (!inviteTarget) return;
    const content =
      mode === 'link'
        ? getPersonalInviteLink(inviteTarget.email)
        : buildInviteText(inviteTarget);
    try {
      await navigator.clipboard.writeText(content);
      setCopiedType(mode);
      setTimeout(() => setCopiedType(null), 2200);
    } catch {
      // Fallback ignored if clipboard permission unavailable
    }
  };

  const adminCount = users.filter((u) => u.role === 'Administrator').length;

  // Allow Workspace Administrators OR Project Managers of the selected project
  if (!isAdmin && !canManageProject) {
    return (
      <div className="bg-white border border-[#d9e2ed] border-t-0 p-8 sm:p-12 min-h-[480px] shadow-sm rounded-b-[8px] flex flex-col items-center justify-center text-center">
        <div className="max-w-md w-full bg-[#fcfdfe] border border-[#d9e2ed] rounded-[13px] p-8 shadow-[0_10px_30px_rgba(20,37,61,0.06)]">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-[#fef2f2] border border-[#fecaca] flex items-center justify-center text-[28px] text-[#b73b42]">
            🔒
          </div>
          <div className="inline-block px-2.5 py-0.5 mb-2 rounded bg-[#14253d] text-white text-[10px] font-bold uppercase tracking-wider">
            Restricted Settings
          </div>
          <h2 className="text-[20px] font-bold text-[#14253d] mb-2 tracking-tight">
            Administrator or Project Manager Required
          </h2>
          <p className="text-[13px] text-[#6c7e90] leading-relaxed mb-2">
            Signed in as <strong>{activeUser.name}</strong> ({activeUser.role}).
          </p>
          <p className="text-[13px] text-[#6c7e90] leading-relaxed mb-6">
            Project configuration and access settings for <strong>{project.code}</strong> are
            restricted to Workspace Administrators and assigned Project Managers.
          </p>

          <button
            type="button"
            onClick={onBackToRegister}
            className="w-full bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] py-2.5 px-4 font-bold text-[13px] transition-colors cursor-pointer shadow-sm"
          >
            ← Return to MIDP Register
          </button>
        </div>
      </div>
    );
  }

  const projectEnabledMemberCount = users.filter((u) => {
    const override = lookupProjectMemberOverride(
      project.memberPermissions,
      u.email,
      u.id,
      u.uid
    );
    if (override) return override.enabled;
    return (project.memberEmails || []).includes(u.email.toLowerCase());
  }).length;

  return (
    <div className="bg-white border border-[#d9e2ed] p-5 sm:p-6 min-h-[540px] shadow-sm rounded-[8px]">
      {/* Settings Top Bar with Project Switcher & + New Project */}
      <div className="flex items-start lg:items-center justify-between pb-4 border-b border-[#edf2f7] mb-4 flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[20px] font-bold text-[#14253d] m-0">
              Workspace &amp; Project Settings
            </h2>
            <span className="bg-[#14253d] text-white font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded">
              {isAdmin ? 'Admin Access' : 'Project Manager Access'}
            </span>
          </div>
          <p className="text-[12px] text-[#6c7e90] mt-1 m-0">
            Configure project setup, per-project permissions, people &amp; invitations,
            ProjectWise, cloud server sync, and Cloudflare D1 &amp; R2 backups.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 bg-[#f5f8fc] border border-[#d2dfec] rounded-[6px] px-2.5 py-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5b6f84]">
              Project:
            </span>
            <select
              aria-label="Select project to configure"
              value={project.id}
              onChange={(e) => onSelectSettingsProject(e.target.value)}
              className="bg-transparent border-0 text-[12px] font-bold text-[#14253d] focus:outline-none cursor-pointer max-w-[230px]"
            >
              {allProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>

          {isAdmin && activeUser.permissions.canCreateProject && (
            <button
              type="button"
              onClick={onOpenNewProject}
              className="bg-[#2366a4] text-white border border-[#2366a4] hover:bg-[#194f82] rounded-[6px] px-3 py-2 font-bold text-[12px] transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>+ New Project</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToRegister}
            className="bg-white text-[#2366a4] border border-[#bdd7ee] hover:bg-[#edf6ff] rounded-[6px] px-3 py-2 font-bold text-[12px] transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <span>←</span>
            <span>Back to Register</span>
          </button>
        </div>
      </div>

      {/* Settings Sub-Navigation Tabs */}
      <div className="flex items-center gap-1 sm:gap-2 mb-6 border-b border-[#e4ecf5] overflow-x-auto">
        <button
          type="button"
          onClick={() => setSettingsSubTab('project')}
          className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
            settingsSubTab === 'project'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <SettingsIcon className="w-4 h-4" />
          <span>Project Setup ({project.code})</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsSubTab('permissions')}
          className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
            settingsSubTab === 'permissions'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <KeyRound className="w-4 h-4" />
          <span>Project Permissions</span>
          {isAdmin && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#eaf3fc] text-[#1c5580] border border-[#bdd7ee] font-bold">
              {projectEnabledMemberCount}/{users.length}
            </span>
          )}
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setSettingsSubTab('people')}
            className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
              settingsSubTab === 'people'
                ? 'border-b-[#2366a4] text-[#2366a4]'
                : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>People &amp; Invites</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#eaf3fc] text-[#1c5580] border border-[#bdd7ee] font-bold">
              {users.length}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSettingsSubTab('projectwise')}
          className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
            settingsSubTab === 'projectwise'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <Link2 className="w-4 h-4" />
          <span>CDE Integrations</span>
          {(cdeConfig?.status === 'connected' || project.projectWise?.status === 'connected') ? (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#eefaf4] text-[#197a54] border border-[#bde6cf] font-bold">
              Connected
            </span>
          ) : (cdeConfig?.enabled || project.projectWise?.enabled) ? (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#edf6ff] text-[#1c5580] border border-[#bdd7ee] font-bold">
              Configured
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setSettingsSubTab('cde_history')}
          className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
            settingsSubTab === 'cde_history'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Synchronisation History</span>
          {pwSyncHistory.length > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#eaf3fc] text-[#1c5580] border border-[#bdd7ee] font-bold">
              {pwSyncHistory.length}
            </span>
          )}
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setSettingsSubTab('server')}
            className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
              settingsSubTab === 'server'
                ? 'border-b-[#2366a4] text-[#2366a4]'
                : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
            }`}
          >
            <Server className="w-4 h-4" />
            <span>Server Settings</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSettingsSubTab('backup')}
          className={`px-3.5 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 whitespace-nowrap ${
            settingsSubTab === 'backup'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <HardDrive className="w-4 h-4" />
          <span>Cloud Backup</span>
          {localSnapshots.length > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#eaf3fc] text-[#1c5580] border border-[#bdd7ee] font-bold">
              {localSnapshots.length}
            </span>
          )}
        </button>
      </div>

      {/* SUB-TAB 1: PROJECT SETUP */}
      {settingsSubTab === 'project' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <h3 className="text-[15px] font-bold text-[#14253d] mb-1">
                Project Identification ({project.code})
              </h3>
              <p className="text-[12px] text-[#6c7e90] mb-4">
                Basic project identification used in the document container structure and reports.
              </p>

              <form onSubmit={handleSaveMeta} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Project Full Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Project Code (1st Container)
                    </label>
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      required
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] font-mono font-bold bg-white text-[#1e3a5f] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
                    />
                    <span className="text-[10px] text-[#8292a2]">
                      Updates document number containers across existing records.
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Information Standard
                    </label>
                    <select
                      value={standard}
                      onChange={(e) => setStandard(e.target.value)}
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    >
                      {INFORMATION_STANDARD_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                      {standard && !INFORMATION_STANDARD_OPTIONS.includes(standard) && (
                        <option value={standard}>{standard}</option>
                      )}
                    </select>
                    {isCorkDocklandsStandard(standard) ? (
                      <span className="text-[10px] text-[#1c5580] font-medium">
                        Cork Docklands ISO 19650 naming containers, Stage 00–06 / Series 000–900,
                        P1–P10 Purpose, S/A/B/C/D Acceptance &amp; integer revisions.
                      </span>
                    ) : isNationalAnnexStandard(standard) ? (
                      <span className="text-[10px] text-[#1c5580] font-medium">
                        ISO 19650-2:2018 National Annex: ZZ/XX Functional &amp; Spatial, 55 Form
                        codes, 20 Discipline codes (A–Z), Stage 00–12, S0–S5 / A1–A5 Status &amp;
                        P01.01/P01/C01 revisions.
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Appointing Party / Client
                    </label>
                    <input
                      type="text"
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Information Manager / Lead
                    </label>
                    <input
                      type="text"
                      value={infoManager}
                      onChange={(e) => setInfoManager(e.target.value)}
                      className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[12px] text-[#197a54] font-medium min-h-[20px]">
                    {savedFeedback ? '✓ Project settings updated successfully!' : ''}
                  </span>
                  <button
                    type="submit"
                    className="bg-[#2366a4] text-white hover:bg-[#194f82] rounded-[6px] px-4 py-2 text-[13px] font-bold cursor-pointer transition-colors shadow-sm"
                  >
                    Save Project Metadata
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-[15px] font-bold text-[#14253d] m-0">
                      Document Naming Standard &amp; Code Lists
                    </h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                        isCorkDocklandsStandard(project.standard || standard)
                          ? 'bg-[#eefaf4] text-[#197a54] border-[#bde6cf]'
                          : 'bg-[#edf6ff] text-[#1c5580] border-[#bdd7ee]'
                      }`}
                    >
                      {project.standard || standard}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
                    Manage the 9 approved naming containers for {project.code}.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {onApplyStandardCodeLists && isCorkDocklandsStandard(standard) && (
                    <button
                      type="button"
                      disabled={applyingStandardCodes}
                      onClick={() => void handleApplyActiveStandard(CORK_DOCKLANDS_STANDARD_NAME)}
                      className="bg-[#2366a4] hover:enabled:bg-[#194f82] disabled:opacity-60 text-white border border-[#2366a4] rounded-[6px] px-3 py-2 text-[12px] font-bold transition-colors cursor-pointer"
                    >
                      {applyingStandardCodes ? 'Applying...' : 'Apply Cork Docklands Code List'}
                    </button>
                  )}
                  {onApplyStandardCodeLists && isNationalAnnexStandard(standard) && (
                    <button
                      type="button"
                      disabled={applyingStandardCodes}
                      onClick={() => void handleApplyActiveStandard(NATIONAL_ANNEX_STANDARD_NAME)}
                      className="bg-[#2366a4] hover:enabled:bg-[#194f82] disabled:opacity-60 text-white border border-[#2366a4] rounded-[6px] px-3 py-2 text-[12px] font-bold transition-colors cursor-pointer"
                    >
                      {applyingStandardCodes ? 'Applying...' : 'Apply National Annex Code List'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenManageCodes(project.id)}
                    className="bg-[#edf6ff] border border-[#b5d5ef] text-[#205a87] hover:bg-[#dceefa] rounded-[6px] px-3.5 py-2 text-[12px] font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <span>⚙</span> Manage Dropdown Code Lists
                  </button>
                </div>
              </div>

              {appliedStandardFeedback && (
                <div className="mt-2 px-3 py-2 rounded-[6px] bg-[#eefaf4] border border-[#bde6cf] text-[#197a54] text-[12px] font-semibold">
                  ✓ {appliedStandardFeedback}
                </div>
              )}

              <div className="bg-white border border-[#dce6f2] rounded-[7px] p-3 text-[12px] mt-3 space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[#334a64]">
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      1. Project
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.project?.length
                        ? project.codeLists.project.join(', ')
                        : project.code}
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      2. Phase
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.phase?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      3. Element/System
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.element?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      4. Spatial
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.spatial?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      5. Level
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.level?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      6. Info Type
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.informationType?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      7. Originator
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.originator?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      8. Role
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {project.codeLists?.projectRole?.length || 0} codes
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">
                      9. Number
                    </span>
                    <span className="font-mono font-bold text-[#14253d]">
                      {isCorkDocklandsStandard(standard)
                        ? 'Manual entry (Stage 00–06 + Series)'
                        : isNationalAnnexStandard(standard)
                        ? 'Manual entry (Stage 00–12)'
                        : 'Manual entry'}
                    </span>
                  </div>
                </div>

                {(isCorkDocklandsStandard(standard) ||
                  isCorkDocklandsStandard(project.standard)) && (
                  <details className="mt-2 bg-[#f8fbff] border border-[#dce6f2] rounded-[6px] p-3">
                    <summary className="cursor-pointer font-bold text-[#14253d] text-[12px] select-none">
                      Cork Docklands Standard Code &amp; Numbering Specification (CDRSOS / DARI)
                    </summary>
                    <div className="mt-3 space-y-3 text-[11px] text-[#334a64]">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5">
                          <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1.5">
                            Numbering — Stage Codes (00–06)
                          </div>
                          <ul className="space-y-0.5 m-0 pl-0 list-none">
                            {CORK_DOCKLANDS_SPEC.numberingStages.map((s) => (
                              <li key={s.code}>
                                <span className="font-mono font-bold text-[#1c5580]">{s.code}</span>{' '}
                                — {s.description}
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5">
                          <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1.5">
                            Numbering — Series Grouping (000–900)
                          </div>
                          <ul className="space-y-0.5 m-0 pl-0 list-none">
                            {CORK_DOCKLANDS_SPEC.numberingSeries.map((s) => (
                              <li key={s.code}>
                                <span className="font-mono font-bold text-[#1c5580]">{s.code}</span>{' '}
                                — {s.description}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5">
                          <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1.5">
                            Standard Purpose Codes (P1–P10)
                          </div>
                          <ul className="space-y-0.5 m-0 pl-0 list-none">
                            {CORK_DOCKLANDS_SPEC.purposeCodes.map((p) => (
                              <li key={p.code} title={p.explanation}>
                                <span className="font-mono font-bold text-[#1c5580]">{p.code}</span>{' '}
                                — {p.description}
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5 space-y-2">
                          <div>
                            <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1.5">
                              Standard Acceptance Codes (S, A, B, C, D)
                            </div>
                            <ul className="space-y-0.5 m-0 pl-0 list-none">
                              {CORK_DOCKLANDS_SPEC.acceptanceCodes.map((a) => (
                                <li key={a.code} title={a.explanation}>
                                  <span className="font-mono font-bold text-[#1c5580]">
                                    {a.code}
                                  </span>{' '}
                                  — {a.description}
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="pt-2 border-t border-[#edf2f7]">
                            <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1">
                              Standard Revision Code Rules (0–13)
                            </div>
                            <p className="m-0 text-[#475e77] leading-relaxed">
                              {CORK_DOCKLANDS_SPEC.revisionNotes}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </details>
                )}

                {isNationalAnnexStandard(standard) && (
                  <details className="mt-2 bg-[#f8fbff] border border-[#dce6f2] rounded-[6px] p-3">
                    <summary className="cursor-pointer font-bold text-[#14253d] text-[12px] select-none">
                      ISO 19650-2:2018 (National Annex) Standard Codes &amp; Status Specification
                    </summary>
                    <div className="mt-3 space-y-3 text-[11px] text-[#334a64]">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5 space-y-2">
                          <div>
                            <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1">
                              Functional &amp; Spatial Breakdown
                            </div>
                            <ul className="space-y-0.5 m-0 pl-0 list-none">
                              <li>
                                <span className="font-mono font-bold text-[#1c5580]">ZZ</span> — all
                                volumes/systems &amp; multiple spatial zones
                              </li>
                              <li>
                                <span className="font-mono font-bold text-[#1c5580]">XX</span> — no
                                volume/system or spatial zone applicable
                              </li>
                            </ul>
                          </div>
                          <div className="pt-2 border-t border-[#edf2f7]">
                            <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1">
                              Numbering — Stage Codes (00–12)
                            </div>
                            <ul className="grid grid-cols-2 gap-x-2 gap-y-0.5 m-0 pl-0 list-none">
                              {NATIONAL_ANNEX_SPEC.numberingStages.map((s) => (
                                <li key={s.code}>
                                  <span className="font-mono font-bold text-[#1c5580]">
                                    {s.code}
                                  </span>{' '}
                                  — {s.description}
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5">
                          <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1">
                            Standard Discipline Codes (A–Z)
                          </div>
                          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-2 gap-y-0.5 m-0 pl-0 list-none">
                            {NATIONAL_ANNEX_SPEC.containers.discipline.map((d) => (
                              <li key={d.code}>
                                <span className="font-mono font-bold text-[#1c5580]">{d.code}</span>{' '}
                                — {d.description}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5">
                          <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1.5">
                            Standard Status Codes (Work in Progress &amp; Shared)
                          </div>
                          <ul className="space-y-1 m-0 pl-0 list-none">
                            {NATIONAL_ANNEX_SPEC.statusCodes
                              .filter((s) => s.group !== 'Contract')
                              .map((s) => (
                                <li key={s.code}>
                                  <span className="font-mono font-bold text-[#1c5580]">
                                    {s.code}
                                  </span>{' '}
                                  <span className="text-[#6c7e90]">({s.group})</span> —{' '}
                                  {s.description}
                                </li>
                              ))}
                          </ul>
                        </div>

                        <div className="bg-white border border-[#e4ecf5] rounded p-2.5 space-y-2">
                          <div>
                            <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1">
                              Contract Status Codes (A1–A5)
                            </div>
                            <p className="m-0 mb-1.5 text-[10px] text-[#9b2c2c] font-medium">
                              {NATIONAL_ANNEX_SPEC.contractNote}
                            </p>
                            <ul className="space-y-0.5 m-0 pl-0 list-none">
                              {NATIONAL_ANNEX_SPEC.statusCodes
                                .filter((s) => s.group === 'Contract')
                                .map((s) => (
                                  <li key={s.code}>
                                    <span className="font-mono font-bold text-[#1c5580]">
                                      {s.code}
                                    </span>{' '}
                                    — {s.description}
                                  </li>
                                ))}
                            </ul>
                          </div>
                          <div className="pt-2 border-t border-[#edf2f7]">
                            <div className="font-bold text-[#14253d] uppercase text-[10px] mb-1">
                              Revision Code Rules (P01.01, P01, C01)
                            </div>
                            <p className="m-0 text-[#475e77] leading-relaxed">
                              {NATIONAL_ANNEX_SPEC.revisionNotes}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </details>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <h3 className="text-[15px] font-bold text-[#14253d] mb-1">
                Cloud Worksharing &amp; Backup
              </h3>
              <p className="text-[12px] text-[#6c7e90] mb-4">
                Real-time workspace server status for {project.code}.
              </p>

              <div className="space-y-3 text-[12px]">
                <div className="flex justify-between py-1 border-b border-[#edf2f7]">
                  <span className="text-[#6c7e90]">Active Deliverables:</span>
                  <span className="font-bold text-[#14253d]">{project.rows.length} records</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#edf2f7]">
                  <span className="text-[#6c7e90]">Project Team Access:</span>
                  <span className="font-bold text-[#14253d]">
                    {projectEnabledMemberCount} members
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#edf2f7]">
                  <span className="text-[#6c7e90]">ProjectWise Status:</span>
                  <span className="font-semibold text-[#2b4c6e]">
                    {project.projectWise?.enabled ? 'Configured' : 'Not connected'}
                  </span>
                </div>

                <div className="pt-2 space-y-2">
                  <button
                    type="button"
                    onClick={() => exportToCSV(project)}
                    className="w-full bg-white border border-[#c5d3e1] hover:bg-[#ecf5ff] text-[#14253d] rounded-[6px] py-2 text-[12px] font-bold transition-colors cursor-pointer"
                  >
                    Export {project.code} CSV Backup
                  </button>
                  {onClearDeliverables && (isAdmin || canManageProject) && (
                    <button
                      type="button"
                      onClick={() => onClearDeliverables(project)}
                      className="w-full bg-white border border-[#f0c2c5] hover:bg-[#ffeeee] text-[#a53e46] rounded-[6px] py-2 text-[12px] font-bold transition-colors cursor-pointer"
                    >
                      Clear {project.code} Deliverables
                    </button>
                  )}
                  {onDeleteProject && isAdmin && (
                    <button
                      type="button"
                      onClick={() => onDeleteProject(project)}
                      className="w-full bg-[#fdf2f2] border border-[#f5c2c5] hover:bg-[#fee2e2] text-[#a53e46] rounded-[6px] py-2 text-[12px] font-bold transition-colors cursor-pointer"
                    >
                      Delete Project {project.code}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: PER-PROJECT PERMISSIONS */}
      {settingsSubTab === 'permissions' && (
        <div className="space-y-5">
          <div className="bg-[#f7fafe] border border-[#d2e3f4] rounded-[9px] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[15px] font-bold text-[#14253d] m-0">
                  Access &amp; Permissions for {project.code}
                </h3>
                <span className="text-[11px] font-semibold text-[#475e77]">
                  — {project.name}
                </span>
              </div>
              <p className="text-[12px] text-[#6c7e90] m-0 mt-0.5">
                Control which workspace members can open this project and customize their role and
                deliverable permissions specifically for <strong>{project.code}</strong>.
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setSettingsSubTab('people')}
                className="bg-white border border-[#b5d5ef] hover:bg-[#edf6ff] text-[#205a87] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add / Invite New Person</span>
              </button>
            )}
          </div>

          <div className="space-y-3">
            {users.map((u) => {
              const override = lookupProjectMemberOverride(
                project.memberPermissions,
                u.email,
                u.id,
                u.uid
              );
              const isWorkspaceAdmin = u.role === 'Administrator';
              const isEnabled = override
                ? override.enabled
                : (project.memberEmails || []).includes(u.email.toLowerCase()) ||
                  isWorkspaceAdmin;
              const effectiveRole: UserRole = override ? override.role : u.role;
              const effectivePerms: UserPermissions = override
                ? override.permissions
                : u.permissions;
              const isSelf = u.id === activeUser.id;
              const lockProjectRemoval = isSelf || isWorkspaceAdmin;
              const lockRoleEdit = !isEnabled || isWorkspaceAdmin || (!isAdmin && effectiveRole === 'Administrator');

              const commitAccess = (next: ProjectMemberAccess) => {
                onUpdateProjectMemberAccess(project, u, next);
              };

              return (
                <div
                  key={u.id}
                  className={`border rounded-[9px] p-4 transition-colors ${
                    isEnabled
                      ? 'bg-white border-[#dce6f2]'
                      : 'bg-[#f8fafc] border-[#e2e8f0] opacity-80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#edf2f7]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#14253d] text-white text-[12px] font-bold flex items-center justify-center shrink-0">
                        {getInitials(u.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[14px] text-[#14253d]">{u.name}</span>
                          {override && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#fff8e7] text-[#855400] border border-[#f2dca6]">
                              Custom Project Rule
                            </span>
                          )}
                          {!u.uid && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#f1f5fa] text-[#6c7e90] border border-[#dce6f2]">
                              Invited (Pending Sign-In)
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] text-[#6c7e90] font-mono text-[11px]">
                          {u.email} {u.team ? `· ${u.team}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                      <label
                        title={
                          lockProjectRemoval
                            ? 'Workspace Administrators always retain access to workspace projects'
                            : `Grant or revoke ${u.name}'s access to ${project.code}`
                        }
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[6px] border text-[12px] font-bold select-none ${
                          isEnabled
                            ? 'bg-[#eefaf4] text-[#197a54] border-[#bde6cf]'
                            : 'bg-white text-[#6c7e90] border-[#cbd6e4]'
                        } ${lockProjectRemoval ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          disabled={lockProjectRemoval}
                          onChange={() =>
                            commitAccess({
                              enabled: !isEnabled,
                              role: effectiveRole,
                              permissions: effectivePerms,
                            })
                          }
                          className="accent-[#197a54] cursor-pointer"
                        />
                        <span>{isEnabled ? `Access Enabled` : `No Access`}</span>
                      </label>

                      <select
                        value={effectiveRole}
                        disabled={lockRoleEdit}
                        title={
                          isWorkspaceAdmin
                            ? 'Workspace Administrators retain Administrator permissions'
                            : `Set ${u.name}'s role inside ${project.code}`
                        }
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          if (!isAdmin && nextRole === 'Administrator') return;
                          commitAccess({
                            enabled: isEnabled,
                            role: nextRole,
                            permissions: defaultPermissionsForRole(nextRole),
                          });
                        }}
                        className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[12px] font-bold bg-white text-[#14253d] disabled:opacity-55 cursor-pointer"
                      >
                        {isAdmin && <option value="Administrator">Project Admin</option>}
                        <option value="Project Manager">Project Manager</option>
                        <option value="Contributor">Contributor</option>
                        <option value="Viewer">Viewer</option>
                      </select>

                      {override && !isWorkspaceAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            commitAccess({
                              enabled: true,
                              role: u.role === 'Administrator' ? 'Project Manager' : u.role,
                              permissions: defaultPermissionsForRole(
                                u.role === 'Administrator' ? 'Project Manager' : u.role
                              ),
                            })
                          }
                          className="h-[32px] px-2.5 bg-white hover:bg-[#f1f5fa] text-[#475e77] border border-[#cbd6e4] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                          title="Reset project permissions to workspace default"
                        >
                          <RotateCcw className="w-3 h-3" /> Default
                        </button>
                      )}
                    </div>
                  </div>

                  {isEnabled && (
                    <div className="pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {PERMISSION_LABELS.map((perm) => {
                        const lockedAdminOnly =
                          perm.adminOnly && effectiveRole !== 'Administrator';
                        const lockedSelf =
                          perm.key === 'canManageSettings' &&
                          isSelf &&
                          effectiveRole === 'Administrator';
                        const disabled = lockedAdminOnly || lockedSelf;
                        const checked = effectivePerms[perm.key];

                        return (
                          <label
                            key={perm.key}
                            className={`flex items-center gap-2 p-2 rounded-[6px] border text-[12px] transition-colors select-none ${
                              checked
                                ? 'bg-[#f4f9ff] border-[#c5ddf5] text-[#14253d]'
                                : 'bg-[#f9fbfd] border-[#e6edf5] text-[#6c7e90]'
                            } ${
                              disabled
                                ? 'opacity-60 cursor-not-allowed'
                                : 'cursor-pointer hover:border-[#9ec4ea]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() =>
                                commitAccess({
                                  enabled: isEnabled,
                                  role: effectiveRole,
                                  permissions: {
                                    ...effectivePerms,
                                    [perm.key]: !checked,
                                  },
                                })
                              }
                              className="accent-[#2366a4] cursor-pointer shrink-0"
                            />
                            <span className="font-semibold truncate flex items-center gap-1">
                              {perm.label}
                              {lockedAdminOnly && (
                                <Lock className="w-3 h-3 text-[#8e9aa8] shrink-0" />
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: PEOPLE & INVITES */}
      {settingsSubTab === 'people' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left Column: Add & Invite Person Form */}
          <div className="xl:col-span-1 space-y-4">
            <div className="bg-[#fbfcfe] border border-[#d3e2f2] rounded-[9px] p-5 shadow-[0_1px_3px_rgba(20,37,61,0.04)]">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-7 h-7 rounded-[6px] bg-[#eaf3fc] border border-[#bdd7ee] text-[#2366a4] flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <h3 className="text-[15px] font-bold text-[#14253d] m-0">
                  Add &amp; Invite Person
                </h3>
              </div>
              <p className="text-[12px] text-[#6c7e90] mb-4">
                Authorize a colleague&apos;s workspace email, assign their initial projects, and
                send them a workspace invitation.
              </p>

              {userFormError && (
                <div className="mb-3 p-2.5 bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] rounded-[6px] text-[12px] font-semibold">
                  ⚠ {userFormError}
                </div>
              )}

              {userFormSuccess && (
                <div className="mb-3 p-2.5 bg-[#eefaf4] border border-[#bde6cf] text-[#197a54] rounded-[6px] text-[12px] font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{userFormSuccess}</span>
                </div>
              )}

              <form onSubmit={handleCreateUser} className="space-y-3.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setUserFormError('');
                    }}
                    placeholder="e.g. Emma Walsh"
                    required
                    className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                    Workspace Email Address
                  </label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => {
                      setNewEmail(e.target.value);
                      setUserFormError('');
                    }}
                    placeholder="e.g. e.walsh@nod-delivery.com"
                    required
                    className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-3 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Task Team
                    </label>
                    <input
                      type="text"
                      value={newTeam}
                      onChange={(e) => setNewTeam(e.target.value)}
                      placeholder="e.g. Civil"
                      className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Role Preset
                    </label>
                    <select
                      value={newRole}
                      onChange={(e) => handleNewRoleChange(e.target.value as UserRole)}
                      className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2 text-[13px] bg-white text-[#14253d] font-semibold focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                    >
                      <option value="Administrator">Administrator</option>
                      <option value="Project Manager">Project Manager</option>
                      <option value="Contributor">Contributor</option>
                      <option value="Viewer">Viewer</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                    Enterprise RBAC Role
                  </label>
                  <select
                    value={newEnterpriseRole}
                    onChange={(e) =>
                      handleNewEnterpriseRoleChange(e.target.value as EnterpriseRole)
                    }
                    className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2 text-[13px] bg-white text-[#14253d] font-semibold focus:outline-none focus:ring-1 focus:ring-[#237dca]"
                  >
                    {ENTERPRISE_ROLES.map((er) => (
                      <option key={er.label} value={er.label}>
                        {er.label} ({er.legacyRole})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Assign Initial Projects */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
                      Assign to Projects
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAssignedProjectIds(
                          assignedProjectIds.length === allProjects.length
                            ? []
                            : allProjects.map((p) => p.id)
                        )
                      }
                      className="text-[11px] font-bold text-[#2366a4] bg-transparent border-0 cursor-pointer p-0"
                    >
                      {assignedProjectIds.length === allProjects.length
                        ? 'Clear all'
                        : 'Select all'}
                    </button>
                  </div>
                  <div className="bg-white border border-[#dce6f2] rounded-[7px] p-2 max-h-[120px] overflow-y-auto space-y-1">
                    {allProjects.map((p) => (
                      <label
                        key={p.id}
                        className="flex items-center gap-2 text-[12px] p-1 rounded hover:bg-[#f5faff] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={assignedProjectIds.includes(p.id)}
                          onChange={() => handleToggleAssignedProject(p.id)}
                          className="accent-[#2366a4] cursor-pointer"
                        />
                        <span className="font-mono font-bold text-[#1e3a5f] text-[11px]">
                          {p.code}
                        </span>
                        <span className="text-[#475e77] truncate">{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Default Permissions */}
                <div className="pt-1">
                  <div className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px] mb-1.5">
                    Workspace Default Permissions
                  </div>
                  <div className="bg-white border border-[#dce6f2] rounded-[7px] p-2.5 space-y-1.5">
                    {PERMISSION_LABELS.map((perm) => {
                      const lockedAdminOnly = perm.adminOnly && newRole !== 'Administrator';
                      const checked = newPermissions[perm.key];
                      return (
                        <label
                          key={perm.key}
                          className={`flex items-start gap-2.5 text-[12px] p-1 rounded transition-colors ${
                            lockedAdminOnly
                              ? 'opacity-55 cursor-not-allowed'
                              : 'cursor-pointer hover:bg-[#f5faff]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={lockedAdminOnly}
                            onChange={() => handleToggleNewPerm(perm.key)}
                            className="mt-0.5 accent-[#2366a4] cursor-pointer"
                          />
                          <div className="leading-tight">
                            <div className="font-semibold text-[#14253d] flex items-center gap-1">
                              <span>{perm.label}</span>
                              {lockedAdminOnly && <Lock className="w-3 h-3 text-[#8e9aa8]" />}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={addingUser}
                  className="w-full bg-[#2366a4] text-white border border-[#2366a4] hover:bg-[#194f82] disabled:opacity-60 disabled:cursor-not-allowed rounded-[6px] py-2.5 px-3 font-bold text-[13px] transition-colors cursor-pointer shadow-sm flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{addingUser ? 'Adding & Preparing Invite...' : 'Add & Prepare Invite'}</span>
                </button>
              </form>
            </div>
          </div>

          {/* Right 2 Columns: Invite Launcher + People Directory */}
          <div className="xl:col-span-2 space-y-4">
            {inviteTarget && (
              <div className="bg-[#f4f9ff] border border-[#b5d5ef] rounded-[9px] p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#2366a4]">
                      Ready to Send Invitation
                    </div>
                    <h4 className="text-[15px] font-bold text-[#14253d] m-0">
                      Invite {inviteTarget.name} ({inviteTarget.email})
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInviteTarget(null)}
                    className="text-[#6c7e90] hover:text-[#14253d] bg-transparent border-0 text-[14px] font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <p className="text-[12px] text-[#334a64] mb-3 leading-relaxed">
                  Their account is now authorized in the workspace server. Send them the
                  invitation email or share the workspace sign-in link directly:
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`mailto:${encodeURIComponent(
                      inviteTarget.email
                    )}?subject=${encodeURIComponent(
                      "Invitation: Nicholas O'Dwyer MIDP/TIDP Cloud Workspace"
                    )}&body=${encodeURIComponent(buildInviteText(inviteTarget))}`}
                    className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-3.5 py-2 text-[12px] font-bold inline-flex items-center gap-1.5 no-underline transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Send Invite Email</span>
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>

                  <button
                    type="button"
                    onClick={() => handleCopyInvite('message')}
                    className="bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {copiedType === 'message' ? (
                      <Check className="w-3.5 h-3.5 text-[#197a54]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#2366a4]" />
                    )}
                    <span>
                      {copiedType === 'message' ? 'Invite Copied!' : 'Copy Invite Message'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyInvite('link')}
                    className="bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {copiedType === 'link' ? (
                      <Check className="w-3.5 h-3.5 text-[#197a54]" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5 text-[#2366a4]" />
                    )}
                    <span>{copiedType === 'link' ? 'Link Copied!' : 'Copy App URL'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
                <div>
                  <h3 className="text-[15px] font-bold text-[#14253d] m-0 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#2366a4]" />
                    <span>Users &amp; Assigned Projects</span>
                  </h3>
                  <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
                    Overview of all workspace users, their assigned projects, and default
                    permissions. Toggle project access directly below or use{' '}
                    <strong>Project Permissions</strong> for project-specific role overrides.
                  </p>
                </div>

                <span className="text-[11px] font-bold bg-white border border-[#d9e2ed] px-2.5 py-1 rounded text-[#344a64]">
                  {users.length} total · {adminCount} admin{adminCount !== 1 ? 's' : ''} ·{' '}
                  {allProjects.length} project{allProjects.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Users & Assigned Projects Summary Table */}
              <div className="mb-5 bg-white border border-[#dce6f2] rounded-[8px] overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="bg-[#f4f7fb] text-[#344a64] font-bold border-b border-[#dce6f2]">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">User</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Role</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Team</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        Assigned Projects ({allProjects.length})
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf2f7]">
                    {users.map((u) => {
                      const assigned = allProjects.filter((p) => {
                        if (u.role === 'Administrator') return true;
                        const override = lookupProjectMemberOverride(
                          p.memberPermissions,
                          u.email,
                          u.id,
                          u.uid
                        );
                        if (override) return override.enabled;
                        if (!p.memberEmails || p.memberEmails.length === 0) return true;
                        return p.memberEmails.includes(u.email.toLowerCase());
                      });

                      return (
                        <tr key={`summary-${u.id}`} className="hover:bg-[#f8fbff]">
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-bold text-[#14253d]">{u.name}</div>
                            <div className="font-mono text-[11px] text-[#6c7e90]">
                              {u.email}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            <span
                              className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-[4px] border ${
                                u.role === 'Administrator'
                                  ? 'bg-[#14253d] text-white border-[#14253d]'
                                  : u.role === 'Project Manager'
                                  ? 'bg-[#eefaf4] text-[#197a54] border-[#bde6cf]'
                                  : u.role === 'Contributor'
                                  ? 'bg-[#edf6ff] text-[#1c5580] border-[#bdd7ee]'
                                  : 'bg-[#f8fafc] text-[#475e77] border-[#dce6f2]'
                              }`}
                            >
                              {u.role}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 align-top text-[#475e77] whitespace-nowrap">
                            {u.team || '—'}
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            {assigned.length === 0 ? (
                              <span className="text-[11px] text-[#a53e46] font-medium">
                                No projects assigned
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {assigned.map((proj) => (
                                  <span
                                    key={`${u.id}-${proj.id}`}
                                    title={proj.name}
                                    className="inline-flex items-center gap-1 text-[11px] font-mono font-bold px-2 py-0.5 rounded-[4px] bg-[#edf6ff] text-[#1e3a5f] border border-[#c5ddf5]"
                                  >
                                    {proj.code}
                                  </span>
                                ))}
                                <span className="text-[11px] text-[#6c7e90] font-medium ml-1">
                                  ({assigned.length}/{allProjects.length})
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3">
                {users.map((u) => {
                  const isCurrentActive = u.id === activeUser.id;
                  const isWorkspaceAdmin = isWorkspaceAdminRole(u.role, u.enterpriseRole);
                  const isLastAdmin = isWorkspaceAdmin && adminCount <= 1;
                  const roleDefaults = defaultPermissionsForRole(u.role, u.enterpriseRole);
                  const hasCustomPerms = PERMISSION_LABELS.some(
                    (p) => u.permissions[p.key] !== roleDefaults[p.key]
                  );
                  const assignedProjectsCount = allProjects.filter((p) => {
                    if (isWorkspaceAdmin) return true;
                    const override = lookupProjectMemberOverride(
                      p.memberPermissions,
                      u.email,
                      u.id,
                      u.uid
                    );
                    if (override) return override.enabled;
                    if (!p.memberEmails || p.memberEmails.length === 0) return true;
                    return p.memberEmails.includes(u.email.toLowerCase());
                  }).length;

                  return (
                    <div
                      key={u.id}
                      className={`bg-white border rounded-[8px] p-4 transition-colors ${
                        isCurrentActive
                          ? 'border-[#237dca] ring-1 ring-[#237dca]/20 bg-[#fcfdff]'
                          : 'border-[#dce6f2] hover:border-[#b5d5ef]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#edf2f7]">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-[#14253d] text-white text-[12px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(u.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-[14px] text-[#14253d]">
                                {u.name}
                              </span>
                              {isCurrentActive && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#eefaf4] text-[#197a54] border border-[#bde6cf]">
                                  You (Signed In)
                                </span>
                              )}
                              {!isCurrentActive && (
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    u.uid
                                      ? 'bg-[#edf6ff] text-[#2366a4] border-[#bdd7ee]'
                                      : 'bg-[#fff8e7] text-[#855400] border-[#f2dca6]'
                                  }`}
                                >
                                  {u.uid ? 'Active Member' : 'Pending Sign-In'}
                                </span>
                              )}
                              {hasCustomPerms && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#fff8e7] text-[#855400] border border-[#f2dca6]">
                                  Custom Permissions
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-[#6c7e90] flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[11px]">{u.email}</span>
                              {u.team && (
                                <>
                                  <span>·</span>
                                  <span>{u.team}</span>
                                </>
                              )}
                              <span>·</span>
                              <span className="font-semibold text-[#344a64]">
                                {assignedProjectsCount}/{allProjects.length} projects
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {!isCurrentActive && (
                            <button
                              type="button"
                              onClick={() => handlePrepareInviteForExistingUser(u)}
                              className="h-[32px] px-2.5 bg-[#edf6ff] hover:bg-[#dceefa] text-[#2366a4] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title={`Prepare or resend workspace invitation to ${u.email}`}
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>{u.uid ? 'Share Link' : 'Send Invite'}</span>
                            </button>
                          )}

                          <select
                            value={u.role}
                            disabled={isLastAdmin}
                            title={
                              isLastAdmin
                                ? 'Cannot demote the only remaining Administrator'
                                : 'Change workspace role preset'
                            }
                            onChange={(e) => {
                              const nextLegacy = e.target.value as UserRole;
                              onUpdateUserRole(
                                u.id,
                                nextLegacy,
                                legacyToDefaultEnterpriseRole(nextLegacy)
                              );
                            }}
                            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[12px] font-bold bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca] disabled:opacity-65 cursor-pointer"
                          >
                            <option value="Administrator">Administrator</option>
                            <option value="Project Manager">Project Manager</option>
                            <option value="Contributor">Contributor</option>
                            <option value="Viewer">Viewer</option>
                          </select>

                          {hasCustomPerms && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateUserPermissions(
                                  u.id,
                                  defaultPermissionsForRole(u.role, u.enterpriseRole)
                                )
                              }
                              className="h-[32px] px-2.5 bg-white hover:bg-[#f1f5fa] text-[#475e77] border border-[#cbd6e4] rounded-[5px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title="Reset permissions to role defaults"
                            >
                              <RotateCcw className="w-3 h-3" /> Reset
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onRemoveUser(u.id)}
                            disabled={isCurrentActive || isLastAdmin}
                            title={
                              isCurrentActive
                                ? 'Cannot remove the currently active user'
                                : isLastAdmin
                                ? 'At least one Administrator must remain'
                                : `Remove ${u.name}`
                            }
                            className="h-[32px] px-2.5 bg-white hover:enabled:bg-[#ffeeee] text-[#a53e46] border border-[#f0c2c5] rounded-[5px] text-[11px] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>
                      </div>

                      <div className="pt-3 space-y-3">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90]">
                              Assigned Projects ({assignedProjectsCount} of {allProjects.length})
                            </span>
                            {isWorkspaceAdmin && (
                              <span className="text-[10px] text-[#6c7e90] font-medium">
                                Administrators retain access to all projects
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {allProjects.map((proj) => {
                              const override = lookupProjectMemberOverride(
                                proj.memberPermissions,
                                u.email,
                                u.id,
                                u.uid
                              );
                              const isAssigned = isWorkspaceAdmin
                                ? true
                                : override
                                ? override.enabled
                                : !proj.memberEmails ||
                                  proj.memberEmails.length === 0 ||
                                  proj.memberEmails.includes(u.email.toLowerCase());
                              const locked = isWorkspaceAdmin || isCurrentActive;

                              return (
                                <label
                                  key={`${u.id}-proj-${proj.id}`}
                                  className={`flex items-center justify-between gap-2 p-2 rounded-[6px] border text-[12px] transition-colors select-none ${
                                    isAssigned
                                      ? 'bg-[#eefaf4] border-[#bde6cf] text-[#14253d]'
                                      : 'bg-[#f9fbfd] border-[#e6edf5] text-[#6c7e90]'
                                  } ${
                                    locked
                                      ? 'opacity-80 cursor-not-allowed'
                                      : 'cursor-pointer hover:border-[#7fc39f]'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={isAssigned}
                                      disabled={locked}
                                      onChange={() =>
                                        onUpdateProjectMemberAccess(proj, u, {
                                          enabled: !isAssigned,
                                          role: override?.role || u.role,
                                          permissions:
                                            override?.permissions || u.permissions,
                                        })
                                      }
                                      className="accent-[#197a54] cursor-pointer shrink-0"
                                    />
                                    <span className="font-mono font-bold text-[#1e3a5f] text-[11px] shrink-0">
                                      {proj.code}
                                    </span>
                                    <span className="truncate">{proj.name}</span>
                                  </span>
                                  {locked && (
                                    <Lock className="w-3 h-3 text-[#8e9aa8] shrink-0" />
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90] mb-2">
                            Workspace Default Permissions
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {PERMISSION_LABELS.map((perm) => {
                              const lockedAdminOnly =
                                perm.adminOnly && u.role !== 'Administrator';
                              const lockedSelfSettings =
                                perm.key === 'canManageSettings' &&
                                isCurrentActive &&
                                u.role === 'Administrator';
                              const disabled = lockedAdminOnly || lockedSelfSettings;
                              const checked = u.permissions[perm.key];

                              return (
                                <label
                                  key={perm.key}
                                  className={`flex items-center gap-2 p-2 rounded-[6px] border text-[12px] transition-colors select-none ${
                                    checked
                                      ? 'bg-[#f4f9ff] border-[#c5ddf5] text-[#14253d]'
                                      : 'bg-[#f9fbfd] border-[#e6edf5] text-[#6c7e90]'
                                  } ${
                                    disabled
                                      ? 'opacity-60 cursor-not-allowed'
                                      : 'cursor-pointer hover:border-[#9ec4ea]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled}
                                    onChange={() =>
                                      onUpdateUserPermissions(u.id, {
                                        ...u.permissions,
                                        [perm.key]: !checked,
                                      })
                                    }
                                    className="accent-[#2366a4] cursor-pointer shrink-0"
                                  />
                                  <span className="font-semibold truncate flex items-center gap-1">
                                    {perm.label}
                                    {lockedAdminOnly && (
                                      <Lock className="w-3 h-3 text-[#8e9aa8] shrink-0" />
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: CDE INTEGRATIONS (PROJECTWISE WSG) */}
      {settingsSubTab === 'projectwise' && (
        <CdeIntegrationsSettings
          project={project}
          cdeConfig={cdeConfig}
          pwEnvironments={pwEnvironments}
          pwAttributeMappings={pwAttributeMappings}
          pwFolders={pwFolders}
          actorUid={actorUid || activeUser.uid || activeUser.id}
          actorEmail={activeUser.email}
          userRole={activeUser.role}
          canManage={isAdmin || canManageProject}
          onNotify={(msg, tone) => {
            if (onNotify) onNotify(msg, tone);
          }}
        />
      )}

      {/* SUB-TAB 4b: SYNCHRONISATION HISTORY & CDE AUDIT TRAIL */}
      {settingsSubTab === 'cde_history' && (
        <div className="border-t border-[#d9e2ed] rounded-[8px] overflow-hidden">
          <CdeSyncHistoryView
            project={project}
            cdeConfig={cdeConfig}
            syncHistory={pwSyncHistory}
            auditLogs={pwAuditLogs}
            schedulerStatus={schedulerStatus}
            canManage={isAdmin || canManageProject}
            onRefreshScheduler={onRefreshScheduler || (() => undefined)}
            onFlushScheduled={onFlushScheduled || (() => undefined)}
          />
        </div>
      )}

      {/* SUB-TAB 5: SERVER SETTINGS (Admin Only) */}
      {isAdmin && settingsSubTab === 'server' && (
        <ServerSettingsPanel
          serverSettings={serverSettings}
          allProjects={allProjects}
          users={users}
          activeEnvironment={activeEnvironment}
          onSwitchEnvironment={onSwitchEnvironment}
          onSeedTestingDemo={onSeedTestingDemo}
          onResetTestingDemo={onResetTestingDemo}
          onSaveServerSettings={onSaveServerSettings}
        />
      )}

      {/* SUB-TAB 6: CLOUD BACKUP SETTINGS */}
      {settingsSubTab === 'backup' && (
        <LocalBackupSettingsPanel
          project={project}
          allProjects={allProjects}
          backupSettings={backupSettings}
          snapshots={localSnapshots}
          onSaveBackupSettings={onSaveBackupSettings}
          onCreateSnapshot={onCreateLocalSnapshot}
          onDeleteSnapshot={onDeleteLocalSnapshot}
          onClearSnapshots={onClearLocalSnapshots}
          onRestoreBackupProjects={onRestoreBackupProjects}
        />
      )}
    </div>
  );
};
