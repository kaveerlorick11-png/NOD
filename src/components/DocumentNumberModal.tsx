import React, { useState, useEffect } from 'react';
import {
  Deliverable,
  NAMING_HINTS,
  NAMING_KEYS,
  NAMING_LABELS,
  NamingKey,
  Project,
} from '../types';
import { buildNumber, codesFor, namingSegment, namingValid } from '../utils/helpers';

interface DocumentNumberModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  targetRow: Deliverable | null;
  onApply: (data: Record<NamingKey, string>) => void;
}

export const DocumentNumberModal: React.FC<DocumentNumberModalProps> = ({
  isOpen,
  onClose,
  project,
  targetRow,
  onApply,
}) => {
  const [formData, setFormData] = useState<Record<NamingKey, string>>({
    project: project.code,
    phase: '',
    element: '',
    spatial: '',
    level: '',
    informationType: 'DR',
    originator: '',
    projectRole: '',
    number: '',
  });

  useEffect(() => {
    if (isOpen) {
      const initial: Record<NamingKey, string> = {
        project: project.code,
        phase: '',
        element: '',
        spatial: '',
        level: '',
        informationType: targetRow?.type || 'DR',
        originator: '',
        projectRole: '',
        number: '',
      };

      if (targetRow) {
        NAMING_KEYS.forEach((k) => {
          if (targetRow[k]) initial[k] = targetRow[k];
        });

        if (targetRow.documentNumber) {
          const parts = targetRow.documentNumber.split('-');
          if (parts.length === 9) {
            NAMING_KEYS.forEach((k, i) => {
              if (!initial[k]) initial[k] = parts[i];
            });
          }
        }
      }

      setFormData(initial);
    }
  }, [isOpen, targetRow, project]);

  if (!isOpen) return null;

  const currentPreview = buildNumber(formData);

  const getValidationError = (): string => {
    if (NAMING_KEYS.some((k) => !namingSegment(formData[k]))) {
      return 'Select all nine naming containers.';
    }
    if (!namingValid(formData)) {
      return 'Only letters, numbers and underscores are allowed inside containers.';
    }
    const docNo = buildNumber(formData);
    const isDuplicate = project.rows.some(
      (r) =>
        r._id !== targetRow?._id &&
        String(r.documentNumber || '').toUpperCase() === docNo.toUpperCase()
    );
    if (isDuplicate) {
      return 'This document number already exists in the selected project.';
    }
    return '';
  };

  const validationError = getValidationError();
  const isValid = !validationError;

  const handleSelectChange = (key: NamingKey, val: string) => {
    setFormData((prev) => ({
      ...prev,
      [key]: val,
    }));
  };

  const handleApply = () => {
    if (validationError) return;
    onApply(formData);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-[#0a1728]/60 backdrop-blur-[2px]">
      <div
        className="bg-white border border-[#d9e2ed] rounded-[13px] shadow-[0_20px_70px_rgba(23,44,73,0.4)] w-[min(840px,95vw)] max-h-[90vh] flex flex-col overflow-hidden text-[#263449] animate-in fade-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="numberTitle"
      >
        {/* Header */}
        <div className="p-5 pb-3 border-b border-[#e1e8f0] flex justify-between items-start gap-4">
          <div>
            <h2 id="numberTitle" className="text-[20px] font-bold text-[#14253d] m-0">
              Document Number Builder
            </h2>
            <div className="text-[#6c7e90] text-[12px] mt-1 leading-relaxed">
              Populate the nine naming containers according to ISO 19650. The document number is
              assembled automatically with hyphens; purpose, acceptance and revision remain separate.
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
          <div className="bg-[#f5f8fc] border border-[#dce6f2] rounded-[8px] p-2.5 px-3.5 text-[12px] text-[#2b4c6e] leading-relaxed">
            Choose all nine naming containers using the dropdowns. <strong>Manage Naming Dropdowns</strong>{' '}
            controls the available codes per project. Purpose, Acceptance and Revision stay separate.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {NAMING_KEYS.map((key, i) => {
              const opts = codesFor(project, key, formData[key]);
              return (
                <div key={key} className="flex flex-col gap-1 min-w-0">
                  <label
                    htmlFor={`modal-seg-${key}`}
                    className="text-[#6c7e90] font-bold text-[11px] uppercase tracking-[0.3px] truncate"
                  >
                    {i + 1}. {NAMING_LABELS[i]}
                  </label>
                  <select
                    id={`modal-seg-${key}`}
                    value={formData[key]}
                    onChange={(e) => handleSelectChange(key, e.target.value)}
                    className="h-[38px] w-full border border-[#cbd6e4] rounded-[5px] px-2.5 py-1 text-[13px] bg-white text-[#263449] focus:outline-none focus:ring-1 focus:ring-[#237dca] focus:border-[#237dca] font-medium"
                  >
                    <option value="">— Select {NAMING_LABELS[i]} —</option>
                    {opts.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <div className="text-[10px] text-[#8292a2] flex justify-between">
                    <span>{NAMING_HINTS[i]}</span>
                    {key === 'project' && <span className="font-semibold text-[#1e3a5f]">Active</span>}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Preview Display */}
          <div className="mt-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#506375] mb-1">
              Live Assembled Document Number:
            </div>
            <div className="font-mono text-[16px] tracking-wide break-all p-3.5 bg-[#eaf3fc] border border-[#bdd7ee] rounded-[8px] font-bold text-[#163b5d] flex items-center justify-between">
              <span>{currentPreview || '— Incomplete (Select all nine containers) —'}</span>
              {currentPreview && (
                <span className="text-[11px] font-sans font-normal text-[#2d628f] bg-white/70 px-2 py-0.5 rounded">
                  9 containers
                </span>
              )}
            </div>

            <div
              className={`text-[12px] min-h-[20px] mt-2 font-medium flex items-center gap-1.5 ${
                isValid ? 'text-[#197a54]' : 'text-[#b73b42]'
              }`}
            >
              <span>{isValid ? '✓' : '⚠'}</span>
              <span>
                {validationError ||
                  'Ready — verify codes against the approved Project Information Standard.'}
              </span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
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
            onClick={handleApply}
            disabled={!isValid}
            className="bg-[#2366a4] disabled:bg-[#a6bfd8] text-white border border-[#2366a4] disabled:border-[#a6bfd8] hover:enabled:bg-[#194f82] rounded-[6px] px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer shadow-sm"
          >
            {targetRow ? 'Update Deliverable' : 'Use Document Number'}
          </button>
        </div>
      </div>
    </div>
  );
};
