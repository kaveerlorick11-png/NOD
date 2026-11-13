import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AppState,
  AuditLogEntry,
  Deliverable,
  FIELDS,
  NAMING_KEYS,
  NamingKey,
  OPTIONS,
  Project,
  UserPermissions,
  UserRole,
  WorkspaceUser,
} from './types';
import {
  DEMO_ROWS,
  buildNumber,
  createAuditEntry,
  createDefaultUsers,
  createDeliverable,
  defaultPermissionsForRole,
  ensureCodeLists,
  exportToCSV,
  exportToExcel,
  loadInitialState,
  parseCSV,
  saveState,
  uid,
} from './utils/helpers';
import { Header } from './components/Header';
import { StatsBar } from './components/StatsBar';
import { ProjectControls } from './components/ProjectControls';
import { DocumentNumberBanner } from './components/DocumentNumberBanner';
import { HelpDetails } from './components/HelpDetails';
import { Toolbar } from './components/Toolbar';
import { SpreadsheetGrid } from './components/SpreadsheetGrid';
import { DocumentNumberModal } from './components/DocumentNumberModal';
import { ManageCodesModal } from './components/ManageCodesModal';
import { ProjectModal } from './components/ProjectModal';
import { DashboardView } from './components/DashboardView';
import { ProjectWiseView } from './components/ProjectWiseView';
import { SettingsView } from './components/SettingsView';
import { AuditLogModal } from './components/AuditLogModal';
import { HomeView } from './components/HomeView';

