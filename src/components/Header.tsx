import React from 'react';
import { Home, FolderKanban } from 'lucide-react';
import { WorkspaceUser } from '../types';

interface HeaderProps {
  saveStatus?: string;
  isAdmin: boolean;
  users: WorkspaceUser[];
  activeUser: WorkspaceUser;
  onSelectActiveUser: (userId: string) => void;
  activePage?: 'home' | 'workspace';
  onNavigatePage?: (page: 'home' | 'workspace') => void;
  activeProjectCode?: string;
}

export const Header: React.FC<HeaderProps> = ({
  isAdmin,
  users,
  activeUser,
  onSelectActiveUser,
  activePage = 'home',
  onNavigatePage,
  activeProjectCode,
}) => {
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

      <div className="flex items-center gap-3 shrink-0">
        {/* Active User & Role Switcher */}
        <div
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all flex items-center gap-1.5 shadow-sm ${
            isAdmin
              ? 'bg-[#1b3558] text-[#93c5fd] border-[#3b82f6]/50'
              : 'bg-[#1f2f45] text-[#cbd5e1] border-[#4b6079]'
          }`}
        >
          <span className="text-[12px]">
            {activeUser.role === 'Administrator'
              ? '🛡️'
              : activeUser.role === 'Contributor'
              ? '👤'
              : '👁️'}
          </span>
          <select
            value={activeUser.id}
            onChange={(e) => onSelectActiveUser(e.target.value)}
            aria-label="Active workspace user"
            title="Switch active user to test permissions & audit attribution"
            className="bg-transparent text-white font-bold text-[11px] focus:outline-none cursor-pointer pr-1"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id} className="bg-[#14253d] text-white">
                {u.name} ({u.role})
              </option>
            ))}
          </select>
        </div>
      </div>
    </header>
  );
};
