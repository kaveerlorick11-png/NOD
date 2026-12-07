import React from 'react';
import { Home, FolderKanban, LogOut, Cloud, Users, Settings, RefreshCw } from 'lucide-react';
import { ProjectPresence, WorkspaceEnvironment, WorkspaceUser } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  isAdmin: boolean;
  canManageSettings?: boolean;
  activeEnvironment?: WorkspaceEnvironment;
  activeUser: WorkspaceUser;
  userPhotoUrl?: string | null;
  onlineCollaborators?: ProjectPresence[];
  activePage?: 'home' | 'workspace' | 'settings';
  onNavigatePage?: (page: 'home' | 'workspace' | 'settings') => void;
  onOpenSettings?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  activeProjectCode?: string;
  onSignOut: () => void;
}

const getInitials = (name: string): string => {
  const parts = name.trim().split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

export const Header: React.FC<HeaderProps> = ({
  isAdmin,
  canManageSettings = false,
  activeEnvironment = 'production',
  activeUser,
  userPhotoUrl,
  onlineCollaborators = [],
  activePage = 'home',
  onNavigatePage,
  onOpenSettings,
  onRefresh,
  isRefreshing = false,
  activeProjectCode,
  onSignOut,
}) => {
  const onlineCount = onlineCollaborators.length;
  const canOpenSettingsPanel = isAdmin || canManageSettings;

  return (
    <header className="h-[63px] bg-[#14253d] text-white flex items-center justify-between px-5 sm:px-6 gap-4 shadow-sm select-none">
      <div className="flex items-center gap-6 min-w-0">
        <button
          type="button"
          onClick={() => onNavigatePage?.('home')}
          className="flex items-center gap-3 text-left bg-transparent border-0 p-0 cursor-pointer shrink-0 group focus:outline-none"
          title="Go to Workspace Homepage"
        >
          <span className="bg-white rounded-[5px] px-1.5 py-1 flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/Nicholas_O_Dwyer_Logo_fbf1924d.jpg"
              alt="Nicholas O'Dwyer"
              className="h-[30px] w-auto object-contain block"
            />
          </span>
          <div className="flex flex-col">
            <div className="text-[17px] sm:text-[18px] font-bold tracking-tight flex items-center gap-2 text-white group-hover:text-[#cfe2f7] transition-colors whitespace-nowrap">
              <span>Nicholas O&apos;Dwyer</span>
            </div>
            <small className="text-[11px] font-normal text-[#aec6e3] -mt-0.5 tracking-wide whitespace-nowrap">
              Information Delivery Plan (MIDP/TIDP)
            </small>
          </div>
        </button>

        {onNavigatePage && (
          <nav
            aria-label="Primary workspace navigation"
            className="flex items-center gap-1.5 border-l border-[#274063] pl-5"
          >
            <button
              type="button"
              onClick={() => onNavigatePage('home')}
              className={`px-3 py-1.5 rounded-[6px] text-[12px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer border ${
                activePage === 'home'
                  ? 'bg-[#2366a4] text-white border-[#3b82c4]'
                  : 'bg-transparent text-[#c8d8eb] border-transparent hover:bg-[#1c3354] hover:text-white'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              <span>Home</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigatePage('workspace')}
              className={`px-3 py-1.5 rounded-[6px] text-[12px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer border ${
                activePage === 'workspace'
                  ? 'bg-[#2366a4] text-white border-[#3b82c4]'
                  : 'bg-transparent text-[#c8d8eb] border-transparent hover:bg-[#1c3354] hover:text-white'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span>
                Project Register{activeProjectCode ? ` · ${activeProjectCode}` : ''}
              </span>
            </button>
          </nav>
        )}
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {activeEnvironment === 'testing' && (
          <span className="hidden xl:inline-flex items-center px-2.5 py-1 rounded-[6px] bg-[#4a3409] border border-[#a36c06] text-[11px] font-bold text-[#fde68a]">
            Testing Sandbox
          </span>
        )}

        {onlineCount > 0 && (
          <div
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#182e4c] border border-[#2a4a73] text-[11px] font-semibold text-[#c9def4]"
            title={onlineCollaborators
              .map((c) => `${c.displayName} (${c.role})`)
              .join(', ')}
          >
            <Cloud className="w-3.5 h-3.5 text-[#5ec28f]" />
            <span>Live Sync</span>
            <span className="text-[#698cb5]" aria-hidden="true">
              ·
            </span>
            <Users className="w-3 h-3 text-[#93c5fd]" />
            <span className="tabular-nums">{onlineCount} online</span>
          </div>
        )}

        <PWAInstallButton />

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Refresh workspace projects, deliverables, and collaborator status"
            aria-label="Refresh workspace"
            className="px-2.5 py-1.5 rounded-[6px] text-[11px] font-bold bg-[#1b314f] hover:enabled:bg-[#254268] disabled:opacity-60 text-[#dbeafe] border border-[#2f4e78] cursor-pointer inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => (onOpenSettings ? onOpenSettings() : onNavigatePage?.('settings'))}
          title={
            canOpenSettingsPanel
              ? 'Open Workspace & Project Settings'
              : 'View Workspace Settings (Administrator or Project Manager access required)'
          }
          className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors border whitespace-nowrap ${
            activePage === 'settings'
              ? 'bg-[#2366a4] text-white border-[#3b82c4] shadow-sm'
              : 'bg-[#1b314f] hover:bg-[#254268] text-[#dbeafe] border-[#2f4e78]'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Settings</span>
        </button>

        {/* Authenticated Collaborator Account Badge */}
        <div
          className={`px-2.5 py-1 rounded-[7px] text-[11px] font-bold border flex items-center gap-2 shadow-sm ${
            isAdmin
              ? 'bg-[#1b3558] text-[#dbeafe] border-[#3b82f6]/45'
              : 'bg-[#1f2f45] text-[#e2e8f0] border-[#4b6079]'
          }`}
          title={`Signed in as ${activeUser.name} (${activeUser.email}) · ${activeUser.role}`}
        >
          {userPhotoUrl ? (
            <img
              src={userPhotoUrl}
              alt={activeUser.name}
              referrerPolicy="no-referrer"
              className="w-5 h-5 rounded-full object-cover border border-white/25 shrink-0"
            />
          ) : (
            <span className="w-5 h-5 rounded-full bg-[#2366a4] text-white text-[9px] font-bold flex items-center justify-center shrink-0">
              {getInitials(activeUser.name)}
            </span>
          )}
          <span className="hidden sm:inline max-w-[140px] truncate text-white">
            {activeUser.name}
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#0f1d31] text-[#93c5fd] font-bold uppercase tracking-wider">
            {activeUser.role}
          </span>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          title="Sign out of workspace account"
          className="px-2.5 py-1.5 rounded-[6px] text-[11px] font-bold bg-[#1b314f] hover:bg-[#254268] text-[#dbeafe] border border-[#2f4e78] cursor-pointer inline-flex items-center gap-1.5 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
};