export default function App() {
  const [state, setState] = useState<AppState>(() => loadInitialState());
  const [saveStatus, setSaveStatus] = useState<string>('Local workspace');
  const [activePage, setActivePage] = useState<'home' | 'workspace'>('home');
  const [activeTab, setActiveTab] = useState<
    'midp' | 'tidp' | 'dashboard' | 'projectwise' | 'settings'
  >('midp');

  // Workspace users & active user session
  const users = useMemo<WorkspaceUser[]>(() => {
    return state.users && state.users.length > 0
      ? state.users
      : createDefaultUsers();
  }, [state.users]);

  const activeUser = useMemo<WorkspaceUser>(() => {
    return users.find((u) => u.id === state.activeUserId) || users[0];
  }, [users, state.activeUserId]);

  const isAdmin = activeUser.role === 'Administrator';
  const perms = activeUser.permissions;
  const currentUser = activeUser.email || activeUser.name;
  const roleLabel: UserRole = activeUser.role;

  const handleSelectActiveUser = (userId: string) => {
    updateStateAndSave((prev) => ({
      ...prev,
      users: prev.users && prev.users.length > 0 ? prev.users : users,
      activeUserId: userId,
    }));
  };

  const handleSwitchToAdmin = () => {
    const adminUser = users.find((u) => u.role === 'Administrator');
    if (adminUser) {
      handleSelectActiveUser(adminUser.id);
    }
  };

  const handleLockToNonAdmin = () => {
    const nonAdmin = users.find((u) => u.role !== 'Administrator');
    if (!nonAdmin) {
      alert(
        'No non-Administrator user exists in the workspace yet. Add a Contributor or Viewer in the Users tab first.'
      );
      return;
    }
    handleSelectActiveUser(nonAdmin.id);
  };

  const handleAddUser = (newUser: {
    name: string;
    email: string;
    role: UserRole;
    team: string;
    permissions: UserPermissions;
  }) => {
    const created: WorkspaceUser = {
      id: uid(),
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      team: newUser.team,
      permissions: {
        ...newUser.permissions,
        canCreateProject:
          newUser.role === 'Administrator'
            ? newUser.permissions.canCreateProject
            : false,
      },
      addedAt: new Date().toISOString(),
    };
    updateStateAndSave((prev) => {
      const existingUsers =
        prev.users && prev.users.length > 0 ? prev.users : users;
      return {
        ...prev,
        users: [...existingUsers, created],
      };
    });
  };

  const handleUpdateUserRole = (userId: string, role: UserRole) => {
    updateStateAndSave((prev) => {
      const existingUsers =
        prev.users && prev.users.length > 0 ? prev.users : users;
      const adminCount = existingUsers.filter(
        (u) => u.role === 'Administrator'
      ).length;
      const target = existingUsers.find((u) => u.id === userId);
      if (
        target &&
        target.role === 'Administrator' &&
        role !== 'Administrator' &&
        adminCount <= 1
      ) {
        return prev;
      }
      return {
        ...prev,
        users: existingUsers.map((u) =>
          u.id === userId
            ? {
                ...u,
                role,
                permissions: defaultPermissionsForRole(role),
              }
            : u
        ),
      };
    });
  };

  const handleUpdateUserPermissions = (
    userId: string,
    permissions: UserPermissions
  ) => {
    updateStateAndSave((prev) => {
      const existingUsers =
        prev.users && prev.users.length > 0 ? prev.users : users;
      return {
        ...prev,
        users: existingUsers.map((u) =>
          u.id === userId
            ? {
                ...u,
                permissions: {
                  ...permissions,
                  canCreateProject:
                    u.role === 'Administrator'
                      ? permissions.canCreateProject
                      : false,
                },
              }
            : u
        ),
      };
    });
  };

  const handleRemoveUser = (userId: string) => {
    if (userId === activeUser.id) return;
    updateStateAndSave((prev) => {
      const existingUsers =
        prev.users && prev.users.length > 0 ? prev.users : users;
      const target = existingUsers.find((u) => u.id === userId);
      const adminCount = existingUsers.filter(
        (u) => u.role === 'Administrator'
      ).length;
      if (target?.role === 'Administrator' && adminCount <= 1) {
        return prev;
      }
      return {
        ...prev,
        users: existingUsers.filter((u) => u.id !== userId),
      };
    });
  };

  const handleChangeUser = (newUser: string) => {
    const cleaned = newUser.trim();
    if (!cleaned) return;
    const matched = users.find(
      (u) =>
        u.email.toLowerCase() === cleaned.toLowerCase() ||
        u.name.toLowerCase() === cleaned.toLowerCase()
    );
    if (matched) {
      handleSelectActiveUser(matched.id);
      return;
    }
    updateStateAndSave((prev) => {
      const existingUsers =
        prev.users && prev.users.length > 0 ? prev.users : users;
      return {
        ...prev,
        users: existingUsers.map((u) =>
          u.id === activeUser.id ? { ...u, email: cleaned } : u
        ),
      };
    });
  };

  // Filters
  const [search, setSearch] = useState<string>('');
  const [teamFilter, setTeamFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  // Modals state
  const [isBuilderOpen, setIsBuilderOpen] = useState<boolean>(false);
  const [builderTargetRowId, setBuilderTargetRowId] = useState<string | null>(null);
  const [isManageCodesOpen, setIsManageCodesOpen] = useState<boolean>(false);
  const [projectModalMode, setProjectModalMode] = useState<'create' | 'edit' | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Active project
  const currentProject = useMemo(() => {
    return (
      state.projects.find((p) => p.id === state.activeProjectId) ||
      state.projects[0]
    );
  }, [state.projects, state.activeProjectId]);

  // Persist state updates to localStorage
  const updateStateAndSave = (updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const next = updater(prev);
      const success = saveState(next);
      setSaveStatus(success ? '✓ Saved in this browser' : '⚠ Save failed: storage full');
      return next;
    });
  };

  // Ensure active project codeLists are initialized
  useEffect(() => {
    if (currentProject) {
      ensureCodeLists(currentProject);
    }
  }, [currentProject]);

  // Originators & statuses for toolbar
  const availableOriginators = useMemo(() => {
    const list = Array.from(
      new Set(currentProject.rows.map((r) => r.originator).filter(Boolean))
    ).sort();
    return list;
  }, [currentProject.rows]);

  const availableStatuses = useMemo(() => {
    const fromRows = currentProject.rows.map((r) => r.status).filter(Boolean);
    return Array.from(new Set([...OPTIONS.status.slice(1), ...fromRows]));
  }, [currentProject.rows]);

  // Filtered rows
  const filteredRows = useMemo(() => {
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
  }, [currentProject.rows, search, teamFilter, statusFilter]);

  // Clear filters
  const handleClearFilters = () => {
    setSearch('');
    setTeamFilter('');
    setStatusFilter('');
  };

  // Tab switching
  const handleTabChange = (
    tab: 'midp' | 'tidp' | 'dashboard' | 'projectwise' | 'settings'
  ) => {
    setActiveTab(tab);
    if (tab === 'tidp' && !teamFilter) {
      const firstTeam = currentProject.rows.find((r) => r.originator)?.originator;
      if (firstTeam) {
        setTeamFilter(firstTeam);
      }
    }
  };

  // Favourites & Recent projects
  const favoriteProjectIds = useMemo<string[]>(() => {
    return Array.isArray(state.favoriteProjectIds) ? state.favoriteProjectIds : [];
  }, [state.favoriteProjectIds]);

  const recentProjectIds = useMemo<string[]>(() => {
    return Array.isArray(state.recentProjectIds) && state.recentProjectIds.length > 0
      ? state.recentProjectIds
      : [state.activeProjectId];
  }, [state.recentProjectIds, state.activeProjectId]);

  const handleToggleFavorite = (projectId: string) => {
    updateStateAndSave((prev) => {
      const currentFavs = Array.isArray(prev.favoriteProjectIds)
        ? prev.favoriteProjectIds
        : [];
      const exists = currentFavs.includes(projectId);
      return {
        ...prev,
        favoriteProjectIds: exists
          ? currentFavs.filter((id) => id !== projectId)
          : [...currentFavs, projectId],
      };
    });
  };

  const recordRecentProject = (prev: AppState, id: string): string[] => {
    const existing = Array.isArray(prev.recentProjectIds) ? prev.recentProjectIds : [];
    return [id, ...existing.filter((x) => x !== id)].slice(0, 6);
  };

  // Project management
  const handleSelectProject = (id: string) => {
    updateStateAndSave((prev) => ({
      ...prev,
      activeProjectId: id,
      recentProjectIds: recordRecentProject(prev, id),
    }));
    handleClearFilters();
  };

  const handleOpenProjectFromHome = (
    projectId: string,
    targetTab: 'midp' | 'tidp' | 'dashboard' | 'projectwise' | 'settings' = 'midp',
    searchQuery = ''
  ) => {
    updateStateAndSave((prev) => ({
      ...prev,
      activeProjectId: projectId,
      recentProjectIds: recordRecentProject(prev, projectId),
    }));
    setSearch(searchQuery);
    setStatusFilter('');
    if (targetTab === 'tidp') {
      const targetProj = state.projects.find((p) => p.id === projectId);
      const firstTeam = targetProj?.rows.find((r) => r.originator)?.originator || '';
      setTeamFilter(firstTeam);
    } else {
      setTeamFilter('');
    }
    setActiveTab(targetTab);
    setActivePage('workspace');
  };

  const handleCreateProject = (name: string, code: string) => {
    if (!isAdmin || !perms.canCreateProject) {
      alert('Only Administrator users are allowed to create a new project.');
      return;
    }
    const newProj: Project = {
      id: uid(),
      name,
      code,
      rows: [],
    };
    ensureCodeLists(newProj);

    updateStateAndSave((prev) => ({
      ...prev,
      projects: [...prev.projects, newProj],
      activeProjectId: newProj.id,
      recentProjectIds: recordRecentProject(prev, newProj.id),
    }));
    handleClearFilters();
  };

  const handleEditProject = (name: string, code: string) => {
    const previousCode = currentProject.code;
    updateStateAndSave((prev) => {
      const updatedProjects = prev.projects.map((p) => {
        if (p.id === currentProject.id) {
          const updatedRows = p.rows.map((r) => {
            const nextRow = { ...r };
            if (nextRow.project === previousCode) {
              nextRow.project = code;
              if (buildNumber(nextRow)) {
                nextRow.documentNumber = buildNumber(nextRow);
              }
            }
            return nextRow;
          });
          const updatedProj = {
            ...p,
            name,
            code,
            rows: updatedRows,
          };
          ensureCodeLists(updatedProj);
          return updatedProj;
        }
        return p;
      });

      return {
        ...prev,
        projects: updatedProjects,
      };
    });
  };

  const handleDeleteProject = () => {
    if (state.projects.length <= 1) {
      alert('At least one project must remain. Add another project first.');
      return;
    }
    const confirmed = window.confirm(
      `Permanently delete project ${currentProject.code} and its ${currentProject.rows.length} MIDP records from this browser? Export a backup first.`
    );
    if (!confirmed) return;

    updateStateAndSave((prev) => {
      const remaining = prev.projects.filter((p) => p.id !== currentProject.id);
      const nextFavs = (prev.favoriteProjectIds || []).filter(
        (id) => id !== currentProject.id
      );
      const nextRecent = (prev.recentProjectIds || []).filter(
        (id) => id !== currentProject.id
      );
      return {
        ...prev,
        projects: remaining,
        activeProjectId: remaining[0].id,
        favoriteProjectIds: nextFavs,
        recentProjectIds:
          nextRecent.length > 0 ? nextRecent : [remaining[0].id],
      };
    });
    setActiveTab('midp');
    handleClearFilters();
  };

  const handleUpdateProjectMeta = (
    name: string,
    code: string,
    clientName?: string,
    infoManager?: string
  ) => {
    const previousCode = currentProject.code;
    updateStateAndSave((prev) => {
      const updatedProjects = prev.projects.map((p) => {
        if (p.id === currentProject.id) {
          const updatedRows = p.rows.map((r) => {
            const nextRow = { ...r };
            if (nextRow.project === previousCode) {
              nextRow.project = code;
              if (buildNumber(nextRow)) {
                nextRow.documentNumber = buildNumber(nextRow);
              }
            }
            return nextRow;
          });
          const updatedProj = {
            ...p,
            name,
            code,
            clientName,
            informationManager: infoManager,
            rows: updatedRows,
          };
          ensureCodeLists(updatedProj);
          return updatedProj;
        }
        return p;
      });

      return {
        ...prev,
        projects: updatedProjects,
      };
    });
  };

  const handleClearDeliverables = () => {
    if (
      !window.confirm(
        `Clear all ${currentProject.rows.length} deliverables for project ${currentProject.code}? This cannot be undone.`
      )
    ) {
      return;
    }
    const deletedEntries: AuditLogEntry[] = currentProject.rows.map((r) =>
      createAuditEntry({
        user: currentUser,
        userRole: roleLabel,
        action: 'deleted',
        deliverableId: r._id,
        documentNumber: r.documentNumber || 'Unassigned Document No.',
        description: r.description,
        summary: `Cleared deliverable from ${currentProject.code} register.`,
      })
    );

    updateStateAndSave((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === currentProject.id
          ? {
              ...p,
              rows: [],
              auditLog: [...(p.auditLog || []), ...deletedEntries],
            }
          : p
      ),
    }));
  };

  // Deliverables manipulation
  const handleAddRows = (count = 1) => {
    if (!perms.canAddDeliverables) return;
    const newDeliverables: Deliverable[] = [];
    for (let i = 0; i < count; i++) {
      newDeliverables.push(createDeliverable(currentProject.code));
    }

    const addedEntries: AuditLogEntry[] = newDeliverables.map((d) =>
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
    );

    updateStateAndSave((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === currentProject.id
          ? {
              ...p,
              rows: [...p.rows, ...newDeliverables],
              auditLog: [...(p.auditLog || []), ...addedEntries],
            }
          : p
      ),
    }));

    if (activeTab !== 'midp') {
      setActiveTab('midp');
    }
  };

  const handleUpdateCell = (
    rowId: string,
    key: keyof Deliverable,
    value: string,
    commitAudit = false,
    previousValue?: string
  ) => {
    if (!perms.canEditDeliverables) return;
    const fieldLabel = FIELDS.find((f) => f[0] === key)?.[1] || String(key).toUpperCase();

    updateStateAndSave((prev) => {
      const updatedProjects = prev.projects.map((proj) => {
        if (proj.id !== currentProject.id) return proj;

        const newAuditEntries: AuditLogEntry[] = [];
        let duplicateBlocked = false;

        const updatedRows = proj.rows.map((row) => {
          if (row._id !== rowId) return row;

          const oldVal =
            previousValue !== undefined ? previousValue : String(row[key] ?? '');
          const updatedRow = { ...row, [key]: value };

          // Keep type and informationType in sync
          if (key === 'type') updatedRow.informationType = value;
          if (key === 'informationType') updatedRow.type = value;

          // Rebuild documentNumber if a naming key or type changed
          if (NAMING_KEYS.includes(key as NamingKey) || key === 'type') {
            const potentialDocNo = buildNumber(updatedRow);

            // Duplicate prevention
            if (
              potentialDocNo &&
              proj.rows.some(
                (other) =>
                  other._id !== row._id &&
                  other.documentNumber?.toUpperCase() === potentialDocNo.toUpperCase()
              )
            ) {
              alert(
                'That combination already exists in this project. Choose a different code or number.'
              );
              duplicateBlocked = true;
              return row; // revert to original
            }

            updatedRow.documentNumber = potentialDocNo;
          }

          if (commitAudit && !duplicateBlocked && oldVal !== value) {
            newAuditEntries.push(
              createAuditEntry({
                user: currentUser,
                userRole: roleLabel,
                action: 'edited',
                deliverableId: row._id,
                documentNumber:
                  updatedRow.documentNumber || row.documentNumber || 'Unassigned Document No.',
                description: updatedRow.description || row.description,
                field: fieldLabel,
                oldValue: oldVal,
                newValue: value,
                summary: `Updated ${fieldLabel} on deliverable.`,
              })
            );
          }

          return updatedRow;
        });

        return {
          ...proj,
          rows: updatedRows,
          auditLog:
            newAuditEntries.length > 0
              ? [...(proj.auditLog || []), ...newAuditEntries]
              : proj.auditLog,
        };
      });

      return { ...prev, projects: updatedProjects };
    });
  };

  const handleDeleteRow = (rowId: string) => {
    if (!perms.canDeleteDeliverables) return;
    if (!window.confirm('Delete this deliverable?')) return;

    const targetRow = currentProject.rows.find((r) => r._id === rowId);
    const deleteEntry = targetRow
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

    updateStateAndSave((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === currentProject.id
          ? {
              ...p,
              rows: p.rows.filter((r) => r._id !== rowId),
              auditLog: deleteEntry
                ? [...(p.auditLog || []), deleteEntry]
                : p.auditLog,
            }
          : p
      ),
    }));
  };

  // Reset demo
  const handleResetDemo = () => {
    if (
      !window.confirm(
        'Replace deliverables in the SELECTED PROJECT with demo records? Export a backup first.'
      )
    ) {
      return;
    }

    const resetRows: Deliverable[] = DEMO_ROWS.map((demo) => {
      const item = createDeliverable(currentProject.code, demo);
      if (item.documentNumber) {
        const parts = item.documentNumber.split('-');
        if (parts.length === 9) {
          NAMING_KEYS.forEach((k, idx) => {
            item[k] = parts[idx];
          });
        }
      }
      return item;
    });

    updateStateAndSave((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === currentProject.id ? { ...p, rows: resetRows } : p
      ),
    }));
  };

  // CSV Import
  const handleCSVImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const lines = parseCSV(text);
      if (lines.length < 2) throw new Error('CSV has no data rows');

      const headers = lines[0].map((x) => x.trim().toUpperCase());
      const mapping = FIELDS.map((f) => headers.indexOf(f[1]));

      const docNoIndex = mapping[2]; // documentNumber index
      if (docNoIndex < 0) {
        throw new Error('CSV requires a DOCUMENT NUMBER column');
      }

      if (!perms.canImportExport) {
        throw new Error('You do not have permission to import CSV files.');
      }

      let added = 0;
      let updated = 0;

      updateStateAndSave((prev) => {
        const updatedProjects = prev.projects.map((p) => {
          if (p.id !== currentProject.id) return p;

          const rowsCopy = [...p.rows];
          const importAuditEntries: AuditLogEntry[] = [];

          for (const row of lines.slice(1)) {
            const obj: Record<string, string> = {};
            FIELDS.forEach((f, i) => {
              if (mapping[i] >= 0) {
                obj[f[0]] = row[mapping[i]] ?? '';
              }
            });

            if (!obj.documentNumber?.trim()) continue;

            const existingIndex = rowsCopy.findIndex(
              (r) =>
                String(r.documentNumber || '').trim().toUpperCase() ===
                obj.documentNumber.trim().toUpperCase()
            );

            if (existingIndex >= 0) {
              const prevRow = rowsCopy[existingIndex];
              rowsCopy[existingIndex] = {
                ...prevRow,
                ...obj,
              };
              importAuditEntries.push(
                createAuditEntry({
                  user: currentUser,
                  userRole: roleLabel,
                  action: 'edited',
                  deliverableId: prevRow._id,
                  documentNumber: obj.documentNumber.trim(),
                  description: obj.description || prevRow.description,
                  summary: 'Updated deliverable via CSV import.',
                })
              );
              updated++;
            } else {
              const newDeliv = createDeliverable(p.code, obj);
              rowsCopy.push(newDeliv);
              importAuditEntries.push(
                createAuditEntry({
                  user: currentUser,
                  userRole: roleLabel,
                  action: 'added',
                  deliverableId: newDeliv._id,
                  documentNumber: newDeliv.documentNumber,
                  description: newDeliv.description,
                  summary: 'Added deliverable via CSV import.',
                })
              );
              added++;
            }
          }

          return {
            ...p,
            rows: rowsCopy,
            auditLog: [...(p.auditLog || []), ...importAuditEntries],
          };
        });

        return { ...prev, projects: updatedProjects };
      });

      alert(
        `CSV imported into ${currentProject.code}. Added ${added}, updated ${updated} deliverables.`
      );
    } catch (err: any) {
      alert('Import failed: ' + err.message);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Apply Document Number from Modal
  const handleApplyBuilder = (data: Record<NamingKey, string>) => {
    if (builderTargetRowId && !perms.canEditDeliverables) return;
    if (!builderTargetRowId && !perms.canAddDeliverables) return;
    const newDocNumber = buildNumber(data);

    updateStateAndSave((prev) => {
      const updatedProjects = prev.projects.map((p) => {
        if (p.id !== currentProject.id) return p;

        if (builderTargetRowId) {
          let auditEntry: AuditLogEntry | null = null;
          // Update existing row
          const rows = p.rows.map((r) => {
            if (r._id !== builderTargetRowId) return r;
            const prevDocNo = r.documentNumber || '';
            const updated = { ...r, ...data, documentNumber: newDocNumber };
            updated.type = updated.informationType || updated.type;
            if (prevDocNo !== newDocNumber) {
              auditEntry = createAuditEntry({
                user: currentUser,
                userRole: roleLabel,
                action: 'edited',
                deliverableId: r._id,
                documentNumber: newDocNumber,
                description: updated.description,
                field: 'DOCUMENT NUMBER',
                oldValue: prevDocNo,
                newValue: newDocNumber,
                summary: 'Updated Document Number using Document Number Builder.',
              });
            }
            return updated;
          });
          return {
            ...p,
            rows,
            auditLog: auditEntry ? [...(p.auditLog || []), auditEntry] : p.auditLog,
          };
        } else {
          // Insert new row
          const newDeliv = createDeliverable(p.code, {
            ...data,
            documentNumber: newDocNumber,
            type: data.informationType || 'DR',
          });
          const auditEntry = createAuditEntry({
            user: currentUser,
            userRole: roleLabel,
            action: 'added',
            deliverableId: newDeliv._id,
            documentNumber: newDocNumber,
            description: newDeliv.description,
            summary: 'Added new deliverable via Document Number Builder.',
          });
          return {
            ...p,
            rows: [...p.rows, newDeliv],
            auditLog: [...(p.auditLog || []), auditEntry],
          };
        }
      });

      return { ...prev, projects: updatedProjects };
    });
  };

  const handleClearAuditLog = () => {
    if (
      !window.confirm(
        `Clear the audit history for project ${currentProject.code}? This cannot be undone.`
      )
    ) {
      return;
    }
    updateStateAndSave((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === currentProject.id ? { ...p, auditLog: [] } : p
      ),
    }));
  };

  // Save Naming Code Lists from Modal
  const handleSaveCodeLists = (newLists: Record<NamingKey, string[]>) => {
    updateStateAndSave((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === currentProject.id ? { ...p, codeLists: newLists } : p
      ),
    }));
  };

  const builderTargetRow = useMemo(() => {
    return (
      currentProject.rows.find((r) => r._id === builderTargetRowId) || null
    );
  }, [currentProject.rows, builderTargetRowId]);

  return (
    <div className="min-h-screen bg-[#f3f6fa] text-[#263449] font-sans antialiased flex flex-col">
      <Header
        saveStatus={saveStatus}
        isAdmin={isAdmin}
        users={users}
        activeUser={activeUser}
        onSelectActiveUser={handleSelectActiveUser}
        activePage={activePage}
        onNavigatePage={setActivePage}
        activeProjectCode={currentProject.code}
      />

      {activePage === 'home' ? (
        <HomeView
          projects={state.projects}
          activeProjectId={state.activeProjectId}
          favoriteProjectIds={favoriteProjectIds}
          recentProjectIds={recentProjectIds}
          activeUser={activeUser}
          isAdmin={isAdmin}
          canCreateProject={perms.canCreateProject}
          onToggleFavorite={handleToggleFavorite}
          onOpenProject={handleOpenProjectFromHome}
          onOpenNewProject={() => setProjectModalMode('create')}
        />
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
                  ? 'Import deliverables from CSV'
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
                accept=".csv,text/csv"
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
          </div>
        </div>

        {/* Project Controls */}
        <ProjectControls
          projects={state.projects}
          activeProjectId={state.activeProjectId}
          onSelectProject={handleSelectProject}
        />

        {/* Document Number Banner */}
        <DocumentNumberBanner
          canAdd={perms.canAddDeliverables}
          onManageCodes={() => setIsManageCodesOpen(true)}
          onOpenNewNumber={() => {
            if (!perms.canAddDeliverables) return;
            setBuilderTargetRowId(null);
            setIsBuilderOpen(true);
          }}
        />

        {/* Help & Prototype Notice */}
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
          onClearFilters={handleClearFilters}
          auditCount={(currentProject.auditLog || []).length}
          onOpenAudit={() => setIsAuditModalOpen(true)}
        />

        {/* Tabs */}
        <div className="flex border-b border-[#d9e2ed] bg-white pl-1 shadow-sm">
          <button
            type="button"
            onClick={() => handleTabChange('midp')}
            className={`border-0 rounded-none bg-white font-bold px-4 py-3 text-[13px] border-b-[3px] transition-colors cursor-pointer ${
              activeTab === 'midp'
                ? 'text-[#2366a4] border-b-[#2366a4]'
                : 'text-[#687b90] border-b-transparent hover:text-[#14253d]'
            }`}
          >
            MIDP Register
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('tidp')}
            className={`border-0 rounded-none bg-white font-bold px-4 py-3 text-[13px] border-b-[3px] transition-colors cursor-pointer ${
              activeTab === 'tidp'
                ? 'text-[#2366a4] border-b-[#2366a4]'
                : 'text-[#687b90] border-b-transparent hover:text-[#14253d]'
            }`}
          >
            Task Team TIDP
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('dashboard')}
            className={`border-0 rounded-none bg-white font-bold px-4 py-3 text-[13px] border-b-[3px] transition-colors cursor-pointer ${
              activeTab === 'dashboard'
                ? 'text-[#2366a4] border-b-[#2366a4]'
                : 'text-[#687b90] border-b-transparent hover:text-[#14253d]'
            }`}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('projectwise')}
            className={`border-0 rounded-none bg-white font-bold px-4 py-3 text-[13px] border-b-[3px] transition-colors cursor-pointer ${
              activeTab === 'projectwise'
                ? 'text-[#2366a4] border-b-[#2366a4]'
                : 'text-[#687b90] border-b-transparent hover:text-[#14253d]'
            }`}
          >
            ProjectWise Sync
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('settings')}
            className={`border-0 rounded-none bg-white font-bold px-4 py-3 text-[13px] border-b-[3px] transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'settings'
                ? 'text-[#2366a4] border-b-[#2366a4]'
                : 'text-[#687b90] border-b-transparent hover:text-[#14253d]'
            }`}
          >
            <span>{isAdmin ? '⚙' : '🔒'}</span> Settings
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#f1f5fa] text-[#475e77] border border-[#d2dfec] font-bold uppercase tracking-wider">
              Admin
            </span>
          </button>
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
            onOpenBuilder={(id) => {
              if (!perms.canEditDeliverables) return;
              setBuilderTargetRowId(id);
              setIsBuilderOpen(true);
            }}
            onDeleteRow={handleDeleteRow}
          />
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            rows={currentProject.rows}
            projectCode={currentProject.code}
          />
        )}

        {activeTab === 'projectwise' && (
          <ProjectWiseView
            rows={currentProject.rows}
            projectCode={currentProject.code}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            project={currentProject}
            totalProjects={state.projects.length}
            isAdmin={isAdmin}
            users={users}
            activeUser={activeUser}
            onSelectActiveUser={handleSelectActiveUser}
            onSwitchToAdmin={handleSwitchToAdmin}
            onLockToNonAdmin={handleLockToNonAdmin}
            onAddUser={handleAddUser}
            onUpdateUserRole={handleUpdateUserRole}
            onUpdateUserPermissions={handleUpdateUserPermissions}
            onRemoveUser={handleRemoveUser}
            onUpdateProjectMeta={handleUpdateProjectMeta}
            onOpenManageCodes={() => setIsManageCodesOpen(true)}
            onOpenNewProject={() => setProjectModalMode('create')}
            onDeleteProject={handleDeleteProject}
            onClearDeliverables={handleClearDeliverables}
            onBackToRegister={() => setActiveTab('midp')}
          />
        )}

        {/* Footer info bar */}
        <div className="flex justify-between items-center gap-4 flex-wrap p-3 px-4 bg-white border border-[#d9e2ed] border-t-0 text-[#6c7e90] text-[12px] rounded-b-[8px] shadow-sm">
          <span className="font-semibold text-[#334a64]">
            {currentProject.code} · Showing {filteredRows.length} of {currentProject.rows.length} deliverables
            {activeTab === 'tidp' ? ' · TIDP view' : ''}
          </span>
          <span className="text-[11px] text-[#788899]">
            Tip: edit nine naming containers to generate Document Number · Use Build No. for guided entry · CSV import merges by Document Number
          </span>
        </div>
      </main>
      )}

      {/* Modals */}
      <DocumentNumberModal
        isOpen={isBuilderOpen}
        onClose={() => setIsBuilderOpen(false)}
        project={currentProject}
        targetRow={builderTargetRow}
        onApply={handleApplyBuilder}
      />

      <ManageCodesModal
        isOpen={isManageCodesOpen}
        onClose={() => setIsManageCodesOpen(false)}
        project={currentProject}
        onSaveCodes={handleSaveCodeLists}
      />

      <ProjectModal
        isOpen={projectModalMode !== null}
        mode={projectModalMode || 'create'}
        projectToEdit={projectModalMode === 'edit' ? currentProject : null}
        existingProjects={state.projects}
        onClose={() => setProjectModalMode(null)}
        onSubmit={
          projectModalMode === 'create'
            ? handleCreateProject
            : handleEditProject
        }
      />

      <AuditLogModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        project={currentProject}
        currentUser={currentUser}
        onChangeUser={handleChangeUser}
        isAdmin={isAdmin}
        userRole={roleLabel}
        onClearAuditLog={handleClearAuditLog}
      />
    </div>
  );
}
