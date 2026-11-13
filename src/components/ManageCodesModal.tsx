import React, { useState, useEffect } from 'react';
import { NAMING_KEYS, NAMING_LABELS, NamingKey, Project } from '../types';
import { ensureCodeLists, uniqueCodes } from '../utils/helpers';

interface ManageCodesModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  onSaveCodes: (newLists: Record<NamingKey, string[]>) => void;
}

export const ManageCodesModal: React.FC<ManageCodesModalProps> = ({
  isOpen,
  onClose,
  project,
  onSaveCodes,
}) => {
  const [textValues, setTextValues] = useState<Record<NamingKey, string>>({
    project: '',
    phase: '',
    element: '',
    spatial: '',
    level: '',
    informationType: '',
    originator: '',
    projectRole: '',
    number: '',
  });

  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      ensureCodeLists(project);
      const initial: Record<NamingKey, string> = {
        project: (project.codeLists?.project || [project.code]).join('\n'),
        phase: (project.codeLists?.phase || []).join('\n'),
        element: (project.codeLists?.element || []).join('\n'),
        spatial: (project.codeLists?.spatial || []).join('\n'),
        level: (project.codeLists?.level || []).join('\n'),
        informationType: (project.codeLists?.informationType || []).join('\n'),
        originator: (project.codeLists?.originator || []).join('\n'),
        projectRole: (project.codeLists?.projectRole || []).join('\n'),
        number: (project.codeLists?.number || []).join('\n'),
      };
      setTextValues(initial);
      setErrorMessage('');
    }
  }, [isOpen, project]);

  if (!isOpen) return null;

  const handleChange = (key: NamingKey, val: string) => {
    setTextValues((prev) => ({
      ...prev,
      [key]: val,
    }));
    setErrorMessage('');
  };

  const handleSave = () => {
    const updatedLists: Record<NamingKey, string[]> = {
      project: [],
      phase: [],
      element: [],
      spatial: [],
      level: [],
      informationType: [],
      originator: [],
      projectRole: [],
      number: [],
    };

    for (const key of NAMING_KEYS) {
      const raw = textValues[key].split(/[\n,;]+/);
      const cleaned = uniqueCodes(raw);

      for (const val of cleaned) {
        if (!/^[A-Z0-9_]+$/.test(val)) {
          setErrorMessage(
            `Invalid code "${val}" in ${key}. Use only letters, numbers, or underscores (no hyphens).`
          );
          return;
        }
      }

      if (key === 'project' && !cleaned.includes(project.code)) {
        cleaned.unshift(project.code);
      }

      updatedLists[key] = cleaned;
    }

    onSaveCodes(updatedLists);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-[#0a1728]/60 backdrop-blur-[2px]">
      <div
        className="bg-white border border-[#d9e2ed] rounded-[13px] shadow-[0_20px_70px_rgba(23,44,73,0.4)] w-[min(880px,96vw)] max-h-[92vh] flex flex-col overflow-hidden text-[#263449] animate-in fade-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="codesTitle"
      >
        {/* Header */}
        <div className="p-5 pb-3 border-b border-[#e1e8f0] flex justify-between items-start gap-4">
          <div>
            <h2 id="codesTitle" className="text-[20px] font-bold text-[#14253d] m-0">
              Manage Naming Dropdowns — {project.code}
            </h2>
            <div className="text-[#6c7e90] text-[12px] mt-1 leading-relaxed">
              Edit approved naming codes for project <strong>{project.name}</strong>. Enter one
              code per line or separate with commas. Lists are saved with this project in browser
              storage. Existing deliverable values are preserved.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-[#6c7e90] hover:text-[#14253d] bg-transparent border-0 text-[18px] font-bold p-1 cursor-pointer leading-none"
          >
            ✕
          </button>
        </div>

        {/* Content body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {errorMessage && (
            <div className="p-3 bg-[#fdf2f2] border border-[#f8b4b4] text-[#b73b42] rounded-[7px] text-[12px] font-bold">
              ⚠ {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {NAMING_KEYS.map((key, i) => (
              <div key={key} className="flex flex-col gap-1 min-w-0">
                <label
                  htmlFor={`codes-textarea-${key}`}
                  className="text-[#14253d] font-bold text-[12px] flex items-center justify-between"
                >
                  <span>
                    {i + 1}. {NAMING_LABELS[i]}
                  </span>
                  <span className="text-[10px] text-[#6c7e90] font-normal">
                    {uniqueCodes(textValues[key].split(/[\n,;]+/)).length} codes
                  </span>
                </label>
                <textarea
                  id={`codes-textarea-${key}`}
                  value={textValues[key]}
                  onChange={(e) => handleChange(key, e.target.value)}
                  rows={4}
                  spellCheck={false}
                  placeholder="e.g. CODE1&#10;CODE2"
                  className="w-full min-h-[96px] border border-[#cbd6e4] rounded-[5px] p-2 font-mono text-[12px] leading-relaxed bg-[#f8fbff] text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca] resize-y"
                />
                <div className="text-[10px] text-[#718294]">
                  {key === 'number'
                    ? '5-digit codes per line (e.g. 00001, 00002)'
                    : 'One code per line (letters/digits, no hyphens)'}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 px-5 border-t border-[#e1e8f0] bg-[#fbfcfe] flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="bg-white border border-[#c5d3e1] hover:bg-[#f1f5fa] text-[#263449] rounded-[6px] px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="bg-[#2366a4] text-white border border-[#2366a4] hover:bg-[#194f82] rounded-[6px] px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer shadow-sm"
          >
            Save Dropdown Lists
          </button>
        </div>
      </div>
    </div>
  );
};
