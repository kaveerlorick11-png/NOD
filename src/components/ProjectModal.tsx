import React, { useState, useEffect } from 'react';
import { Project } from '../types';
import { namingSegment } from '../utils/helpers';

interface ProjectModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  projectToEdit?: Project | null;
  existingProjects: Project[];
  onClose: () => void;
  onSubmit: (name: string, code: string) => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  isOpen,
  mode,
  projectToEdit,
  existingProjects,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (mode === 'edit' && projectToEdit) {
        setName(projectToEdit.name);
        setCode(projectToEdit.code);
      } else {
        setName('');
        setCode('');
      }
      setError('');
    }
  }, [isOpen, mode, projectToEdit]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanCode = namingSegment(code);

    if (!cleanName) {
      setError('Please provide a project name.');
      return;
    }
    if (!cleanCode) {
      setError('Please provide a project code (e.g. ABC123).');
      return;
    }
    if (!/^[A-Z0-9_]+$/.test(cleanCode)) {
      setError('Project code can only contain letters, numbers, and underscores.');
      return;
    }

    const isDuplicate = existingProjects.some(
      (p) =>
        p.id !== projectToEdit?.id &&
        p.code.toUpperCase() === cleanCode.toUpperCase()
    );

    if (isDuplicate) {
      setError(`Project code "${cleanCode}" is already in use by another project.`);
      return;
    }

    onSubmit(cleanName, cleanCode);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-[#0a1728]/60 backdrop-blur-[2px]">
      <div
        className="bg-white border border-[#d9e2ed] rounded-[13px] shadow-[0_20px_70px_rgba(23,44,73,0.4)] w-[min(500px,94vw)] flex flex-col overflow-hidden text-[#263449] animate-in fade-in zoom-in-95 duration-150"
        role="dialog"
      >
        <div className="p-5 pb-3 border-b border-[#e1e8f0] flex justify-between items-start">
          <h2 className="text-[19px] font-bold text-[#14253d] m-0">
            {mode === 'create' ? 'Create New Project' : 'Rename / Edit Project'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[#6c7e90] hover:text-[#14253d] bg-transparent border-0 text-[18px] font-bold p-1 cursor-pointer leading-none"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 bg-[#fdf2f2] border border-[#f8b4b4] text-[#b73b42] rounded-[6px] text-[12px] font-bold">
              ⚠ {error}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
              Project Name
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
              placeholder="e.g. Cork Docklands Roads, Streets and Open Spaces"
              className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 py-1 text-[13px] text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px]">
              Project Code
            </label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setError('');
              }}
              placeholder="e.g. CDRSOS"
              className="h-[38px] border border-[#cbd6e4] rounded-[5px] px-3 py-1 text-[13px] text-[#1e3a5f] font-mono font-bold focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca]"
            />
            <span className="text-[11px] text-[#788899]">
              Used as the first container in ISO 19650 document numbers (no spaces or hyphens).
            </span>
          </div>

          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="bg-white border border-[#c5d3e1] hover:bg-[#f1f5fa] text-[#263449] rounded-[6px] px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="bg-[#2366a4] text-white border border-[#2366a4] hover:bg-[#194f82] rounded-[6px] px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer shadow-sm"
            >
              {mode === 'create' ? 'Create Project' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
