import React from 'react';
import { Project } from '../types';

interface ProjectControlsProps {
  projects: Project[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onOpenNewProject?: () => void;
  onOpenEditProject?: () => void;
  onOpenSettings?: () => void;
}

export const ProjectControls: React.FC<ProjectControlsProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
}) => {
  return (
    <section className="flex gap-[9px] items-end flex-wrap p-3.5 mb-3 bg-white border border-[#d9e2ed] rounded-[9px] shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
      <div className="flex flex-col gap-1.5 flex-1 min-w-[240px]">
        <label
          htmlFor="projectSelect"
          className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]"
        >
          Active project — select a project to edit its MIDP
        </label>
        <select
          id="projectSelect"
          value={activeProjectId}
          onChange={(e) => onSelectProject(e.target.value)}
          className="h-[36px] border border-[#cbd6e4] rounded-[5px] px-2.5 py-1 text-[14px] font-bold bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
};
