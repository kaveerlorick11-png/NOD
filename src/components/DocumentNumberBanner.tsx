import React from 'react';

interface DocumentNumberBannerProps {
  onManageCodes?: () => void;
  onOpenNewNumber: () => void;
  canAdd?: boolean;
}

export const DocumentNumberBanner: React.FC<DocumentNumberBannerProps> = ({
  onOpenNewNumber,
  canAdd = true,
}) => {
  return (
    <section className="bg-white border border-[#d9e2ed] p-3.5 px-4 rounded-[9px] mb-3 flex items-center justify-between gap-3 flex-wrap shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
      <div className="max-w-2xl">
        <strong className="text-[13px] text-[#14253d] font-bold flex items-center gap-2">
          <span>Document Number Builder · Dropdowns</span>
          <span className="text-[10px] bg-[#eaf3fc] text-[#205a87] font-semibold px-2 py-0.5 rounded border border-[#bdd7ee]">
            ISO 19650
          </span>
        </strong>
        <p className="mt-1 text-[#6c7e90] text-[12px] leading-relaxed">
          Choose Project, Phase, Element/System, Spatial Breakdown, Level, Information Type,
          Originator, Project Role and Number from dropdown menus. The Document Number is
          generated automatically. Each project has its own editable code lists.
        </p>
      </div>

      <div className="flex gap-[7px] flex-wrap items-center">
        <button
          type="button"
          disabled={!canAdd}
          onClick={() => canAdd && onOpenNewNumber()}
          title={
            canAdd
              ? 'Generate a new ISO 19650 document number'
              : 'Add Deliverables permission required'
          }
          className="bg-[#2366a4] text-white border border-[#2366a4] hover:enabled:bg-[#194f82] disabled:opacity-45 disabled:cursor-not-allowed rounded-[6px] px-3 py-2 font-bold text-[13px] transition-colors cursor-pointer whitespace-nowrap shadow-sm"
        >
          + Generate Document Number
        </button>
      </div>
    </section>
  );
};
