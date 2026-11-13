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
} from 'lucide-react';
import {
  Project,
  UserPermissions,
  UserRole,
  WorkspaceUser,
} from '../types';
import { defaultPermissionsForRole, exportToCSV } from '../utils/helpers';

interface SettingsViewProps {
  project: Project;
  totalProjects: number;
  isAdmin: boolean;
  users: WorkspaceUser[];
  activeUser: WorkspaceUser;
  onSelectActiveUser: (userId: string) => void;
  onSwitchToAdmin: () => void;
  onLockToNonAdmin: () => void;
  onAddUser: (user: {
    name: string;
    email: string;
    role: UserRole;
    team: string;
    permissions: UserPermissions;
  }) => void;
  onUpdateUserRole: (userId: string, role: UserRole) => void;
  onUpdateUserPermissions: (userId: string, permissions: UserPermissions) => void;
  onRemoveUser: (userId: string) => void;
  onUpdateProjectMeta: (
    name: string,
    code: string,
    clientName?: string,
    infoManager?: string
  ) => void;
  onOpenManageCodes: () => void;
  onOpenNewProject: () => void;
  onDeleteProject: () => void;
  onClearDeliverables: () => void;
  onBackToRegister: () => void;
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

const getInitials = (name: string): string => {
  const parts = name.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  project,
  totalProjects,
  isAdmin,
  users,
  activeUser,
  onSelectActiveUser,
  onSwitchToAdmin,
  onLockToNonAdmin,
  onAddUser,
  onUpdateUserRole,
  onUpdateUserPermissions,
  onRemoveUser,
  onUpdateProjectMeta,
  onOpenManageCodes,
  onOpenNewProject,
  onDeleteProject,
  onClearDeliverables,
  onBackToRegister,
}) => {
  const [settingsSubTab, setSettingsSubTab] = useState<'project' | 'users'>('project');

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

  // Sync local form state when active project changes
  useEffect(() => {
    setName(project.name);
    setCode(project.code);
    setClientName(project.clientName || 'Transport & Infrastructure Authority');
    setInfoManager(project.informationManager || 'NOD Digital Information Delivery Lead');
    setStandard(project.standard || 'ISO 19650-2:2018 (National Annex)');
  }, [project.id, project.name, project.code, project.clientName, project.informationManager, project.standard]);

  // Add User form state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeam, setNewTeam] = useState('Civil Engineering');
  const [newRole, setNewRole] = useState<UserRole>('Contributor');
  const [newPermissions, setNewPermissions] = useState<UserPermissions>(() =>
    defaultPermissionsForRole('Contributor')
  );
  const [userFormError, setUserFormError] = useState('');
  const [userFormSuccess, setUserFormSuccess] = useState('');

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;
    onUpdateProjectMeta(
      name.trim(),
      code.trim().toUpperCase(),
      clientName.trim(),
      infoManager.trim()
    );
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handleNewRoleChange = (role: UserRole) => {
    setNewRole(role);
    setNewPermissions(defaultPermissionsForRole(role));
  };

  const handleToggleNewPerm = (key: keyof UserPermissions) => {
    if (key === 'canCreateProject' && newRole !== 'Administrator') return;
    setNewPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();

    if (!cleanName) {
      setUserFormError('Please enter the user’s full name.');
      return;
    }
    if (!cleanEmail) {
      setUserFormError('Please enter an email address or user identifier.');
      return;
    }
    if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      setUserFormError(`A user with identifier "${cleanEmail}" already exists.`);
      return;
    }

    onAddUser({
      name: cleanName,
      email: cleanEmail,
      role: newRole,
      team: newTeam.trim() || 'General',
      permissions: {
        ...newPermissions,
        canCreateProject: newRole === 'Administrator' ? newPermissions.canCreateProject : false,
      },
    });

    setNewName('');
    setNewEmail('');
    setNewTeam('Civil Engineering');
    setNewRole('Contributor');
    setNewPermissions(defaultPermissionsForRole('Contributor'));
    setUserFormError('');
    setUserFormSuccess(`Added ${cleanName} (${newRole}) to workspace.`);
    setTimeout(() => setUserFormSuccess(''), 3000);
  };

  const adminCount = users.filter((u) => u.role === 'Administrator').length;

  // Strict Admin-only Gate
  if (!isAdmin) {
    return (
      <div className="bg-white border border-[#d9e2ed] border-t-0 p-8 sm:p-12 min-h-[480px] shadow-sm rounded-b-[8px] flex flex-col items-center justify-center text-center">
        <div className="max-w-md w-full bg-[#fcfdfe] border border-[#d9e2ed] rounded-[13px] p-8 shadow-[0_10px_30px_rgba(20,37,61,0.06)]">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-[#fef2f2] border border-[#fecaca] flex items-center justify-center text-[28px] text-[#b73b42]">
            🔒
          </div>
          <div className="inline-block px-2.5 py-0.5 mb-2 rounded bg-[#14253d] text-white text-[10px] font-bold uppercase tracking-wider">
            Admin Only
          </div>
          <h2 className="text-[20px] font-bold text-[#14253d] mb-2 tracking-tight">
            Administrator Access Required
          </h2>
          <p className="text-[13px] text-[#6c7e90] leading-relaxed mb-2">
            Signed in as <strong>{activeUser.name}</strong> ({activeUser.role}).
          </p>
          <p className="text-[13px] text-[#6c7e90] leading-relaxed mb-6">
            The <strong>Project Settings &amp; User Permissions</strong> workspace is restricted to
            Administrator accounts only.
          </p>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="w-full bg-[#2366a4] text-white hover:bg-[#194f82] rounded-[6px] py-2.5 px-4 font-bold text-[13px] transition-colors cursor-pointer shadow-sm flex items-center justify-center gap-2"
            >
              <span>🛡️</span> Authenticate as Administrator
            </button>
            <button
              type="button"
              onClick={onBackToRegister}
              className="w-full bg-white border border-[#cbd6e4] hover:bg-[#f8fafc] text-[#263449] rounded-[6px] py-2.5 px-4 font-bold text-[13px] transition-colors cursor-pointer"
            >
              ← Return to MIDP Register
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-6 min-h-[500px] shadow-sm rounded-b-[8px]">
      {/* Settings Top Bar */}
      <div className="flex items-center justify-between pb-4 border-b border-[#edf2f7] mb-4 flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[20px] font-bold text-[#14253d] m-0">
              Project Settings &amp; Administration
            </h2>
            <span className="bg-[#14253d] text-white font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded">
              🛡️ Admin Access Granted
            </span>
            <span className="bg-[#eaf3fc] text-[#1e3a5f] font-mono text-[11px] font-bold px-2 py-0.5 rounded border border-[#bdd7ee]">
              {project.code}
            </span>
          </div>
          <p className="text-[12px] text-[#6c7e90] mt-1 m-0">
            Configure project metadata, ISO 19650 naming lists, and workspace user access permissions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onLockToNonAdmin}
            className="bg-white text-[#6c7e90] border border-[#cbd6e4] hover:bg-[#f8fafc] rounded-[6px] px-3 py-2 font-medium text-[12px] transition-colors cursor-pointer flex items-center gap-1.5"
            title="Switch to a non-Admin user to lock Admin settings"
          >
            <span>🔒</span> Lock Settings
          </button>
          <button
            type="button"
            onClick={onBackToRegister}
            className="bg-white text-[#2366a4] border border-[#bdd7ee] hover:bg-[#edf6ff] rounded-[6px] px-3.5 py-2 font-bold text-[13px] transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
          >
            <span>←</span> Back to MIDP Register
          </button>
        </div>
      </div>

      {/* Settings Sub-Navigation Tabs */}
      <div className="flex items-center gap-2 mb-6 border-b border-[#e4ecf5] pb-0">
        <button
          type="button"
          onClick={() => setSettingsSubTab('project')}
          className={`px-4 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 ${
            settingsSubTab === 'project'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <SettingsIcon className="w-4 h-4" />
          <span>Project Configuration</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsSubTab('users')}
          className={`px-4 py-2.5 text-[13px] font-bold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 bg-transparent border-t-0 border-l-0 border-r-0 ${
            settingsSubTab === 'users'
              ? 'border-b-[#2366a4] text-[#2366a4]'
              : 'border-b-transparent text-[#6c7e90] hover:text-[#14253d]'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Add / Remove Users &amp; Permissions</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#eaf3fc] text-[#1c5580] border border-[#bdd7ee] font-bold">
            {users.length}
          </span>
        </button>
      </div>

      {/* SUB-TAB 1: PROJECT CONFIGURATION */}
      {settingsSubTab === 'project' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Cols: Main Settings */}
          <div className="lg:col-span-2 space-y-6">
            {/* Section 1: Project Metadata */}
            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <h3 className="text-[15px] font-bold text-[#14253d] mb-1">
                Project Identification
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
                      <option value="ISO 19650-2:2018 (National Annex)">
                        ISO 19650-2:2018 (National Annex)
                      </option>
                      <option value="BS 1192:2007+A2:2016">BS 1192:2007+A2:2016</option>
                      <option value="ISO 19650 International / US Annex">
                        ISO 19650 International / US Annex
                      </option>
                    </select>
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

            {/* Section 2: ISO 19650 Naming Rules & Dropdown Lists */}
            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                <div>
                  <h3 className="text-[15px] font-bold text-[#14253d] m-0">
                    Document Naming Standard &amp; Code Lists
                  </h3>
                  <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
                    Manage the 9 approved naming containers for this project.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenManageCodes}
                  className="bg-[#edf6ff] border border-[#b5d5ef] text-[#205a87] hover:bg-[#dceefa] rounded-[6px] px-3.5 py-2 text-[12px] font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <span>⚙</span> Manage Dropdown Code Lists
                </button>
              </div>

              <div className="bg-white border border-[#dce6f2] rounded-[7px] p-3 text-[12px] mt-3 space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[#334a64]">
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">1. Project</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.code}</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">2. Phase</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.phase?.length || 5} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">3. Element/System</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.element?.length || 2} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">4. Spatial</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.spatial?.length || 3} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">5. Level</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.level?.length || 5} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">6. Info Type</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.informationType?.length || 7} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">7. Originator</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.originator?.length || 1} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">8. Role</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.projectRole?.length || 7} codes</span>
                  </div>
                  <div className="bg-[#f8fafc] p-2 rounded border border-[#edf2f7]">
                    <span className="text-[#788899] block text-[10px] uppercase font-bold">9. Number</span>
                    <span className="font-mono font-bold text-[#14253d]">{project.codeLists?.number?.length || 100} sequential</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Col: Admin, Workspace Status, Backup & Danger Zone */}
          <div className="space-y-6">
            {/* Admin & Project Provisioning Card */}
            <div className="bg-[#fcfdfe] border border-[#d3e2f2] rounded-[9px] p-5 shadow-[0_1px_3px_rgba(20,37,61,0.04)]">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h3 className="text-[15px] font-bold text-[#14253d] m-0 flex items-center gap-2">
                  <span>Admin · Project Management</span>
                  <span className="text-[10px] uppercase font-bold bg-[#14253d] text-white px-2 py-0.5 rounded">
                    Admin Only
                  </span>
                </h3>
              </div>
              <p className="text-[12px] text-[#6c7e90] mb-3">
                Admin users are only allowed to create a new project.
              </p>

              <button
                type="button"
                onClick={onOpenNewProject}
                className="w-full bg-[#2366a4] text-white border border-[#2366a4] hover:bg-[#194f82] rounded-[6px] py-2.5 px-3 font-bold text-[13px] transition-colors cursor-pointer shadow-sm flex items-center justify-center gap-1.5"
              >
                <span>+</span> New Project
              </button>
            </div>

            {/* Workspace Data Card */}
            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <h3 className="text-[15px] font-bold text-[#14253d] mb-1">
                Data &amp; Storage Information
              </h3>
              <p className="text-[12px] text-[#6c7e90] mb-4">
                Local offline storage status and backup tools.
              </p>

              <div className="space-y-3 text-[12px]">
                <div className="flex justify-between py-1 border-b border-[#edf2f7]">
                  <span className="text-[#6c7e90]">Active Deliverables:</span>
                  <span className="font-bold text-[#14253d]">{project.rows.length} records</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#edf2f7]">
                  <span className="text-[#6c7e90]">Storage Key:</span>
                  <span className="font-mono text-[11px] text-[#2b4c6e]">nod_midp_web_prototype_v2</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#edf2f7]">
                  <span className="text-[#6c7e90]">Save Mode:</span>
                  <span className="text-[#197a54] font-semibold">Automatic on edit</span>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => exportToCSV(project)}
                    className="w-full bg-white border border-[#c5d3e1] hover:bg-[#ecf5ff] text-[#14253d] rounded-[6px] py-2 text-[12px] font-bold transition-colors cursor-pointer"
                  >
                    Export Project CSV Backup
                  </button>
                </div>
              </div>
            </div>

            {/* Danger Zone */}
            <div className="bg-[#fff9f9] border border-[#f5d0d2] rounded-[9px] p-5">
              <h3 className="text-[14px] font-bold text-[#a53e46] mb-1">
                Project Actions &amp; Danger Zone
              </h3>
              <p className="text-[11px] text-[#8e4f53] mb-4">
                Irreversible actions for project <strong>{project.code}</strong>.
              </p>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={onClearDeliverables}
                  className="w-full bg-white text-[#a53e46] border border-[#f0c2c5] hover:bg-[#ffeeee] rounded-[6px] py-2 text-[12px] font-bold transition-colors cursor-pointer"
                >
                  Clear All Deliverables
                </button>

                <button
                  type="button"
                  onClick={onDeleteProject}
                  disabled={totalProjects <= 1}
                  title={totalProjects <= 1 ? 'Cannot delete the only remaining project.' : undefined}
                  className="w-full bg-[#a53e46] disabled:bg-[#d8a8ab] text-white border border-[#a53e46] disabled:border-[#d8a8ab] hover:enabled:bg-[#882e35] rounded-[6px] py-2 text-[12px] font-bold transition-colors cursor-pointer"
                >
                  Delete This Project
                </button>
                {totalProjects <= 1 && (
                  <span className="text-[10px] text-[#995558] block text-center">
                    At least one project must remain in the workspace.
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: ADD / REMOVE USERS & PERMISSION SETTINGS */}
      {settingsSubTab === 'users' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left Column: Add New User Form */}
          <div className="xl:col-span-1">
            <div className="bg-[#fbfcfe] border border-[#d3e2f2] rounded-[9px] p-5 shadow-[0_1px_3px_rgba(20,37,61,0.04)]">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-7 h-7 rounded-[6px] bg-[#eaf3fc] border border-[#bdd7ee] text-[#2366a4] flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <h3 className="text-[15px] font-bold text-[#14253d] m-0">
                  Add Workspace User
                </h3>
              </div>
              <p className="text-[12px] text-[#6c7e90] mb-4">
                Provision a team member and configure their MIDP/TIDP permissions.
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
                    Email / User ID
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
                      <option value="Contributor">Contributor</option>
                      <option value="Viewer">Viewer</option>
                    </select>
                  </div>
                </div>

                {/* Permission Settings for New User */}
                <div className="pt-1">
                  <div className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px] mb-2">
                    Initial Permission Settings
                  </div>
                  <div className="bg-white border border-[#dce6f2] rounded-[7px] p-2.5 space-y-2">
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
                            <div className="text-[10px] text-[#6c7e90]">{perm.hint}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full bg-[#2366a4] text-white border border-[#2366a4] hover:bg-[#194f82] rounded-[6px] py-2.5 px-3 font-bold text-[13px] transition-colors cursor-pointer shadow-sm flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add User to Workspace</span>
                </button>
              </form>
            </div>
          </div>

          {/* Right 2 Columns: User Directory & Permission Settings */}
          <div className="xl:col-span-2 space-y-4">
            <div className="bg-[#fbfcfe] border border-[#e4ecf5] rounded-[9px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
                <div>
                  <h3 className="text-[15px] font-bold text-[#14253d] m-0 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#2366a4]" />
                    <span>Workspace Users &amp; Permission Settings</span>
                  </h3>
                  <p className="text-[12px] text-[#6c7e90] mt-0.5 m-0">
                    Adjust roles, toggle granular permissions, switch active user session, or remove access.
                  </p>
                </div>

                <span className="text-[11px] font-bold bg-white border border-[#d9e2ed] px-2.5 py-1 rounded text-[#344a64]">
                  {users.length} total users · {adminCount} admin{adminCount !== 1 ? 's' : ''}
                </span>
              </div>

              <div className="space-y-3">
                {users.map((u) => {
                  const isCurrentActive = u.id === activeUser.id;
                  const isLastAdmin = u.role === 'Administrator' && adminCount <= 1;
                  const roleDefaults = defaultPermissionsForRole(u.role);
                  const hasCustomPerms = PERMISSION_LABELS.some(
                    (p) => u.permissions[p.key] !== roleDefaults[p.key]
                  );

                  return (
                    <div
                      key={u.id}
                      className={`bg-white border rounded-[8px] p-4 transition-colors ${
                        isCurrentActive
                          ? 'border-[#237dca] ring-1 ring-[#237dca]/20 bg-[#fcfdff]'
                          : 'border-[#dce6f2] hover:border-[#b5d5ef]'
                      }`}
                    >
                      {/* User Header Row */}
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
                                  Active Session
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
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <select
                            value={u.role}
                            disabled={isLastAdmin}
                            title={
                              isLastAdmin
                                ? 'Cannot demote the only remaining Administrator'
                                : 'Change user role preset'
                            }
                            onChange={(e) =>
                              onUpdateUserRole(u.id, e.target.value as UserRole)
                            }
                            className="h-[32px] border border-[#cbd6e4] rounded-[5px] px-2 text-[12px] font-bold bg-white text-[#14253d] focus:outline-none focus:ring-1 focus:ring-[#237dca] disabled:opacity-65 cursor-pointer"
                          >
                            <option value="Administrator">Administrator</option>
                            <option value="Contributor">Contributor</option>
                            <option value="Viewer">Viewer</option>
                          </select>

                          {!isCurrentActive && (
                            <button
                              type="button"
                              onClick={() => onSelectActiveUser(u.id)}
                              className="h-[32px] px-2.5 bg-[#edf6ff] hover:bg-[#dceefa] text-[#205a87] border border-[#b5d5ef] rounded-[5px] text-[11px] font-bold cursor-pointer transition-colors"
                              title={`Switch active session to ${u.name}`}
                            >
                              Switch To User
                            </button>
                          )}

                          {hasCustomPerms && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateUserPermissions(u.id, defaultPermissionsForRole(u.role))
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

                      {/* Granular Permissions Toggles Grid */}
                      <div className="pt-3">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#6c7e90] mb-2">
                          Permission Settings
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {PERMISSION_LABELS.map((perm) => {
                            const lockedAdminOnly = perm.adminOnly && u.role !== 'Administrator';
                            const lockedSelfSettings =
                              perm.key === 'canManageSettings' && isCurrentActive && u.role === 'Administrator';
                            const disabled = lockedAdminOnly || lockedSelfSettings;
                            const checked = u.permissions[perm.key];

                            return (
                              <label
                                key={perm.key}
                                title={
                                  lockedAdminOnly
                                    ? 'Only Administrator users can create new projects'
                                    : lockedSelfSettings
                                    ? 'Cannot revoke Settings access from the active Admin session'
                                    : perm.hint
                                }
                                className={`flex items-center gap-2 p-2 rounded-[6px] border text-[12px] transition-colors select-none ${
                                  checked
                                    ? 'bg-[#f4f9ff] border-[#c5ddf5] text-[#14253d]'
                                    : 'bg-[#f9fbfd] border-[#e6edf5] text-[#6c7e90]'
                                } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:border-[#9ec4ea]'}`}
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
                                  {lockedAdminOnly && <Lock className="w-3 h-3 text-[#8e9aa8] shrink-0" />}
                                </span>
                              </label>
                            );
                          })}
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
    </div>
  );
};
