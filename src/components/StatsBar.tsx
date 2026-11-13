import React from 'react';
import { Deliverable } from '../types';

interface StatsBarProps {
  rows: Deliverable[];
}

export const isIssued = (r: Deliverable): boolean => {
  return ['Shared', 'Published', 'Accepted'].includes(r.status);
};

export const StatsBar: React.FC<StatsBarProps> = ({ rows }) => {
  const total = rows.length;
  const issued = rows.filter(isIssued).length;
  const progress = rows.filter((r) =>
    ['In Progress', 'For Review'].includes(r.status)
  ).length;
  const notYetIssued = rows.filter((r) => !isIssued(r)).length;

  return (
    <section className="grid grid-cols-2 md:grid-cols-4 gap-[11px] mb-4">
      <div className="bg-white border border-[#d9e2ed] rounded-[9px] p-3.5 px-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:border-[#b5d5ef] transition-colors">
        <div className="text-[26px] font-bold text-[#14253d] leading-none tracking-tight">
          {total}
        </div>
        <div className="text-[12px] text-[#6c7e90] mt-1 font-medium">Total deliverables</div>
      </div>

      <div className="bg-white border border-[#d9e2ed] rounded-[9px] p-3.5 px-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:border-[#b5d5ef] transition-colors">
        <div className="text-[26px] font-bold text-[#197a54] leading-none tracking-tight">
          {issued}
        </div>
        <div className="text-[12px] text-[#6c7e90] mt-1 font-medium">Issued / published</div>
      </div>

      <div className="bg-white border border-[#d9e2ed] rounded-[9px] p-3.5 px-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:border-[#b5d5ef] transition-colors">
        <div className="text-[26px] font-bold text-[#2366a4] leading-none tracking-tight">
          {progress}
        </div>
        <div className="text-[12px] text-[#6c7e90] mt-1 font-medium">In progress</div>
      </div>

      <div className="bg-white border border-[#d9e2ed] rounded-[9px] p-3.5 px-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:border-[#b5d5ef] transition-colors">
        <div className="text-[26px] font-bold text-[#a36c06] leading-none tracking-tight">
          {notYetIssued}
        </div>
        <div className="text-[12px] text-[#6c7e90] mt-1 font-medium">Not yet issued</div>
      </div>
    </section>
  );
};
