import React from 'react';
import { Deliverable, OPTIONS } from '../types';

interface DashboardViewProps {
  rows: Deliverable[];
  projectCode: string;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ rows, projectCode }) => {
  const originators = Array.from(
    new Set(rows.map((r) => r.originator || 'Unassigned'))
  ).sort();

  const originatorCounts = originators.map((orig) => {
    const count = rows.filter((r) => (r.originator || 'Unassigned') === orig).length;
    return { name: orig, count };
  });

  const maxOriginatorCount = Math.max(1, ...originatorCounts.map((o) => o.count));

  const allStatuses = Array.from(
    new Set([...OPTIONS.status.slice(1), ...rows.map((r) => r.status || 'Unassigned')])
  );

  const statusCounts = allStatuses
    .map((st) => ({
      name: st,
      count: rows.filter((r) => (r.status || 'Unassigned') === st).length,
    }))
    .filter((s) => s.count > 0);

  const totalRows = Math.max(1, rows.length);

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-6 min-h-[350px] shadow-sm rounded-b-[8px]">
      <div className="flex items-center justify-between pb-4 border-b border-[#edf2f7] mb-6 flex-wrap gap-2">
        <div>
          <h2 className="text-[19px] font-bold text-[#14253d] m-0">
            Delivery Performance Dashboard · {projectCode}
          </h2>
          <p className="text-[12px] text-[#6c7e90] mt-1">
            Real-time analytics for information delivery milestones, task team performance, and
            approval readiness.
          </p>
        </div>
        <span className="text-[12px] font-semibold bg-[#eaf3fc] text-[#2366a4] px-3 py-1 rounded-full border border-[#bdd7ee]">
          {rows.length} total deliverables tracked
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Deliverables by Originator */}
        <section className="bg-[#fcfdfe] p-4 rounded-[8px] border border-[#e8eff6]">
          <strong className="text-[14px] text-[#14253d] block mb-3 font-bold">
            Deliverables by Originator (Task Team)
          </strong>
          {originatorCounts.length === 0 ? (
            <p className="text-[13px] text-[#6c7e90]">No deliverables found.</p>
          ) : (
            <div className="space-y-3">
              {originatorCounts.map((item) => (
                <div
                  key={item.name}
                  className="grid grid-cols-[140px_1fr_45px] items-center gap-3 text-[12px]"
                >
                  <span className="font-semibold text-[#263449] truncate" title={item.name}>
                    {item.name}
                  </span>
                  <div className="h-[16px] bg-[#edf1f6] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#3578af] rounded-full transition-all duration-300"
                      style={{ width: `${(100 * item.count) / maxOriginatorCount}%` }}
                    />
                  </div>
                  <strong className="text-right text-[#14253d] font-bold">{item.count}</strong>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Issue Performance */}
        <section className="bg-[#fcfdfe] p-4 rounded-[8px] border border-[#e8eff6]">
          <strong className="text-[14px] text-[#14253d] block mb-3 font-bold">
            Issue & Approval Status Performance
          </strong>
          {statusCounts.length === 0 ? (
            <p className="text-[13px] text-[#6c7e90]">No status data yet.</p>
          ) : (
            <div className="space-y-3">
              {statusCounts.map((item) => {
                const isPublished = ['Shared', 'Published', 'Accepted'].includes(item.name);
                const isProgress = ['In Progress', 'For Review'].includes(item.name);
                const fillColor = isPublished
                  ? 'bg-[#197a54]'
                  : isProgress
                  ? 'bg-[#2366a4]'
                  : 'bg-[#a36c06]';

                return (
                  <div
                    key={item.name}
                    className="grid grid-cols-[140px_1fr_45px] items-center gap-3 text-[12px]"
                  >
                    <span className="font-semibold text-[#263449] truncate" title={item.name}>
                      {item.name}
                    </span>
                    <div className="h-[16px] bg-[#edf1f6] rounded-full overflow-hidden">
                      <div
                        className={`h-full ${fillColor} rounded-full transition-all duration-300`}
                        style={{ width: `${(100 * item.count) / totalRows}%` }}
                      />
                    </div>
                    <strong className="text-right text-[#14253d] font-bold">{item.count}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
